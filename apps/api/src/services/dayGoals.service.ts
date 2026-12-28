// apps/api/src/services/dayGoals.service.ts
// CP-N1.4b — XP e missões a partir do diário: as metas do dia (proteína,
// calorias, água e suplementos) conferidas num lugar só, pelo dia inteiro.
// Chamado pelo ponto único de efeitos (dayEffects.onDayChanged) para cada dia
// que mudou.
//
// Regras (decisões do Gabriel, 08/12):
//   • XP DERIVADO: meta batida e sem XP → dá (só se o registro que disparou é
//     elegível); meta com XP que deixou de bater → tira (sempre, inclusive ao
//     apagar). Chave fixa do XPLog: o DIA da meta.
//   • As metas somam SÓ registros elegíveis (streakEligible): registro
//     atrasado entra no diário mas não dá nem tira XP
//     (nutrition.getEligibleDayTotals).
//   • Suplementos: todos os suplementos ATIVOS do stack com a dose do dia.
//     O stack não guarda histórico, então só é avaliado quando o dia é hoje.
//   • Missões de meta: só hoje e só com registro elegível; marcadas pela
//     lógica de missões de sempre (updateMissionProgress: conclusão, XP da
//     missão e bônus). Missão concluída nunca volta atrás.
//   • XP do blend novo e elegível: chave `YYYY-MM-DD_blend_<blendLogId>`, que
//     sai quando ESSE blend é apagado. Blend antigo (chave com sufixo
//     aleatório) mantém o XP.
//
// Logs: nada de dia, id, meta, total ou registro.

import { isLocalDate, type LocalDate, type XPEventType } from '@blendi/shared';
import mongoose from 'mongoose';

import { DailyMissionModel } from '../models/DailyMission';
import { SupplementLogModel } from '../models/SupplementLog';
import { UserModel, type IUserSupplement } from '../models/User';
import { describeErrorForLog } from '../utils/logSafety.utils';
import { logger } from '../utils/logger';
import { getSupplementConsumedCount, getSupplementDailyTargetCount } from '../utils/supplementProgress.utils';
import { todayLocalDateKey } from '../utils/timezone.utils';
import { XPLogModel } from '../models/XPLog';
import { TARGET_USER_FIELDS, type TargetUser } from './dailyTarget.service';
import { updateMissionProgress } from './missionProgress.service';
import { getEligibleDayTotals } from './nutrition.service';
import { awardXP, revokeXP, type AwardXPResult } from './xp.service';

export type DayGoal = 'protein' | 'calories' | 'hydration' | 'supplements';

/** Meta → tipo de XP (valores em XP_EVENTS) e missão do dia. */
export const DAY_GOALS: ReadonlyArray<{ goal: DayGoal; xpType: XPEventType; mission: string }> = [
  { goal: 'protein', xpType: 'proteinGoal', mission: 'hitProteinGoal' },
  { goal: 'calories', xpType: 'calorieGoal', mission: 'hitCalorieGoal' },
  { goal: 'hydration', xpType: 'hydrationGoal', mission: 'hitHydrationGoal' },
  { goal: 'supplements', xpType: 'supplementGoal', mission: 'completeSuppStack' },
];

const GOAL_XP_TYPES = DAY_GOALS.map(item => item.xpType);

/** Usuário que as metas leem (TargetUser + stack de suplementos). */
export type DayGoalsUser = TargetUser & { supplementStack?: IUserSupplement[] };

export const DAY_GOALS_USER_FIELDS = { ...TARGET_USER_FIELDS, supplementStack: 1 } as const;

export interface DayGoalsResult {
  /** XP ganho nesta ação (metas). */
  xpAwarded: number;
  /** XP tirado nesta ação (metas que deixaram de bater). */
  xpRevoked: number;
  leveledUp: boolean;
  newLevel: number | null;
  /** Metas batidas (só registros elegíveis). */
  goalsHit: DayGoal[];
}

export const EMPTY_DAY_GOALS_RESULT: Readonly<DayGoalsResult> = Object.freeze({
  xpAwarded: 0,
  xpRevoked: 0,
  leveledUp: false,
  newLevel: null,
  goalsHit: [],
});

export interface SyncDayGoalsInput {
  user: DayGoalsUser;
  localDate: LocalDate;
  now: Date;
  /** true = o registro que disparou é elegível (pode dar XP e marcar missão). Apagar: false (só tira). */
  eligible: boolean;
  /** CP-N4.0 — false = não marca missão (ver DayChange.missions). Ausente = marca. */
  missions?: boolean;
}

function toObjectId(id: unknown): mongoose.Types.ObjectId {
  return id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));
}

/** Soma os resultados de XP (xpAwarded = só o que foi dado; nível = o maior). */
export function mergeXpResults(results: ReadonlyArray<Pick<AwardXPResult, 'awarded' | 'amount' | 'leveledUp' | 'newLevel'>>) {
  let xpAwarded = 0;
  let leveledUp = false;
  let newLevel: number | null = null;
  for (const result of results) {
    if (result.awarded) xpAwarded += result.amount;
    if (result.leveledUp) leveledUp = true;
    if (result.newLevel !== null) newLevel = newLevel === null ? result.newLevel : Math.max(newLevel, result.newLevel);
  }
  return { xpAwarded, leveledUp, newLevel };
}

/** Junta os resultados de vários dias (o PATCH muda dois). */
export function mergeDayGoalsResults(results: readonly DayGoalsResult[]): DayGoalsResult {
  const merged = mergeXpResults(results.map(result => ({ awarded: true, amount: result.xpAwarded, leveledUp: result.leveledUp, newLevel: result.newLevel })));
  return {
    ...merged,
    xpRevoked: results.reduce((sum, result) => sum + result.xpRevoked, 0),
    goalsHit: [...new Set(results.flatMap(result => result.goalsHit))],
  };
}

/**
 * Todos os suplementos ATIVOS do stack com a dose do dia (mesma regra de
 * antes do CP-N1.4b). Stack sem ativo → false.
 */
export function isSupplementStackComplete(
  stack: readonly IUserSupplement[] | undefined,
  logs: ReadonlyArray<{ supplementId: string; consumedCount?: number | null }>
): boolean {
  const active = (stack ?? []).filter(item => item.isActive);
  if (active.length === 0) return false;
  const bySupplement = new Map(logs.map(log => [log.supplementId, log]));
  return active.every(item => {
    const log = bySupplement.get(item.supplementId);
    const consumed = log ? getSupplementConsumedCount(log as Parameters<typeof getSupplementConsumedCount>[0]) : 0;
    return consumed >= getSupplementDailyTargetCount(item.dosage, item.dailyTargetCount);
  });
}

async function evaluateGoals(user: DayGoalsUser, localDate: LocalDate, isToday: boolean): Promise<Map<DayGoal, boolean>> {
  const day = await getEligibleDayTotals(user, localDate);
  const result = new Map<DayGoal, boolean>([
    ['protein', day.targets.protein > 0 && day.totals.protein >= day.targets.protein],
    ['calories', day.calorieGoalHit],
    ['hydration', day.targets.hydrationMl > 0 && day.hydrationTotalMl >= day.targets.hydrationMl],
  ]);
  if (isToday) {
    const logs = await SupplementLogModel.find({
      userId: toObjectId(user._id),
      logDate: localDate,
      streakEligible: { $ne: false },
    })
      .select({ supplementId: 1, consumedCount: 1 })
      .lean<Array<{ supplementId: string; consumedCount?: number }>>();
    result.set('supplements', isSupplementStackComplete(user.supplementStack, logs));
  }
  return result;
}

/** Missões de meta de HOJE ainda abertas (sem o documento do dia: todas as batidas). */
async function goalMissionsToMark(userId: mongoose.Types.ObjectId, today: LocalDate, hitMissions: readonly string[]) {
  if (hitMissions.length === 0) return [];
  const doc = await DailyMissionModel.findOne({ userId, missionDate: today })
    .select({ missions: 1 })
    .lean<{ missions?: Array<{ type: string; completed: boolean }> }>();
  if (!doc) return [...hitMissions];
  const open = new Set((doc.missions ?? []).filter(item => !item.completed).map(item => item.type));
  return hitMissions.filter(type => open.has(type));
}

/**
 * Confere as metas de UM dia e dá/tira o XP delas. Missões: só hoje e só
 * com registro elegível. Lança em erro de banco (quem chama decide).
 */
export async function syncDayGoals(input: SyncDayGoalsInput): Promise<DayGoalsResult> {
  const { user, localDate, now, eligible } = input;
  const userId = toObjectId(user._id);
  const today = todayLocalDateKey(user.timezone, now);
  const isToday = localDate === today;

  const [hitByGoal, existingLogs] = await Promise.all([
    evaluateGoals(user, localDate, isToday),
    XPLogModel.find({ userId, logDate: localDate, xpType: { $in: GOAL_XP_TYPES } })
      .select({ xpType: 1 })
      .lean<Array<{ xpType: XPEventType }>>(),
  ]);
  const withXp = new Set(existingLogs.map(log => log.xpType));

  const awarded: AwardXPResult[] = [];
  let xpRevoked = 0;
  const goalsHit: DayGoal[] = [];
  const missions: string[] = [];

  for (const { goal, xpType, mission } of DAY_GOALS) {
    const hit = hitByGoal.get(goal);
    // Meta não avaliada (suplementos fora de hoje): não dá nem tira.
    if (hit === undefined) continue;
    if (hit) {
      goalsHit.push(goal);
      if (!eligible) continue;
      if (!withXp.has(xpType)) awarded.push(await awardXP(String(userId), xpType, user.timezone, undefined, { logDate: localDate }));
      if (isToday && input.missions !== false) missions.push(mission);
    } else if (withXp.has(xpType)) {
      const revoked = await revokeXP(String(userId), xpType, localDate);
      xpRevoked += revoked.amount;
    }
  }

  // Missões em melhor esforço: o XP da meta já foi gravado.
  for (const missionType of await goalMissionsToMark(userId, today, missions)) {
    await updateMissionProgress(String(userId), missionType, user.timezone).catch(error => {
      logger.error('background/task-failed', '[dayGoals.service] updateMissionProgress failed', {
        missionType,
        ...describeErrorForLog(error),
      });
    });
  }

  return { ...mergeXpResults(awarded), xpRevoked, goalsHit };
}

/** Lê o usuário das metas (null se a conta não existe). */
export async function loadDayGoalsUser(userId: unknown): Promise<DayGoalsUser | null> {
  return UserModel.findById(toObjectId(userId)).select(DAY_GOALS_USER_FIELDS).lean<DayGoalsUser>();
}

// ─── XP do blend (Tarefa 4) ─────────────────────────────────────────────────

/** Chave do XPLog do blend novo: o dia do blend e o id dele. */
export function blendXpLogDate(localDate: LocalDate, blendLogId: unknown): string {
  return `${localDate}_blend_${String(blendLogId)}`;
}

/** Blend novo e elegível: XP_EVENTS.blend na chave dele. */
export function awardBlendXP(userId: string, timezone: string, localDate: LocalDate, blendLogId: unknown): Promise<AwardXPResult> {
  return awardXP(userId, 'blend', timezone, undefined, { logDate: blendXpLogDate(localDate, blendLogId) });
}

/**
 * Blend apagado: tira o XP dele (nada acontece se não existe — blend antigo,
 * não elegível ou já tirado). Melhor esforço: falha só loga, sem dado.
 */
export async function revokeBlendXPSafely(userId: string, localDate: string | null | undefined, blendLogId: unknown): Promise<void> {
  if (!isLocalDate(localDate) || blendLogId == null) return;
  try {
    await revokeXP(userId, 'blend', blendXpLogDate(localDate, blendLogId));
  } catch (error) {
    logger.error('background/task-failed', '[dayGoals.service] revoke blend XP failed', describeErrorForLog(error));
  }
}
