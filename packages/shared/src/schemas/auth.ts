// packages/shared/src/schemas/auth.ts
// Schemas Zod de autenticação — fonte única da verdade para validação.
// Usados pelo backend (rotas Express) E pelo mobile (formulários React Native).
//
// ⚠️  IMPORTANTE — mensagens de erro são CHAVES de i18n, não texto traduzido.
//
//   • Mobile  → t(error.message, params)  — exibe no idioma do usuário
//   • Backend → retorna a chave no JSON   — cliente resolve como quiser
//
// Duas convenções de mensagem coexistem de propósito:
//   • too_short/too_long → string simples (ex: 'errors.validation.too_short').
//     O limite vem do próprio ZodIssue (issue.minimum/issue.maximum), que o
//     Zod já injeta automaticamente — nenhum valor numérico é hardcoded aqui.
//   • number_range → string JSON via rangeErrorMessage(min, max). Essa chave
//     precisa de {{min}} E {{max}} na mesma frase, mas um ZodIssue de min()
//     ou max() só carrega o lado que falhou — por isso os dois limites vão
//     embutidos na mensagem. Ver packages/shared/src/utils/validationRange.utils.ts.

import { z } from 'zod';

import { BLENDI_MODELS } from '../blenderLimits';

import {
  cleanPersonNamePart,
  FIRST_NAME_MAX_LENGTH,
  firstNameSchema,
  LAST_NAME_MAX_LENGTH,
  lastNameSchema,
} from '../utils/personName';
import { isValidIanaTimezone } from '../utils/timezone.utils';
import { rangeErrorMessage } from '../utils/validationRange.utils';
import {
  DAILY_CALORIE_TARGET_MAX,
  DAILY_CALORIE_TARGET_MIN,
  DAILY_PROTEIN_TARGET_VALIDATION_MAX,
  DAILY_PROTEIN_TARGET_VALIDATION_MIN,
  USER_GOAL_VALUES,
} from './user';

// ─── Constantes ───────────────────────────────────────────────────────────────

// bcryptjs trunca silenciosamente após 72 bytes — limite técnico explícito
const PASSWORD_MAX = 72;

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/;

// Idioma do aparelho enviado pelo app nos cadastros (e-mail, Apple, Google):
// 'pt-BR' ou 'en' (qualquer outro idioma o app já manda como 'en').
export const PREFERRED_LANGUAGE_VALUES = ['en', 'pt-BR'] as const;
export type PreferredLanguage = (typeof PREFERRED_LANGUAGE_VALUES)[number];

const preferredLanguageSchema = z.enum(PREFERRED_LANGUAGE_VALUES, {
  required_error: 'errors.validation.required',
  message: 'errors.validation.invalid_option',
});

// Nome vindo de um provedor (Apple): limpo e cortado no limite, NUNCA
// recusado — um nome longo demais da Apple não pode impedir o login.
function providerNamePartSchema(maxLength: number) {
  return z
    .string()
    .transform(value => cleanPersonNamePart(value).slice(0, maxLength).trim())
    .optional();
}

// ─── Schema: registro ─────────────────────────────────────────────────────────

export const registerSchema = z.object({
  email: z
    .string({ required_error: 'errors.validation.required' })
    .min(1, 'errors.validation.required')
    .max(255, 'errors.validation.too_long')
    .email('errors.validation.email_invalid')
    .toLowerCase(),

  password: z
    .string({ required_error: 'errors.validation.required' })
    .min(8, 'errors.validation.too_short')
    .max(PASSWORD_MAX, 'errors.validation.too_long')
    .regex(PASSWORD_REGEX, 'errors.validation.password_complexity'),

  // Nome completo antigo (versões do app antes de nome/sobrenome). Opcional:
  // o app atual manda firstName/lastName; sem firstName, o backend deriva
  // nome/sobrenome deste campo (splitFullName). Um dos dois é obrigatório —
  // conferido no controller (register), para o schema continuar um z.object
  // (o app valida campo a campo por registerSchema.shape).
  name: z
    .string({ required_error: 'errors.validation.required' })
    .min(2, 'errors.validation.too_short')
    .max(60, 'errors.validation.too_long')
    .trim()
    .optional(),

  firstName: firstNameSchema.optional(),

  lastName: lastNameSchema.optional(),

  blendiModel: z.enum(BLENDI_MODELS, {
    required_error: 'errors.validation.required',
    message: 'errors.validation.invalid_option',
  }),

  goal: z.enum(USER_GOAL_VALUES, {
    required_error: 'errors.validation.required',
    message: 'errors.validation.invalid_option',
  }),

  preferredLanguage: z.enum(PREFERRED_LANGUAGE_VALUES).default('en'),

  // Mesmas constantes de updateUserSchema (./user.ts) — antes duplicadas aqui
  // com números menores (10-400 / 500-10.000), o que deixava o registro mais
  // restritivo que o PATCH de perfil para os mesmos campos, sem nenhum motivo
  // documentado para a diferença.
  dailyProteinTarget: z
    .number({
      required_error: 'errors.validation.required',
      invalid_type_error: rangeErrorMessage(DAILY_PROTEIN_TARGET_VALIDATION_MIN, DAILY_PROTEIN_TARGET_VALIDATION_MAX),
    })
    .int('errors.validation.integer')
    .min(DAILY_PROTEIN_TARGET_VALIDATION_MIN, rangeErrorMessage(DAILY_PROTEIN_TARGET_VALIDATION_MIN, DAILY_PROTEIN_TARGET_VALIDATION_MAX))
    .max(DAILY_PROTEIN_TARGET_VALIDATION_MAX, rangeErrorMessage(DAILY_PROTEIN_TARGET_VALIDATION_MIN, DAILY_PROTEIN_TARGET_VALIDATION_MAX)),

  dailyCalorieTarget: z
    .number({
      required_error: 'errors.validation.required',
      invalid_type_error: rangeErrorMessage(DAILY_CALORIE_TARGET_MIN, DAILY_CALORIE_TARGET_MAX),
    })
    .int('errors.validation.integer')
    .min(DAILY_CALORIE_TARGET_MIN, rangeErrorMessage(DAILY_CALORIE_TARGET_MIN, DAILY_CALORIE_TARGET_MAX))
    .max(DAILY_CALORIE_TARGET_MAX, rangeErrorMessage(DAILY_CALORIE_TARGET_MIN, DAILY_CALORIE_TARGET_MAX)),

  // Timezone IANA do dispositivo (ex: 'America/Sao_Paulo', 'Europe/London').
  // Capturado automaticamente pelo app durante o onboarding via expo-localization —
  // nunca digitado manualmente pelo usuário.
  timezone: z
    .string({ required_error: 'errors.validation.required' })
    .min(1, 'errors.validation.required')
    .refine(isValidIanaTimezone, 'errors.validation.timezone_invalid'),
});

// ─── Schema: login ────────────────────────────────────────────────────────────
// Sem validação de complexidade — enviamos exatamente o que o usuário digitou.

export const loginSchema = z.object({
  email: z
    .string({ required_error: 'errors.validation.required' })
    .min(1, 'errors.validation.required')
    .email('errors.validation.email_invalid')
    .toLowerCase(),

  password: z
    .string({ required_error: 'errors.validation.required' })
    .min(1, 'errors.validation.required'),
});

// ─── Schema: atualização de timezone ─────────────────────────────────────────
// Usado pelo endpoint PATCH /auth/timezone.
// O app mobile chama este endpoint quando detecta divergência entre o timezone
// salvo no servidor e o timezone atual do dispositivo.

export const updateTimezoneSchema = z.object({
  timezone: z
    .string({ required_error: 'errors.validation.required' })
    .min(1, 'errors.validation.required')
    .refine(isValidIanaTimezone, 'errors.validation.timezone_invalid'),
});

// ─── Schema: refresh token ────────────────────────────────────────────────────

export const refreshTokenSchema = z.object({
  refreshToken: z
    .string({ required_error: 'errors.validation.required' })
    .min(1, 'errors.validation.required'),
});

// ─── Schema: Google OAuth callback ───────────────────────────────────────────
// Valida a query string recebida no endpoint GET /auth/google/callback.
// O campo `code` é o código de autorização emitido pelo Google — obrigatório
// e não vazio. Os campos `state` e `error` são tratados diretamente no
// controller antes desta validação.

export const googleCallbackSchema = z.object({
  code: z
    .string({ required_error: 'errors.validation.required' })
    .min(1, 'errors.validation.required'),
});

// ─── Schemas: código de uso único do login Google (CP-1.1.1d) ────────────────
// No espírito do PKCE (RFC 7636): o app gera um verificador aleatório, manda
// só o desafio (SHA-256 do verificador, base64url) ao pedir a URL de login, e
// depois troca o código recebido no deep link + o verificador pelos tokens.
// Um código interceptado no deep link não serve sem o verificador, que nunca
// sai da memória do app até a troca.

/** SHA-256 em base64url sem padding: sempre 43 caracteres. */
export const GOOGLE_CODE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/** Verificador: 32 a 96 bytes aleatórios em base64url (43 a 128 caracteres, como no PKCE). */
export const GOOGLE_CODE_VERIFIER_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;
/** Código de uso único gerado pelo backend: 32 bytes em base64url (43 caracteres). */
export const GOOGLE_EXCHANGE_CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const googleAuthUrlQuerySchema = z.object({
  codeChallenge: z
    .string({
      required_error: 'errors.validation.required',
      invalid_type_error: 'errors.validation.invalid_option',
    })
    .regex(GOOGLE_CODE_CHALLENGE_PATTERN, 'errors.validation.invalid_option'),

  // Idioma do aparelho — usado só se o login CRIAR a conta (vai no state
  // assinado até o callback). Login de conta existente não muda o idioma.
  // Ausente (app antigo) = 'en', como antes.
  preferredLanguage: preferredLanguageSchema.optional(),
});

export const googleExchangeSchema = z.object({
  code: z
    .string({
      required_error: 'errors.validation.required',
      invalid_type_error: 'errors.validation.invalid_option',
    })
    .regex(GOOGLE_EXCHANGE_CODE_PATTERN, 'errors.validation.invalid_option'),
  codeVerifier: z
    .string({
      required_error: 'errors.validation.required',
      invalid_type_error: 'errors.validation.invalid_option',
    })
    .regex(GOOGLE_CODE_VERIFIER_PATTERN, 'errors.validation.invalid_option'),
});

// ─── Schema: Sign in with Apple ───────────────────────────────────────────────
// Valida o body recebido no endpoint POST /auth/apple. Diferente do Google
// (sem browser/redirect no fluxo nativo), o app mobile recebe o
// identityToken e o authorizationCode diretamente do SDK nativo da Apple
// (expo-apple-authentication) e manda os dois num único POST.
// `fullName` só vem preenchido no primeiro login que o usuário já fez com a
// Apple — a Apple nunca o reenvia depois disso.

export const appleSignInSchema = z.object({
  identityToken: z
    .string({ required_error: 'errors.validation.required' })
    .min(1, 'errors.validation.required'),

  authorizationCode: z
    .string({ required_error: 'errors.validation.required' })
    .min(1, 'errors.validation.required'),

  // Nome completo montado pelo app (versões antes de nome/sobrenome).
  fullName: z
    .string()
    .trim()
    .max(60, 'errors.validation.too_long')
    .optional(),

  // Nome e sobrenome como a Apple os entrega (credential.fullName). Só vêm no
  // primeiro login — e às vezes nem nele. Têm prioridade sobre fullName.
  givenName: providerNamePartSchema(FIRST_NAME_MAX_LENGTH),
  familyName: providerNamePartSchema(LAST_NAME_MAX_LENGTH),

  // Idioma do aparelho — usado só na CRIAÇÃO da conta. Ausente = 'en'.
  preferredLanguage: preferredLanguageSchema.optional(),
});

// ─── Schema: solicitação de OTP (forgot password) ────────────────────────────
// Recebe apenas o email. O backend gera o OTP, persiste o hash no banco
// e envia por email. Usa as mesmas regras de validação do loginSchema.

export const forgotPasswordSchema = z.object({
  email: z
    .string({ required_error: 'errors.validation.required' })
    .min(1, 'errors.validation.required')
    .email('errors.validation.email_invalid')
    .toLowerCase(),
});

// ─── Schema: verificação de OTP ───────────────────────────────────────────────
// Valida o par email + código OTP submetido pelo usuário.
// O OTP é exatamente 6 dígitos numéricos — sem letras ou caracteres especiais.

const OTP_REGEX = /^\d{6}$/;

export const verifyOtpSchema = z.object({
  email: z
    .string({ required_error: 'errors.validation.required' })
    .min(1, 'errors.validation.required')
    .email('errors.validation.email_invalid')
    .toLowerCase(),

  otp: z
    .string({ required_error: 'errors.validation.required' })
    .regex(OTP_REGEX, 'errors.validation.invalid_option'),
});

// ─── Schema: redefinição de senha ─────────────────────────────────────────────
// Recebe o resetToken (JWT emitido pelo backend após verificação do OTP)
// e a nova senha, que segue as mesmas regras de complexidade do registerSchema.

export const resetPasswordSchema = z.object({
  resetToken: z
    .string({ required_error: 'errors.validation.required' })
    .min(1, 'errors.validation.required'),

  newPassword: z
    .string({ required_error: 'errors.validation.required' })
    .min(8, 'errors.validation.too_short')
    .max(PASSWORD_MAX, 'errors.validation.too_long')
    .regex(PASSWORD_REGEX, 'errors.validation.password_complexity'),
});

// ─── Tipos inferidos ──────────────────────────────────────────────────────────

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;
export type UpdateTimezoneInput = z.infer<typeof updateTimezoneSchema>;
export type GoogleCallbackInput = z.infer<typeof googleCallbackSchema>;
export type GoogleAuthUrlQuery = z.infer<typeof googleAuthUrlQuerySchema>;
export type GoogleExchangeInput = z.infer<typeof googleExchangeSchema>;
export type AppleSignInInput = z.infer<typeof appleSignInSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
