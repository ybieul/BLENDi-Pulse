// apps/api/src/services/historyMaintenance.service.ts
// CP-N1.3 — Lógica dos 3 scripts de correção de dados (apps/api/scripts):
//
// • backfillMacroTargets: grava carbo/gordura nas contas que não têm (pela
//   função única resolveDailyTargets). Com includeDefault200, também troca o
//   carbo 200 do antigo default do schema nas contas que nunca fizeram o
//   onboarding do corpo (hasRealBodyProfile ≠ true) — decisão do Gabriel, 08/12.
// • backfillHydrationLocalDate: dá localDate aos registros de água antigos
//   (dia de createdAt no fuso ATUAL da conta; sem fuso válido → UTC).
// • dropHistoryTtlIndexes: apaga só os índices TTL (expireAfterSeconds) de
//   hydration_logs, supplement_logs e weekly_reports.
//
// Todos: dry-run por padrão (nada é gravado), idempotentes (o filtro de cada
// escrita exige que o campo ainda esteja ausente) e relatório só com
// contagens — nenhum id, e-mail, meta ou quantidade de água.
//
// As coleções entram por uma interface mínima (a Collection do driver serve;
// os testes usam um banco em memória).

import {
  isValidIanaTimezone,
  resolveDailyTargets,
  toLocalDate,
} from '@blendi/shared';

type Doc = Record<string, unknown>;

export interface MaintenanceCollection {
  find(filter: Doc, options?: { projection?: Doc; sort?: Doc }): AsyncIterable<Doc>;
  bulkWrite(operations: Doc[], options?: { ordered?: boolean }): Promise<{ modifiedCount: number }>;
}

export interface IndexedCollection {
  indexes(): Promise<Doc[]>;
  dropIndex(name: string): Promise<unknown>;
}

export interface MaintenanceDb {
  collection(name: string): MaintenanceCollection & IndexedCollection;
}

export interface ScriptMode {
  apply: boolean;
}

/**
 * --dry-run (padrão) ou --apply; qualquer outro argumento fora de `extra` é erro.
 *
 * CP-N4.0 — `valued`: argumentos com valor na forma `--nome=valor` (ex.:
 * `--email=`). Valor vazio, nome repetido ou o nome sem `=` → erro. O valor
 * vai em `values` (chave = o nome, com os `--`) e nunca entra na mensagem de
 * erro (pode ser um e-mail). Sem `valued`, nada muda para os scripts antigos:
 * `--x=y` continua sendo argumento desconhecido.
 */
export function parseScriptArgs(
  argv: readonly string[],
  extra: readonly string[] = [],
  valued: readonly string[] = []
): ScriptMode & { flags: Set<string>; values: Map<string, string> } {
  const known = new Set(['--dry-run', '--apply', ...extra]);
  const withValue = new Set(valued);
  const values = new Map<string, string>();
  const flags: string[] = [];
  const unknown: string[] = [];

  for (const arg of argv) {
    const separator = arg.indexOf('=');
    const name = separator === -1 ? arg : arg.slice(0, separator);
    if (withValue.has(name)) {
      if (separator === -1) throw new Error(`Argumento sem valor: use ${name}=<valor>`);
      const value = arg.slice(separator + 1).trim();
      if (value.length === 0) throw new Error(`Argumento sem valor: use ${name}=<valor>`);
      if (values.has(name)) throw new Error(`Argumento repetido: ${name}`);
      values.set(name, value);
      continue;
    }
    if (known.has(arg)) flags.push(arg);
    // Só o nome: o valor de um --x=y desconhecido pode ser dado pessoal.
    else unknown.push(name);
  }

  if (unknown.length > 0) throw new Error(`Argumento desconhecido: ${unknown.join(' ')}`);
  if (flags.includes('--dry-run') && flags.includes('--apply')) {
    throw new Error('Use --dry-run OU --apply, não os dois.');
  }
  return { apply: flags.includes('--apply'), flags: new Set(flags), values };
}

const DEFAULT_BATCH_SIZE = 500;

/** Escreve um lote; em falha conta o que entrou e o resto como falha. */
async function writeBatch(
  collection: MaintenanceCollection,
  operations: Doc[]
): Promise<{ written: number; failed: number }> {
  if (operations.length === 0) return { written: 0, failed: 0 };
  try {
    const result = await collection.bulkWrite(operations, { ordered: false });
    return { written: result.modifiedCount, failed: 0 };
  } catch (error) {
    const partial = (error as { result?: { modifiedCount?: number } }).result?.modifiedCount ?? 0;
    return { written: partial, failed: operations.length - partial };
  }
}

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

// ─── backfill-macro-targets ──────────────────────────────────────────────────

/** Carbo do antigo default do schema do User (CP-N1.3 tirou o default). */
export const LEGACY_DEFAULT_CARB_TARGET = 200;

export interface MacroBackfillReport {
  mode: 'dry-run' | 'apply';
  /** Contas lidas (todas). */
  accountsRead: number;
  missingCarbs: number;
  missingFat: number;
  /** Só com includeDefault200: carbo 200 em conta sem onboarding do corpo. */
  legacyDefaultCarbs: number;
  /** Contas que receberiam (dry-run) ou receberam (apply) algum valor. */
  toWrite: number;
  written: number;
  /** Metas de hoje regravadas (só contas do carbo 200; ver o relatório do CP-N1.3). */
  dailyTargetsRecorded: number;
  /** Conta com calorias/proteína inválidas (não dá para derivar) ou escrita que falhou. */
  failures: number;
}

export interface MacroBackfillOptions extends ScriptMode {
  includeDefault200: boolean;
  batchSize?: number;
  /**
   * Chamado (só no apply) para cada conta do carbo 200 trocado, DEPOIS da
   * gravação: o script passa recordTargetChange, para a meta de hoje do
   * diário sair do 200 também.
   */
  onLegacyCarbReplaced?: (user: Doc) => Promise<void>;
}

const MACRO_FIELDS = {
  _id: 1,
  timezone: 1,
  goal: 1,
  dailyCalorieTarget: 1,
  dailyProteinTarget: 1,
  dailyCarbTarget: 1,
  dailyFatTarget: 1,
  dailyHydrationTarget: 1,
  hasRealBodyProfile: 1,
};

export async function backfillMacroTargets(
  users: MaintenanceCollection,
  options: MacroBackfillOptions
): Promise<MacroBackfillReport> {
  const report: MacroBackfillReport = {
    mode: options.apply ? 'apply' : 'dry-run',
    accountsRead: 0,
    missingCarbs: 0,
    missingFat: 0,
    legacyDefaultCarbs: 0,
    toWrite: 0,
    written: 0,
    dailyTargetsRecorded: 0,
    failures: 0,
  };
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  let batch: Doc[] = [];

  const flush = async () => {
    if (options.apply) {
      const result = await writeBatch(users, batch);
      report.written += result.written;
      report.failures += result.failed;
    }
    batch = [];
  };

  /**
   * Conta do carbo 200: escrita sozinha (são poucas), para saber se ESTA
   * entrou antes de regravar a meta de hoje. Se a escrita entrou e a meta
   * falhou, a conta não aparece numa 2ª execução (o carbo já não é 200): a
   * falha fica no relatório para conferir à mão.
   */
  const writeLegacy = async (operation: Doc, updated: Doc) => {
    if (!options.apply) return;
    const result = await writeBatch(users, [operation]);
    report.written += result.written;
    report.failures += result.failed;
    if (result.written !== 1 || !options.onLegacyCarbReplaced) return;
    try {
      await options.onLegacyCarbReplaced(updated);
      report.dailyTargetsRecorded += 1;
    } catch {
      report.failures += 1;
    }
  };

  for await (const user of users.find({}, { projection: MACRO_FIELDS, sort: { _id: 1 } })) {
    report.accountsRead += 1;
    const missingCarbs = !isFiniteNumber(user.dailyCarbTarget);
    const missingFat = !isFiniteNumber(user.dailyFatTarget);
    const legacyCandidate =
      options.includeDefault200 &&
      user.dailyCarbTarget === LEGACY_DEFAULT_CARB_TARGET &&
      user.hasRealBodyProfile !== true;
    if (!missingCarbs && !missingFat && !legacyCandidate) continue;

    if (!isFiniteNumber(user.dailyCalorieTarget) || !isFiniteNumber(user.dailyProteinTarget)) {
      report.failures += 1;
      continue;
    }

    const resolved = resolveDailyTargets({
      dailyCalorieTarget: user.dailyCalorieTarget,
      dailyProteinTarget: user.dailyProteinTarget,
      dailyCarbTarget: legacyCandidate ? undefined : (user.dailyCarbTarget as number | undefined),
      dailyFatTarget: user.dailyFatTarget as number | undefined,
    });
    // Derivado que dá 200 de novo: nada muda (e a 2ª execução continua sem trabalho).
    const legacyCarb = legacyCandidate && resolved.carbs !== LEGACY_DEFAULT_CARB_TARGET;
    if (!missingCarbs && !missingFat && !legacyCarb) continue;

    if (missingCarbs) report.missingCarbs += 1;
    if (missingFat) report.missingFat += 1;
    if (legacyCarb) report.legacyDefaultCarbs += 1;
    report.toWrite += 1;

    const set: Doc = {};
    // Filtro com o estado lido: se a pessoa mudou a meta no meio, nada é gravado.
    const filter: Doc = { _id: user._id };
    if (missingCarbs || legacyCarb) {
      set.dailyCarbTarget = resolved.carbs;
      filter.dailyCarbTarget = legacyCarb ? LEGACY_DEFAULT_CARB_TARGET : null;
    }
    if (missingFat) {
      set.dailyFatTarget = resolved.fat;
      filter.dailyFatTarget = null;
    }
    const operation = { updateOne: { filter, update: { $set: set } } };
    if (legacyCarb) {
      await writeLegacy(operation, { ...user, ...set });
      continue;
    }
    batch.push(operation);
    if (batch.length >= batchSize) await flush();
  }
  await flush();
  return report;
}

// ─── backfill-hydration-local-date ───────────────────────────────────────────

export interface HydrationBackfillReport {
  mode: 'dry-run' | 'apply';
  /** Registros sem localDate encontrados. */
  logsWithoutLocalDate: number;
  toWrite: number;
  written: number;
  /** Registros que usaram UTC: conta sem fuso válido ou conta que não existe mais. */
  logsUsingUtc: number;
  accountsWithoutValidTimezone: number;
  logsWithoutAccount: number;
  /** Registro sem createdAt válido ou escrita que falhou. */
  failures: number;
}

export async function backfillHydrationLocalDate(
  db: MaintenanceDb,
  options: ScriptMode & { batchSize?: number }
): Promise<HydrationBackfillReport> {
  const logs = db.collection('hydration_logs');
  const users = db.collection('users');
  const report: HydrationBackfillReport = {
    mode: options.apply ? 'apply' : 'dry-run',
    logsWithoutLocalDate: 0,
    toWrite: 0,
    written: 0,
    logsUsingUtc: 0,
    accountsWithoutValidTimezone: 0,
    logsWithoutAccount: 0,
    failures: 0,
  };
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE * 2;
  /** userId → fuso válido; null = conta sem fuso válido; ausente do mapa = ainda não lida. */
  const timezones = new Map<string, string | null>();
  const missingAccounts = new Set<string>();
  let pending: Doc[] = [];

  const loadTimezones = async (docs: Doc[]) => {
    const ids = [...new Set(docs.map(doc => String(doc.userId)))].filter(
      id => !timezones.has(id) && !missingAccounts.has(id)
    );
    if (ids.length === 0) return;
    const objectIds = docs
      .filter(doc => ids.includes(String(doc.userId)))
      .map(doc => doc.userId)
      .filter((id, index, list) => list.findIndex(other => String(other) === String(id)) === index);
    const found = new Set<string>();
    for await (const user of users.find({ _id: { $in: objectIds } }, { projection: { _id: 1, timezone: 1 } })) {
      const id = String(user._id);
      found.add(id);
      const timezone = typeof user.timezone === 'string' && isValidIanaTimezone(user.timezone) ? user.timezone : null;
      if (timezone === null) report.accountsWithoutValidTimezone += 1;
      timezones.set(id, timezone);
    }
    for (const id of ids) if (!found.has(id)) missingAccounts.add(id);
  };

  const flush = async () => {
    await loadTimezones(pending);
    const operations: Doc[] = [];
    for (const doc of pending) {
      const createdAt = doc.createdAt instanceof Date ? doc.createdAt : null;
      if (!createdAt || !Number.isFinite(createdAt.getTime())) {
        report.failures += 1;
        continue;
      }
      const id = String(doc.userId);
      if (missingAccounts.has(id)) report.logsWithoutAccount += 1;
      const timezone = timezones.get(id) ?? null;
      if (timezone === null) report.logsUsingUtc += 1;
      report.toWrite += 1;
      operations.push({
        updateOne: {
          filter: { _id: doc._id, localDate: null },
          update: { $set: { localDate: toLocalDate(createdAt, timezone ?? 'UTC') } },
        },
      });
    }
    pending = [];
    if (!options.apply) return;
    const result = await writeBatch(logs, operations);
    report.written += result.written;
    report.failures += result.failed;
  };

  // Ordem por _id: gravar localDate não move o documento nessa ordem (nada é lido duas vezes).
  for await (const doc of logs.find(
    { localDate: null },
    { projection: { _id: 1, userId: 1, createdAt: 1 }, sort: { _id: 1 } }
  )) {
    report.logsWithoutLocalDate += 1;
    pending.push(doc);
    if (pending.length >= batchSize) await flush();
  }
  await flush();
  return report;
}

// ─── drop-history-ttl-indexes ────────────────────────────────────────────────

/** As 3 coleções que deixam de expirar (decisão do Gabriel, 08/12). */
export const HISTORY_COLLECTIONS_WITHOUT_TTL = ['hydration_logs', 'supplement_logs', 'weekly_reports'] as const;

export interface TtlIndexReportItem {
  collection: string;
  name: string;
  key: Doc;
  expireAfterSeconds: number;
  dropped: boolean;
}

export interface TtlDropReport {
  mode: 'dry-run' | 'apply';
  indexes: TtlIndexReportItem[];
  /** Coleção que não existe no banco (nada a fazer). */
  missingCollections: string[];
  failures: number;
}

const NAMESPACE_NOT_FOUND = 26;

export async function dropHistoryTtlIndexes(db: MaintenanceDb, options: ScriptMode): Promise<TtlDropReport> {
  const report: TtlDropReport = {
    mode: options.apply ? 'apply' : 'dry-run',
    indexes: [],
    missingCollections: [],
    failures: 0,
  };

  for (const name of HISTORY_COLLECTIONS_WITHOUT_TTL) {
    const collection = db.collection(name);
    let indexes: Doc[];
    try {
      indexes = await collection.indexes();
    } catch (error) {
      if ((error as { code?: unknown }).code === NAMESPACE_NOT_FOUND) {
        report.missingCollections.push(name);
        continue;
      }
      throw error;
    }

    // TTL é o índice com expireAfterSeconds — nunca pelo nome.
    for (const index of indexes) {
      if (typeof index.expireAfterSeconds !== 'number' || typeof index.name !== 'string') continue;
      const item: TtlIndexReportItem = {
        collection: name,
        name: index.name,
        key: (index.key as Doc | undefined) ?? {},
        expireAfterSeconds: index.expireAfterSeconds,
        dropped: false,
      };
      if (options.apply) {
        try {
          await collection.dropIndex(index.name);
          item.dropped = true;
        } catch {
          report.failures += 1;
        }
      }
      report.indexes.push(item);
    }
  }
  return report;
}

/** Relatório em linhas de "chave: valor" (só contagens e nomes de índice). */
export function formatReport(title: string, report: object): string {
  const lines = [`== ${title} ==`];
  for (const [key, value] of Object.entries(report)) {
    lines.push(`${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`);
  }
  return lines.join('\n');
}
