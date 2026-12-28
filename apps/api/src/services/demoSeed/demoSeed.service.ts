// apps/api/src/services/demoSeed/demoSeed.service.ts
// CP-N4.0 — As três operações do scripts/seed-demo-data.ts:
//
// • dry-run (padrão): só CONTA — o que iria para o backup, o que seria
//   apagado e o que o cenário criaria, por coleção. Nada é gravado.
// • --apply: backup (arquivo local) → só se o arquivo foi gravado, apaga os
//   dados de nutrição/gamificação da conta → zera o streak pelo ponto único →
//   grava o cenário pelos serviços reais → manifesto (SEMPRE, mesmo se o
//   cenário parar no meio: aí complete = false e o --clean desfaz).
// • --clean (com --apply): apaga SÓ o que está nos manifestos da conta, tira
//   o XP deles pelo revokeXP, reconfere os dias do período pelo ponto único
//   (dias ativos, streak, XP de meta), regrava a meta de hoje e apaga os
//   manifestos. Rodar de novo não acha manifesto e não faz nada. Não restaura
//   o backup.
//
// Tudo pelo userId da conta achada pelo e-mail (nunca outra). O resultado só
// tem contagens, nomes de coleção, o nome do banco e o caminho do backup.

import { calculateLevel, isValidIanaTimezone, longestStreakRun, localDateRange, type LocalDate } from '@blendi/shared';

import { getEntitlement } from '../../utils/entitlement.utils';
import { todayLocalDateKey } from '../../utils/timezone.utils';
import {
  ACCOUNT_DATA_COLLECTIONS,
  DemoSeedRefusal,
  backupCounts,
  collectAccountBackup,
  collectCreatedIds,
  countAccountData,
  countManifestDocs,
  deleteManifestDocs,
  deleteManifests,
  findManifestXpLogs,
  findTargetAccount,
  insertManifest,
  readManifests,
  restoreUserAfterClean,
  serializeBackup,
  setDerivedAfterClean,
  stampDocument,
  toObjectId,
  wipeAccountData,
  type AccountDataCollection,
  type SeedDb,
} from './accountData';
import { applyScenario, type ApplyScenarioResult } from './applyScenario';
import { countEvents, generateScenario, type DemoEventType, type DemoScenario } from './generateScenario';
import { DEMO_SCENARIO_VERSION } from './scenario';

/** Os serviços reais que a limpeza e o seed usam (injetados: o script passa os de verdade). */
export interface DemoSeedServices {
  onDayChanged(change: {
    userId: unknown;
    timeZone: string;
    localDates: readonly string[];
    now: Date;
    eligibleLocalDate?: string | null;
    missions?: boolean;
  }): Promise<unknown>;
  revokeXP(userId: string, xpType: string, logDate: string): Promise<unknown>;
  recordTargetChange(user: { _id: unknown; timezone: string }, now: Date): Promise<void>;
  /** Ainda há alguma versão de dieta na conta (depois da limpeza)? */
  hasDietPlan(userId: unknown): Promise<boolean>;
  /** Dias ativos que sobraram (para o maior streak). */
  activeDays(userId: unknown): Promise<string[]>;
  totalXP(userId: unknown): Promise<number>;
  storeWeeklyReport(userId: unknown, weekStartDate: string, weekEndDate: string, now: Date): Promise<unknown>;
  /**
   * Conferência prévia (preflight.ts): lança DemoSeedRefusal se o cenário
   * não passaria nas regras de meta da conta. Roda antes do backup.
   */
  preflight(userId: unknown, scenario: DemoScenario, seed?: string): Promise<void>;
}

export interface DemoSeedIo {
  /** Grava o backup; devolve o caminho (lança se não gravou). */
  writeBackup(fileName: string, content: string): Promise<string>;
  onDayDone?(index: number, total: number): void;
}

export interface DemoSeedOptions {
  email: string | undefined;
  apply: boolean;
  now: Date;
  seed?: string;
}

export interface SeedReport {
  mode: 'dry-run' | 'apply';
  database: string;
  plan: 'pro' | 'free';
  /** O que existe hoje na conta (= o que vai para o backup e é apagado). */
  existing: Record<AccountDataCollection, number>;
  hasPreviousManifest: boolean;
  scenario: { from: string; to: string; actions: Record<DemoEventType, number> };
  backupPath?: string;
  deleted?: Record<AccountDataCollection, number>;
  applied?: ApplyScenarioResult;
  created?: Record<AccountDataCollection, number>;
  complete?: boolean;
  /** Mensagem do erro que parou o cenário (sem dado), se parou. */
  stoppedBy?: string;
}

export interface CleanReport {
  mode: 'dry-run' | 'apply';
  database: string;
  manifests: number;
  /** Documentos dos manifestos que ainda existem (dry-run) ou apagados (apply). */
  documents: Record<AccountDataCollection, number>;
  xpRevoked?: number;
  daysRechecked?: number;
}

async function accountContext(db: SeedDb, email: string | undefined) {
  const account = await findTargetAccount(db, email);
  if (!isValidIanaTimezone(account.timezone)) throw new DemoSeedRefusal('A conta não tem um fuso válido: nada foi feito.');
  return account;
}

/** Nome do arquivo de backup: data + hash curto do userId (nunca o id nem o e-mail). */
export function backupFileName(userId: unknown, now: Date, hash: (text: string) => string): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  return `${stamp}-${hash(String(userId)).slice(0, 8)}.json`;
}

function describeStop(error: unknown): string {
  if (!(error instanceof Error)) return 'erro desconhecido';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? `${error.name} (${code})` : error.name;
}

export async function runDemoSeed(
  db: SeedDb,
  services: DemoSeedServices,
  io: DemoSeedIo & { hash(text: string): string },
  options: DemoSeedOptions
): Promise<SeedReport> {
  const account = await accountContext(db, options.email);
  const userId = account._id;
  const today = todayLocalDateKey(account.timezone, options.now);
  const scenario = generateScenario({ today, timeZone: account.timezone, now: options.now, seed: options.seed });
  // 0. Conferência prévia (dry-run e apply), antes de copiar ou apagar.
  await services.preflight(userId, scenario, options.seed);
  const report: SeedReport = {
    mode: options.apply ? 'apply' : 'dry-run',
    database: db.databaseName,
    plan: getEntitlement(account).isPro ? 'pro' : 'free',
    existing: await countAccountData(db, userId),
    hasPreviousManifest: (await readManifests(db, userId)).length > 0,
    scenario: { from: scenario.from, to: scenario.to, actions: countEvents(scenario) },
  };
  if (!options.apply) return report;

  // 1. Backup ANTES de apagar. Falhou → lança e nada é apagado.
  const backup = await collectAccountBackup(db, userId, options.now);
  report.backupPath = await io.writeBackup(backupFileName(userId, options.now, io.hash), serializeBackup(backup));
  const saved = backupCounts(backup);
  for (const { name } of ACCOUNT_DATA_COLLECTIONS) {
    if (saved[name] !== report.existing[name]) {
      // Mudou entre a contagem e a cópia (o app gravou no meio): o backup
      // tem o estado mais novo; segue com ele.
      report.existing[name] = saved[name];
    }
  }

  // 2. Apaga (manifestos antigos também: os documentos deles sumiram).
  report.deleted = await wipeAccountData(db, userId);
  await deleteManifests(db, userId);
  // Streak atual e último dia pelo ponto único (sem dia ativo → 0).
  await services.onDayChanged({ userId, timeZone: account.timezone, localDates: [], now: options.now, missions: false });

  // 3. Cenário pelos serviços reais; 4. manifesto sempre.
  const progress = {
    result: {
      applied: countEvents({ from: scenario.from, to: scenario.to, days: [] }),
      adaptations: { optionBAsA: 0, reportsSkippedFree: 0 },
      blendsCreated: 0,
      supplementIds: [] as string[],
      pro: report.plan === 'pro',
    } satisfies ApplyScenarioResult,
  };
  let complete = false;
  try {
    await applyScenario(userId, scenario, {
      stamp: (collection, id, at, fields) => stampDocument(db, collection, userId, id, at, fields),
      storeWeeklyReport: services.storeWeeklyReport,
      onDayDone: io.onDayDone,
      seed: options.seed,
    }, progress);
    complete = true;
  } catch (error) {
    report.stoppedBy = describeStop(error);
  } finally {
    const ids = await collectCreatedIds(db, userId);
    await insertManifest(db, {
      userId,
      createdAt: options.now,
      scenarioVersion: DEMO_SCENARIO_VERSION,
      from: scenario.from,
      to: scenario.to,
      ids,
      supplementIds: progress.result.supplementIds,
      blendCount: progress.result.blendsCreated,
      complete,
    });
    report.created = Object.fromEntries(Object.entries(ids).map(([name, list]) => [name, list.length])) as Record<AccountDataCollection, number>;
  }
  report.applied = progress.result;
  report.complete = complete;
  return report;
}

export async function runDemoClean(db: SeedDb, services: DemoSeedServices, options: DemoSeedOptions): Promise<CleanReport> {
  const account = await accountContext(db, options.email);
  const userId = account._id;
  const manifests = await readManifests(db, userId);
  const report: CleanReport = {
    mode: options.apply ? 'apply' : 'dry-run',
    database: db.databaseName,
    manifests: manifests.length,
    documents: await countManifestDocs(db, userId, manifests),
  };
  if (!options.apply || manifests.length === 0) return report;

  // XP pelo serviço real (desconta do totalXP); o resto, direto pelos ids.
  const xpLogs = await findManifestXpLogs(db, userId, manifests);
  for (const log of xpLogs) await services.revokeXP(String(userId), log.xpType, log.logDate);
  report.xpRevoked = xpLogs.length;
  const deleted = await deleteManifestDocs(db, userId, manifests, ['xp_logs']);
  report.documents = { ...deleted, xp_logs: xpLogs.length };

  await restoreUserAfterClean(db, userId, manifests, await services.hasDietPlan(userId));

  // Derivados pelos serviços reais: cada dia do período (dias ativos que
  // sobraram, XP de meta que deixou de bater, streak) e a meta de hoje.
  const dates = new Set<LocalDate>();
  for (const manifest of manifests) {
    for (const day of localDateRange(manifest.from as LocalDate, manifest.to as LocalDate)) dates.add(day);
  }
  await services.onDayChanged({ userId, timeZone: account.timezone, localDates: [...dates].sort(), now: options.now, missions: false });
  report.daysRechecked = dates.size;
  await services.recordTargetChange({ _id: userId, timezone: account.timezone }, options.now);

  const longest = longestStreakRun(await services.activeDays(userId));
  const level = calculateLevel(await services.totalXP(userId)).level;
  await setDerivedAfterClean(db, toObjectId(userId), { longestStreak: longest, level });
  await deleteManifests(db, userId);
  return report;
}
