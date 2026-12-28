// apps/api/src/controllers/foodLog.controller.ts
// CP-N1.1 — Registro manual (registro rápido): POST, PATCH e DELETE
// /food-logs. Regras no serviço (services/foodLog.service.ts). CP-N1.4a:
// toda gravação nova, edição e exclusão chama o ponto único de efeitos
// (onDayChanged) em melhor esforço — a resposta não depende dele e o formato
// não mudou. CP-N1.4b: o ponto único também dá/tira o XP das metas do dia
// (as respostas daqui não levam XP); apagar um blend tira o XP dele. O
// relatório fica para o CP-N1.4c. Nenhum log com nome de item,
// quantidade ou valor nutricional: a linha da requisição (requestLogger) já
// leva rota, status e o código de erro.

import {
  copyFoodLogsSchema,
  createFoodLogSchema,
  isStreakEligible,
  isUserFoodLogBody,
  updateFoodLogSchema,
  userFoodLogSchema,
  type LocalDate,
} from '@blendi/shared';
import type { NextFunction, Request, Response } from 'express';
import type { ZodError } from 'zod';

import {
  assertWithinWindow,
  createManualFoodLog,
  deleteFoodLog as deleteFoodLogById,
  findOwnFoodLogForUpdate,
  updateManualFoodLog,
} from '../services/foodLog.service';
import { updateBlendFoodLog } from '../services/blendFoodLog.service';
import { copyFoodLogs as copyFoodLogsForUser, findCopyBatch } from '../services/foodLogCopy.service';
import { UserModel } from '../models/User';
import { ENTITLEMENT_PROJECTION, PRO_REQUIRED_CODE, getEntitlement } from '../utils/entitlement.utils';
import { onDayChangedSafely } from '../services/dayEffects.service';
import { revokeBlendXPSafely } from '../services/dayGoals.service';
import { sendErrorResponse, VALIDATION_ERROR_CODE, VALIDATION_ERROR_MESSAGE } from '../utils/error.utils';
import { serializeFoodLog } from '../services/foodLog.service';
import { createUserFoodLog } from '../services/userFoodLog.service';
import { handleDietError } from '../utils/dietHttp.utils';
import { loadTargetUser } from './nutrition.controller';

function sendValidationError(res: Response, err: ZodError): void {
  sendErrorResponse(res, {
    statusCode: 400,
    code: VALIDATION_ERROR_CODE,
    message: VALIDATION_ERROR_MESSAGE,
    // Só o caminho e a chave de i18n: nunca o valor enviado.
    errors: err.issues.map(issue => ({ field: issue.path.join('.') || 'root', message: issue.message })),
  });
}

function routeId(req: Request): string {
  const id = req.params.id;
  return typeof id === 'string' ? id : '';
}

/**
 * POST /food-logs — 201 gravado; 200 com o registro existente no reenvio do mesmo clientRequestId.
 * CP-N3.3 (S12) — corpo com `userFoodId` no topo = registro de Meus alimentos
 * (userFoodLogSchema, source 'user_food', valores do servidor); sem ele, o
 * registro manual de sempre. O schema é escolhido aqui (não z.union: o erro
 * de validação aponta o campo certo de cada forma).
 */
export async function createFoodLog(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userFoodForm = isUserFoodLogBody(req.body);
    const parsed = userFoodForm ? userFoodLogSchema.safeParse(req.body) : createFoodLogSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const user = await loadTargetUser(req, res);
    if (!user) return;

    const now = new Date();
    const result =
      'userFoodId' in parsed.data
        ? await createUserFoodLog(user, parsed.data, now)
        : await createManualFoodLog(user, parsed.data, now);
    // CP-N2.3: o reenvio (200) também passa pelo ponto único de efeitos — se a
    // 1ª vez caiu depois de gravar e antes de recalcular, o dia se acerta
    // aqui. É idempotente (dia derivado, XP com chave fixa do dia). A
    // elegibilidade é a GRAVADA (não a de agora): só ela dá XP/missão.
    const { localDate } = result.foodLog;
    await onDayChangedSafely({
      userId: user._id,
      timeZone: user.timezone,
      localDates: [localDate],
      now,
      eligibleLocalDate: result.streakEligible ? localDate : null,
    });
    res.status(result.created ? 201 : 200).json({ success: true, data: { foodLog: result.foodLog } });
  } catch (err) {
    // Erros da dieta (404 do alimento, 400 com reason) levam data/errors.
    handleDietError(err, res, next);
  }
}

/** PATCH /food-logs/:id — manual (data, refeição, itens) ou, CP-N2.1, blend (refeição e porção). */
export async function updateFoodLog(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = updateFoodLogSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const user = await loadTargetUser(req, res);
    if (!user) return;

    const now = new Date();
    // CP-N2.1 — blend: só refeição e porção (macros pelo BlendLog × fração);
    // manual: como antes.
    const current = await findOwnFoodLogForUpdate(user, routeId(req));
    // CP-N4.1 — o dia ATUAL do registro precisa estar na janela de escrita,
    // mesmo quando a edição não muda a data (o dia novo é conferido adiante).
    assertWithinWindow(current.localDate as LocalDate, user.timezone, now);
    const { foodLog, previousLocalDate, streakEligible } =
      current.source === 'blend'
        ? await updateBlendFoodLog(user._id, current, parsed.data)
        : await updateManualFoodLog(user, routeId(req), parsed.data, now, current);
    // Dia antigo e dia novo (o mesmo, se a data não mudou).
    // CP-N1.4b: a edição só dá XP/missão se o registro conta (streakEligible)
    // E a edição é feita a tempo (hoje, ou ontem até as 12:00) — editar um
    // registro antigo não gera XP de um dia passado. O dia antigo só tira.
    const editEligible =
      streakEligible && isStreakEligible(foodLog.localDate, user.timezone, now);
    await onDayChangedSafely({
      userId: user._id,
      timeZone: user.timezone,
      localDates: [previousLocalDate, foodLog.localDate],
      now,
      eligibleLocalDate: editEligible ? foodLog.localDate : null,
    });
    res.status(200).json({ success: true, data: { foodLog } });
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /food-logs/:id — 204 sem corpo. Manual, cópia ou blend (CP-N1.2); CP-N3.3: também a
 * marcação da dieta (Desmarcar), o registro de alimento e o de refeição salva. Outras origens 409.
 */
export async function deleteFoodLog(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await loadTargetUser(req, res);
    if (!user) return;

    const now = new Date();
    const { localDate, blendLogId } = await deleteFoodLogById(user, routeId(req), now);
    // CP-N1.4b: registro de blend → o XP do blend sai (o FoodLog do blend tem
    // o mesmo dia do BlendLog; blend antigo não tem a chave e mantém o XP).
    if (blendLogId) await revokeBlendXPSafely(String(user._id), localDate, blendLogId);
    await onDayChangedSafely({ userId: user._id, timeZone: user.timezone, localDates: [localDate], now });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

/**
 * CP-N2.3 — POST /food-logs/copy (só Pro). 201 copiado agora (ou nada a
 * copiar: count 0); 200 reenvio do mesmo clientRequestId. Ordem: corpo →
 * reenvio (antes do Pro: uma assinatura que venceu não vira um sucesso
 * antigo em 403) → Pro → cópia. onDayChanged(toDate) UMA vez, depois da
 * transação (dentro dela os registros novos ainda não são visíveis).
 */
export async function copyFoodLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = copyFoodLogsSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const user = await loadTargetUser(req, res);
    if (!user) return;

    const replay = await findCopyBatch(user._id, parsed.data.clientRequestId);
    if (replay.length > 0) {
      // CP-N2.3: o reenvio também recalcula o dia de destino (idempotente),
      // com a elegibilidade gravada nas cópias.
      const [first] = replay;
      if (first) {
        await onDayChangedSafely({
          userId: user._id,
          timeZone: user.timezone,
          localDates: [first.localDate],
          now: new Date(),
          eligibleLocalDate: first.streakEligible !== false ? first.localDate : null,
        });
      }
      res.status(200).json({ success: true, data: { foodLogs: replay.map(serializeFoodLog), count: replay.length } });
      return;
    }

    const plan = await UserModel.findById(user._id).select(ENTITLEMENT_PROJECTION).lean().exec();
    if (!getEntitlement(plan).isPro) {
      sendErrorResponse(res, { statusCode: 403, code: PRO_REQUIRED_CODE, message: 'Pulse Pro required.' });
      return;
    }

    const now = new Date();
    const result = await copyFoodLogsForUser(user, parsed.data, now);
    // Corrida do mesmo lote (200) também recalcula: idempotente.
    if (result.foodLogs.length > 0) {
      const toDate = parsed.data.toDate;
      await onDayChangedSafely({
        userId: user._id,
        timeZone: user.timezone,
        localDates: [toDate],
        now,
        eligibleLocalDate: result.streakEligible ? toDate : null,
      });
    }
    res
      .status(result.created ? 201 : 200)
      .json({ success: true, data: { foodLogs: result.foodLogs, count: result.foodLogs.length } });
  } catch (err) {
    next(err);
  }
}
