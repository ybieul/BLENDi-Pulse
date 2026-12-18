// apps/api/src/services/promptTargets.service.ts
// CP-N3.4 (item 15, A10/C15) — As metas que o prompt do Pulse AI e do Pantry
// Scanner recebem são as metas de HOJE (getTargetsForDate: o modo da conta —
// app, dieta ou manual —, já resolvido), e não mais os daily*Target do
// perfil (que são só as metas do modo app). O carbo nunca vai cru: vem
// resolvido (antes um dailyCarbTarget ausente virava "undefined g").
// Nada de idade aqui (decisão: a IA não muda por causa da idade).
//
// Falha (banco indisponível, fuso inválido) → as metas do perfil que quem
// chama já resolveu; só loga o motivo (sem id e sem valor).

import type { LocalDate } from '@blendi/shared';

import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';
import { todayLocalDateKey } from '../utils/timezone.utils';
import { getTargetsForDate, type TargetUser } from './dailyTarget.service';

export interface PromptTargets {
  dailyProteinTarget: number;
  dailyCarbTarget: number;
  dailyCalorieTarget: number;
}

export async function todayTargetsForPrompt(user: TargetUser, fallback: PromptTargets, now: Date = new Date()): Promise<PromptTargets> {
  try {
    const today = todayLocalDateKey(user.timezone, now) as LocalDate;
    const targets = await getTargetsForDate(user, today, now);
    return { dailyProteinTarget: targets.protein, dailyCarbTarget: targets.carbs, dailyCalorieTarget: targets.calories };
  } catch (error) {
    logger.warn('nutrition/target-write-failed', 'Falha ao ler a meta de hoje para o prompt.', {
      operation: 'prompt',
      ...describeErrorForLog(error),
    });
    return fallback;
  }
}
