// apps/api/src/services/activityBackfill.service.ts
// CP-N1.4a — Lógica do script scripts/backfill-activity-days.ts:
//
//   1. marca streakEligible: true nos registros sem o campo (food_logs,
//      hydration_logs, supplement_logs) — registro antigo conta como elegível;
//   2. por conta, cria os ActivityDay que faltam a partir dos registros:
//      • FoodLog e HydrationLog pelo localDate (água antiga sem localDate:
//        o dia do createdAt no fuso da conta);
//      • SupplementLog pelo logDate;
//      • BlendLog SEM localDate (anterior ao CP-N1.2, ainda sem FoodLog) pelo
//        dia do createdAt no fuso da conta — o blend com localDate já tem o
//        FoodLog dele, com a elegibilidade certa;
//   3. recalcula o streak de cada conta com computeStreak, pelos dias do
//      passo 2 mais os ActivityDay que já existem (criados pela API desde o
//      deploy); longestStreak = max(atual, maior sequência do histórico).
//
// Fuso inválido ou ausente → UTC (contado no relatório). Dry-run por padrão
// (nada é gravado). Idempotente: a segunda execução no mesmo dia não muda
// nada. A escrita do streak exige o streakRevision lido DEPOIS de criar os
// dias: se a API recalculou no meio, o valor dela (que já viu os dias) fica.
// Relatório só com contagens — nenhum id, dia, fuso ou registro.

import {
  computeStreak,
  isLocalDate,
  isValidIanaTimezone,
  longestStreakRun,
  toLocalDate,
  todayLocalDate,
  type LocalDate,
} from '@blendi/shared';

import { parseScriptArgs, type ScriptMode } from './historyMaintenance.service';

type Doc = Record<string, unknown>;

export interface BackfillCollection {
  find(filter: Doc, options?: { projection?: Doc; sort?: Doc }): AsyncIterable<Doc>;
  countDocuments(filter: Doc): Promise<number>;
  bulkWrite(
    operations: Doc[],
    options?: { ordered?: boolean }
  ): Promise<{ modifiedCount: number; upsertedCount?: number; matchedCount?: number }>;
}

export interface BackfillDb {
  collection(name: string): BackfillCollection;
}

export interface ActivityBackfillReport {
  mode: 'dry-run' | 'apply';
  accountsRead: number;
  accountsWithoutValidTimezone: number;
  /** Registros sem streakEligible (dry-run: a marcar; apply: marcados). */
  foodLogsMarked: number;
  hydrationLogsMarked: number;
  supplementLogsMarked: number;
  /** Dias de atividade que faltavam (dry-run: a criar; apply: criados). */
  activityDaysCreated: number;
  /** Contas com streak (atual, último dia ou recorde) diferente do recalculado. */
  streaksRecalculated: number;
  /** Conta que a API recalculou no meio (o valor da API ficou). */
  streaksSkippedConcurrent: number;
  failures: number;
}

export { parseScriptArgs };

const ELIGIBLE = { streakEligible: { $ne: false } };
const MARKED_COLLECTIONS = [
  ['food_logs', 'foodLogsMarked'],
  ['hydration_logs', 'hydrationLogsMarked'],
  ['supplement_logs', 'supplementLogsMarked'],
] as const;

function dayOf(doc: Doc, field: string, timezone: string): LocalDate | null {
  const value = doc[field];
  if (isLocalDate(value)) return value;
  const createdAt = doc.createdAt instanceof Date ? doc.createdAt : null;
  if (!createdAt || !Number.isFinite(createdAt.getTime())) return null;
  return toLocalDate(createdAt, timezone);
}

async function collect(
  collection: BackfillCollection,
  filter: Doc,
  projection: Doc,
  toDay: (doc: Doc) => LocalDate | null,
  into: Set<string>
): Promise<void> {
  for await (const doc of collection.find(filter, { projection })) {
    const day = toDay(doc);
    if (day) into.add(day);
  }
}

export async function backfillActivityDays(
  db: BackfillDb,
  options: ScriptMode & { now?: Date }
): Promise<ActivityBackfillReport> {
  const now = options.now ?? new Date();
  const report: ActivityBackfillReport = {
    mode: options.apply ? 'apply' : 'dry-run',
    accountsRead: 0,
    accountsWithoutValidTimezone: 0,
    foodLogsMarked: 0,
    hydrationLogsMarked: 0,
    supplementLogsMarked: 0,
    activityDaysCreated: 0,
    streaksRecalculated: 0,
    streaksSkippedConcurrent: 0,
    failures: 0,
  };

  // ── 1. streakEligible nos registros antigos ────────────────────────────────
  for (const [name, key] of MARKED_COLLECTIONS) {
    const collection = db.collection(name);
    const missing = { streakEligible: null };
    if (!options.apply) {
      report[key] = await collection.countDocuments(missing);
      continue;
    }
    try {
      const result = await collection.bulkWrite(
        [{ updateMany: { filter: missing, update: { $set: { streakEligible: true } } } }],
        { ordered: false }
      );
      report[key] = result.modifiedCount;
    } catch {
      report.failures += 1;
    }
  }

  const users = db.collection('users');
  const foodLogs = db.collection('food_logs');
  const hydrationLogs = db.collection('hydration_logs');
  const supplementLogs = db.collection('supplement_logs');
  const blendLogs = db.collection('blend_logs');
  const activityDays = db.collection('activity_days');

  // ── 2 e 3. Dias de atividade e streak, conta a conta ──────────────────────
  for await (const account of users.find({}, { projection: { _id: 1, timezone: 1 }, sort: { _id: 1 } })) {
    report.accountsRead += 1;
    try {
      const userId = account._id;
      const validTimezone = typeof account.timezone === 'string' && isValidIanaTimezone(account.timezone);
      if (!validTimezone) report.accountsWithoutValidTimezone += 1;
      const timezone = validTimezone ? (account.timezone as string) : 'UTC';

      const fromRecords = new Set<string>();
      await collect(foodLogs, { userId, ...ELIGIBLE }, { localDate: 1 }, doc => dayOf(doc, 'localDate', timezone), fromRecords);
      await collect(
        hydrationLogs,
        { userId, ...ELIGIBLE },
        { localDate: 1, createdAt: 1 },
        doc => dayOf(doc, 'localDate', timezone),
        fromRecords
      );
      await collect(supplementLogs, { userId, ...ELIGIBLE }, { logDate: 1 }, doc => dayOf(doc, 'logDate', timezone), fromRecords);
      await collect(
        blendLogs,
        { userId, localDate: null },
        { createdAt: 1 },
        doc => dayOf(doc, 'localDate', timezone),
        fromRecords
      );

      const existing = new Set<string>();
      await collect(activityDays, { userId }, { localDate: 1 }, doc => dayOf(doc, 'localDate', timezone), existing);

      const missingDays = [...fromRecords].filter(day => !existing.has(day)).sort();
      if (missingDays.length > 0) {
        if (options.apply) {
          const result = await activityDays.bulkWrite(
            missingDays.map(localDate => ({
              updateOne: {
                filter: { userId, localDate },
                update: { $setOnInsert: { userId, localDate, createdAt: now } },
                upsert: true,
              },
            })),
            { ordered: false }
          );
          report.activityDaysCreated += result.upsertedCount ?? 0;
        } else {
          report.activityDaysCreated += missingDays.length;
        }
      }

      // Estado da conta lido DEPOIS de criar os dias (ver o cabeçalho).
      let state: Doc | null = null;
      for await (const doc of users.find(
        { _id: userId },
        { projection: { currentStreak: 1, longestStreak: 1, lastStreakDate: 1, streakRevision: 1 } }
      )) {
        state = doc;
      }
      if (!state) continue;

      const allDays = [...new Set([...fromRecords, ...existing])];
      const today = todayLocalDate(timezone, now);
      const { current, lastActiveDate } = computeStreak(allDays, today);
      const storedLongest = typeof state.longestStreak === 'number' ? state.longestStreak : 0;
      const longest = Math.max(storedLongest, longestStreakRun(allDays), current);

      const unchanged =
        state.currentStreak === current &&
        (state.lastStreakDate ?? null) === lastActiveDate &&
        storedLongest === longest;
      if (unchanged) continue;

      report.streaksRecalculated += 1;
      if (!options.apply) continue;

      const update: Doc = { $set: { currentStreak: current, longestStreak: longest } };
      if (lastActiveDate) (update.$set as Doc).lastStreakDate = lastActiveDate;
      else update.$unset = { lastStreakDate: 1 };
      const revision = typeof state.streakRevision === 'number' ? state.streakRevision : null;
      const result = await users.bulkWrite(
        [{ updateOne: { filter: { _id: userId, streakRevision: revision }, update } }],
        { ordered: false }
      );
      if ((result.matchedCount ?? result.modifiedCount) === 0) {
        report.streaksRecalculated -= 1;
        report.streaksSkippedConcurrent += 1;
      }
    } catch {
      report.failures += 1;
    }
  }

  return report;
}
