// apps/api/src/controllers/auth.controller.ts
// Handlers HTTP para as rotas de autenticação.
// Cada handler segue o mesmo contrato de resposta:
//
//   Sucesso → { success: true, data: { ... } }
//   Erro    → { success: false, code: 'dominio/erro', message: 'English message', errors?: [...] }

import type { Request, Response, NextFunction } from 'express';
import { addMonths } from 'date-fns';
import { ZodError } from 'zod';
import {
  registerSchema,
  loginSchema,
  refreshTokenSchema,
  resolveDailyTargets,
  splitFullName,
  updateTimezoneSchema,
} from '@blendi/shared';
import { UserModel } from '../models/User';
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  isTokenExpiredError,
} from '../services/auth.service';
import { EmailService } from '../services/email.service';
import {
  getAccountCreationBodyProfileDefaults,
  getAccountCreationMacroTargets,
} from '../utils/accountDefaults.utils';
import { recordTargetChangeSafely } from '../services/dailyTarget.service';
import { onboardingStatusOf, serializeTargetProfileFields } from '../utils/targetProfile.utils';
import { buildAccountNameFields, serializeUserName } from '../utils/userName.utils';
import {
  sendErrorResponse,
  VALIDATION_ERROR_CODE,
  VALIDATION_ERROR_MESSAGE,
} from '../utils/error.utils';

// Instância única compartilhada pelos handlers — troca de implementação sem mudar controllers
const emailService = new EmailService();

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Formata os erros do Zod no padrão { field, message } usando chaves de i18n. */
function formatZodErrors(err: ZodError) {
  return err.issues.map(issue => ({
    field: issue.path.join('.') || 'root',
    message: issue.message, // já é uma chave i18n (ex: 'errors.validation.required')
    ...(issue.code === 'too_small' && { minimum: (issue as { minimum?: number }).minimum }),
    ...(issue.code === 'too_big' && { maximum: (issue as { maximum?: number }).maximum }),
  }));
}

function sendValidationError(res: Response, err: ZodError): void {
  sendErrorResponse(res, {
    statusCode: 400,
    code: VALIDATION_ERROR_CODE,
    message: VALIDATION_ERROR_MESSAGE,
    errors: formatZodErrors(err),
  });
}

function isDuplicateKeyError(err: unknown): err is { code: number } {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 11000;
}

// ─── Register ─────────────────────────────────────────────────────────────────

/**
 * POST /auth/register
 * Cria um novo usuário e retorna os tokens de sessão.
 */
export async function register(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // 1. Validar body com Zod
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const {
      email,
      password,
      name,
      firstName,
      lastName,
      blendiModel,
      goal,
      preferredLanguage,
      timezone,
      dailyProteinTarget,
      dailyCalorieTarget,
    } = parsed.data;

    // Nome e sobrenome: o app atual manda firstName/lastName; versões antigas
    // mandam só `name` (dividido em nome + sobrenome, leitura tolerante).
    // Um dos dois é obrigatório.
    const nameSource = firstName
      ? { firstName, lastName }
      : name
        ? splitFullName(name)
        : null;

    if (!nameSource) {
      sendErrorResponse(res, {
        statusCode: 400,
        code: VALIDATION_ERROR_CODE,
        message: VALIDATION_ERROR_MESSAGE,
        errors: [{ field: 'firstName', message: 'errors.validation.required' }],
      });
      return;
    }

    const nameFields = buildAccountNameFields({ ...nameSource, email });

    // 2. Verificar se o email já está cadastrado
    const existing = await UserModel.findOne({ email }).lean();
    if (existing) {
      sendErrorResponse(res, {
        statusCode: 409,
        code: 'auth/email-already-exists',
        message: 'Email already exists.',
      });
      return;
    }

    // 3. Criar usuário — a senha é hasheada pelo pre-save hook do modelo (Argon2id)
    //
    // weightGoal/biologicalSex/activityLevel/birthDate (getAccountCreationBodyProfileDefaults)
    // são placeholders: o mobile ainda não tem tela que colete esses 4
    // dados, e são obrigatórios no modelo desde cp-a-macros.md — sem eles,
    // esta chamada sempre falhava com ValidationError (causa raiz do
    // registro quebrado). Sobrescritos pelo primeiro PATCH /users/me real.
    let user;
    try {
      user = await UserModel.create({
        email,
        password,
        name: nameFields.name,
        firstName: nameFields.firstName,
        lastName: nameFields.lastName,
        // Cadastro por e-mail: a pessoa digitou o nome — nunca "a confirmar".
        nameNeedsConfirmation: false,
        blendiModel,
        goal,
        locale: preferredLanguage,
        timezone,
        dailyProteinTarget,
        dailyCalorieTarget,
        ...getAccountCreationMacroTargets(dailyCalorieTarget, dailyProteinTarget),
        ...getAccountCreationBodyProfileDefaults(goal),
        // CP-N3.4 (decisão 10): null EXPLÍCITO = onboarding pendente (ausente = conta antiga).
        onboardingCompletedAt: null,
      });
    } catch (err) {
      // Corrida entre a pré-checagem (linha 89) e este create: outra requisição
      // cadastrou o mesmo email no meio-tempo. Sem este catch, o MongoServerError
      // (E11000, com `.code` numérico mas sem `.statusCode`) subia cru até o
      // errorHandler, que o classifica incorretamente como "deliberado" (só olha
      // `err.code !== undefined`) e expõe a mensagem crua do driver — nome do
      // banco/collection/índice — com HTTP 500, mesmo em produção.
      if (isDuplicateKeyError(err)) {
        sendErrorResponse(res, {
          statusCode: 409,
          code: 'auth/email-already-exists',
          message: 'Email already exists.',
        });
        return;
      }

      throw err;
    }

    user.scanCount = 0;
    user.scanResetDate = addMonths(user.createdAt ?? new Date(), 1);
    await user.save();

    // CP-N1.1 — meta de partida do contador de calorias (melhor esforço).
    await recordTargetChangeSafely(user, new Date());

    // 4. Gerar par de tokens
    const accessToken = generateAccessToken(user.id as string, user.email);
    const refreshToken = generateRefreshToken(user.id as string, user.tokenVersion);

    // 5. Disparar e-mail de boas-vindas (não bloqueia — falha silenciosa)
    void emailService.sendWelcomeEmail(user.name, user.email, user.locale);

    // 6. Retornar 201 com dados públicos do usuário + tokens
    res.status(201).json({
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          ...serializeUserName(user),
          blendiModel: user.blendiModel,
          blendiOwnership: user.blendiOwnership ?? 'blendi',
          otherBlenderModel: user.otherBlenderModel ?? null,
          dietaryPreferences: user.dietaryPreferences ?? [],
          goal: user.goal,
          locale: user.locale,
          unitSystem: user.unitSystem,
          timezone: user.timezone,
          dailyProteinTarget: user.dailyProteinTarget,
          dailyCalorieTarget: user.dailyCalorieTarget,
          dailyCarbTarget: resolveDailyTargets(user).carbs,
          dailyFatTarget: resolveDailyTargets(user).fat,
          longestStreak: user.longestStreak ?? 0,
          createdAt: user.createdAt,
          // CP-N3.4 (C2) — o app decide onboarding × Home já no login/registro.
          ...serializeTargetProfileFields(user),
        },
        accessToken,
        refreshToken,
      },
    });
  } catch (err) {
    next(err);
  }
}

// ─── Login ────────────────────────────────────────────────────────────────────

/**
 * POST /auth/login
 * Autentica um usuário existente e retorna novos tokens.
 *
 * ⚠️  Respostas intencionalmente genéricas para não vazar quais emails estão cadastrados.
 */
export async function login(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // 1. Validar body
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const { email, password } = parsed.data;

    // 2. Buscar usuário incluindo a senha (select: false por padrão)
    const user = await UserModel.findOne({ email }).select('+password');

    // 3. Usuário não encontrado → resposta genérica (não revela que o email não existe)
    if (!user) {
      sendErrorResponse(res, {
        statusCode: 401,
        code: 'auth/invalid-credentials',
        message: 'Invalid email or password.',
      });
      return;
    }

    // 4. Verificar senha com Argon2
    const passwordMatch = await user.comparePassword(password);
    if (!passwordMatch) {
      sendErrorResponse(res, {
        statusCode: 401,
        code: 'auth/invalid-credentials',
        message: 'Invalid email or password.',
      });
      return;
    }

    // 5. Gerar novos tokens
    const accessToken = generateAccessToken(user.id as string, user.email);
    const refreshToken = generateRefreshToken(user.id as string, user.tokenVersion);

    // 6. Retornar 200 com dados públicos + tokens
    res.status(200).json({
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          ...serializeUserName(user),
          blendiModel: user.blendiModel,
          blendiOwnership: user.blendiOwnership ?? 'blendi',
          otherBlenderModel: user.otherBlenderModel ?? null,
          dietaryPreferences: user.dietaryPreferences ?? [],
          goal: user.goal,
          locale: user.locale,
          unitSystem: user.unitSystem,
          timezone: user.timezone,
          dailyProteinTarget: user.dailyProteinTarget,
          dailyCalorieTarget: user.dailyCalorieTarget,
          dailyCarbTarget: resolveDailyTargets(user).carbs,
          dailyFatTarget: resolveDailyTargets(user).fat,
          longestStreak: user.longestStreak ?? 0,
          createdAt: user.createdAt,
          // CP-N3.4 (C2) — o app decide onboarding × Home já no login/registro.
          ...serializeTargetProfileFields(user),
        },
        accessToken,
        refreshToken,
      },
    });
  } catch (err) {
    next(err);
  }
}

// ─── Refresh ──────────────────────────────────────────────────────────────────

/**
 * POST /auth/refresh
 * Refresh Token Rotation: invalida o token atual e emite um novo par.
 *
 * Se um token de refresh antigo/inválido for apresentado, pode indicar roubo.
 * O padrão de rotação limita a janela de uso de tokens comprometidos.
 */
export async function refresh(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // 1. Validar body
    const parsed = refreshTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const { refreshToken } = parsed.data;

    // 2. Verificar e decodificar o refresh token
    let payload;
    try {
      payload = verifyRefreshToken(refreshToken);
    } catch (err) {
      sendErrorResponse(res, {
        statusCode: 401,
        code: isTokenExpiredError(err) ? 'auth/session-expired' : 'auth/unauthorized',
        message: isTokenExpiredError(err) ? 'Session expired.' : 'Unauthorized.',
      });
      return;
    }

    // 3. Confirmar que o usuário ainda existe e está ativo
    const user = await UserModel.findById(payload.sub).lean();
    if (!user || !user.isActive) {
      sendErrorResponse(res, {
        statusCode: 401,
        code: 'auth/unauthorized',
        message: 'Unauthorized.',
      });
      return;
    }

    // 3b. Confirmar que a sessão não foi revogada (logout ou reset de senha
    // desde que este refresh token foi emitido). Leitura extra ao banco por
    // refresh — aceitável, já que refresh só ocorre a cada 15 min (expiração
    // do access token) por usuário ativo, não a cada requisição.
    if (payload.tokenVersion < user.tokenVersion) {
      sendErrorResponse(res, {
        statusCode: 401,
        code: 'auth/session-revoked',
        message: 'Session revoked.',
      });
      return;
    }

    // 4. Emitir novo par de tokens (rotação)
    const newAccessToken = generateAccessToken(String(user._id), user.email);
    const newRefreshToken = generateRefreshToken(String(user._id), user.tokenVersion);

    // 5. Retornar novos tokens
    res.status(200).json({
      success: true,
      data: {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
        // CP-N3.4 (C2) — o refresh não devolve o usuário; só o status do
        // onboarding (o app decide antes de sair do splash).
        onboardingStatus: onboardingStatusOf(user),
        onboardingCompletedAt: user.onboardingCompletedAt ? new Date(user.onboardingCompletedAt).toISOString() : null,
      },
    });
  } catch (err) {
    next(err);
  }
}

// ─── Logout ───────────────────────────────────────────────────────────────────

/**
 * POST /auth/logout
 * Revoga a sessão atual do usuário autenticado: incrementa `tokenVersion`,
 * invalidando todos os refresh tokens já emitidos (inclusive os que não
 * estão em posse deste dispositivo — logout aqui derruba todos os
 * dispositivos, não é por-refresh-token). Requer autenticação (middleware
 * authenticate — só o access token, ainda válido por até 15 min, precisa
 * ser apresentado; o refresh token não é enviado nem necessário aqui).
 */
export async function logout(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.sub;

    await UserModel.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });

    res.status(200).json({
      success: true,
      data: { message: 'errors.auth.logout_success' },
    });
  } catch (err) {
    next(err);
  }
}

// ─── Update Timezone ──────────────────────────────────────────────────────────

/**
 * PATCH /auth/timezone
 * Atualiza o timezone IANA do usuário autenticado.
 *
 * Chamado pelo app mobile automaticamente quando detecta divergência entre
 * o timezone salvo no servidor e o timezone atual do dispositivo.
 * Requer autenticação (middleware authenticate).
 */
export async function updateTimezone(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // 1. Validar body
    const parsed = updateTimezoneSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const { timezone } = parsed.data;

    // 2. req.user é garantido pelo middleware authenticate
    const userId = req.user!.sub;

    // 3. Atualizar timezone — sem transformações, salvo exatamente como recebido
    const user = await UserModel.findByIdAndUpdate(
      userId,
      { timezone },
      { new: true, runValidators: true }
    ).lean();

    if (!user) {
      sendErrorResponse(res, {
        statusCode: 404,
        code: 'resource/not-found',
        message: 'User not found.',
      });
      return;
    }

    // 4. Retornar 200 com os dados públicos atualizados
    res.status(200).json({
      success: true,
      data: {
        id: String(user._id),
        timezone: user.timezone,
      },
    });
  } catch (err) {
    next(err);
  }
}
