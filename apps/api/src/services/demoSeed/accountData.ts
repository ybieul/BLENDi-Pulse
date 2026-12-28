// apps/api/src/services/demoSeed/accountData.ts
// CP-N4.0 — Os dados de nutrição e gamificação de UMA conta: achar a conta
// pelo e-mail (como o login), contar, copiar (backup), apagar e o
// manifesto do seed. Só pelo driver (interface mínima SeedDb: a Db do
// Mongo serve; os testes usam um banco em memória) e SEMPRE com o userId da
// conta no filtro — nenhuma escrita sem ele.
//
// O que fica de fora (nunca lido nem apagado aqui): conta, perfil, metas do
// perfil (daily*Target), assinatura (isPro e campos do RevenueCat),
// consentimento, onboarding, tutorial, favoritos, listas de compras,
// conversas do Pulse AI, fotos, AiUsage, UsageCounter e NotificationLog.
//
// Nada daqui imprime dado: quem chama recebe contagens e nomes de coleção.

import { DEFAULT_TARGET_MODE, loginSchema } from '@blendi/shared';
import mongoose from 'mongoose';

import { ENTITLEMENT_PROJECTION } from '../../utils/entitlement.utils';

type Doc = Record<string, unknown>;

export interface SeedCursor {
  toArray(): Promise<Doc[]>;
}

export interface SeedCollection {
  find(filter: Doc, options?: { projection?: Doc }): SeedCursor;
  countDocuments(filter: Doc): Promise<number>;
  deleteMany(filter: Doc): Promise<{ deletedCount?: number }>;
  insertOne(doc: Doc): Promise<unknown>;
  updateOne(filter: Doc, update: Doc): Promise<{ matchedCount?: number; modifiedCount?: number }>;
}

export interface SeedDb {
  /** Nome do banco (o relatório mostra só ele; nunca o endereço). */
  databaseName: string;
  collection(name: string): SeedCollection;
}

/** Coleção dos manifestos do seed (fora dos modelos do app — ver o relatório do CP-N4.0). */
export const DEMO_SEED_MANIFEST_COLLECTION = 'demo_seed_manifests';

/**
 * Coleções de nutrição e gamificação da conta: entram no backup, são
 * apagadas antes do seed e são o que o seed cria. `why` vai no dry-run e no
 * relatório.
 */
export const ACCOUNT_DATA_COLLECTIONS = [
  { name: 'food_logs', why: 'registros do diário (dieta, rápidos, blends, alimentos, refeições salvas)' },
  { name: 'hydration_logs', why: 'água' },
  { name: 'supplement_logs', why: 'suplementos tomados' },
  { name: 'blend_logs', why: 'blends (o FoodLog do blend sai junto em food_logs)' },
  { name: 'daily_targets', why: 'meta gravada de cada dia (derivada dos registros e da dieta)' },
  { name: 'activity_days', why: 'dias ativos do streak (derivados dos registros)' },
  { name: 'xp_logs', why: 'XP de metas, blends e missões (derivado)' },
  { name: 'daily_missions', why: 'missões do dia (derivadas)' },
  { name: 'weekly_reports', why: 'relatórios semanais (derivados do diário)' },
  { name: 'user_foods', why: 'Meus alimentos (a dieta e os registros apontam para eles)' },
  { name: 'saved_meals', why: 'refeições salvas' },
  { name: 'diet_plans', why: 'dieta (todas as versões)' },
] as const;

export type AccountDataCollection = (typeof ACCOUNT_DATA_COLLECTIONS)[number]['name'];

/**
 * Campos do User que são derivados dos dados acima ou configuração de
 * nutrição que o cenário troca. Entram no backup; o seed zera/troca; a
 * limpeza recalcula pelos serviços reais.
 */
export const ACCOUNT_DATA_USER_FIELDS = [
  { field: 'currentStreak', why: 'streak atual (recalculado pelo ponto único de efeitos)' },
  { field: 'longestStreak', why: 'maior streak (derivado dos dias ativos)' },
  { field: 'lastStreakDate', why: 'último dia do streak (recalculado pelo ponto único)' },
  { field: 'streakRevision', why: 'contador de recálculos do streak (só copiado; continua subindo)' },
  { field: 'totalXP', why: 'XP total (soma dos XPLog)' },
  { field: 'lastLevelUp', why: 'último nível avisado (some com o XP)' },
  { field: 'blendCount', why: 'contador de blends' },
  { field: 'supplementStack', why: 'stack de suplementos (o cenário põe Creatina, Whey e Vitamina D)' },
  { field: 'supplementStackHistory', why: 'histórico do stack (CP-N4.2: quando cada suplemento entrou e saiu)' },
  { field: 'targetMode', why: 'modo de meta (o cenário usa "Seguir minha dieta"; volta a "O BLENDi calcula" se apontava para a dieta apagada)' },
  { field: 'dietTargetsBasis', why: 'base da meta da dieta (o cenário usa os totais da nutricionista)' },
  { field: 'manualTargets', why: 'metas manuais (só copiadas; não mudam)' },
  { field: 'floorConfirmedAt', why: 'confirmação do piso (só copiada; não muda)' },
  { field: 'floorConfirmedFor', why: 'confirmação do piso (só copiada; não muda)' },
  { field: 'targetNotice', why: 'aviso único da meta (sai: a dieta a que ele se refere some)' },
] as const;

/** O que NUNCA é tocado (vai no relatório do dry-run). */
export const ACCOUNT_DATA_KEPT = [
  'conta e perfil (nome, e-mail, corpo, metas do perfil)',
  'assinatura (isPro e campos do RevenueCat)',
  'consentimento de dados de saúde',
  'onboarding e tutorial',
  'favoritos, listas de compras, conversas do Pulse AI e fotos',
  'AiUsage, UsageCounter e NotificationLog',
] as const;

export class DemoSeedRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DemoSeedRefusal';
  }
}

export function toObjectId(id: unknown): mongoose.Types.ObjectId {
  return id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));
}

/** Filtro da conta: o ObjectId (e o texto dele, para documento antigo gravado como texto). */
export function accountFilter(userId: unknown): Doc {
  const id = toObjectId(userId);
  return { userId: { $in: [id, String(id)] } };
}

export interface TargetAccount {
  _id: mongoose.Types.ObjectId;
  timezone: string;
  /** Só para getEntitlement (nunca impresso). */
  isPro?: boolean | null;
}

/**
 * A conta do e-mail, normalizado como o login (loginSchema). Recusa sem
 * e-mail, e-mail inválido, nenhuma conta ou mais de uma. A mensagem nunca
 * leva o e-mail.
 */
export async function findTargetAccount(db: SeedDb, rawEmail: string | undefined): Promise<TargetAccount> {
  if (rawEmail === undefined || rawEmail.trim().length === 0) {
    throw new DemoSeedRefusal('Informe a conta: --email=<email>.');
  }
  const parsed = loginSchema.shape.email.safeParse(rawEmail.trim());
  if (!parsed.success) throw new DemoSeedRefusal('E-mail inválido.');
  const found = await db
    .collection('users')
    .find({ email: parsed.data }, { projection: { _id: 1, timezone: 1, ...ENTITLEMENT_PROJECTION } })
    .toArray();
  if (found.length === 0) throw new DemoSeedRefusal('Nenhuma conta com esse e-mail.');
  if (found.length > 1) throw new DemoSeedRefusal('Mais de uma conta com esse e-mail: nada foi feito.');
  const [account] = found as unknown as TargetAccount[];
  if (!account) throw new DemoSeedRefusal('Nenhuma conta com esse e-mail.');
  return account;
}

/** Documentos da conta por coleção (só contagem). */
export async function countAccountData(db: SeedDb, userId: unknown): Promise<Record<AccountDataCollection, number>> {
  const counts = {} as Record<AccountDataCollection, number>;
  for (const { name } of ACCOUNT_DATA_COLLECTIONS) {
    counts[name] = await db.collection(name).countDocuments(accountFilter(userId));
  }
  return counts;
}

const USER_FIELD_NAMES = ACCOUNT_DATA_USER_FIELDS.map(item => item.field);

/** Os campos do User (só os da lista acima) como estão no banco. */
export async function readAccountUserFields(db: SeedDb, userId: unknown): Promise<Doc> {
  const projection = Object.fromEntries(USER_FIELD_NAMES.map(field => [field, 1]));
  const [user] = await db.collection('users').find({ _id: toObjectId(userId) }, { projection }).toArray();
  if (!user) throw new DemoSeedRefusal('A conta sumiu no meio: nada foi feito.');
  const { _id: _ignored, ...fields } = user;
  return fields;
}

export interface AccountBackup {
  kind: 'blendi-demo-seed-backup';
  /** Versão do formato do arquivo. */
  format: number;
  createdAt: Date;
  database: string;
  userId: mongoose.Types.ObjectId;
  collections: Record<AccountDataCollection, Doc[]>;
  userFields: Doc;
}

export const ACCOUNT_BACKUP_FORMAT = 1;

/** Copia tudo o que vai ser apagado (coleções + campos do User). */
export async function collectAccountBackup(db: SeedDb, userId: unknown, now: Date): Promise<AccountBackup> {
  const collections = {} as Record<AccountDataCollection, Doc[]>;
  for (const { name } of ACCOUNT_DATA_COLLECTIONS) {
    collections[name] = await db.collection(name).find(accountFilter(userId)).toArray();
  }
  return {
    kind: 'blendi-demo-seed-backup',
    format: ACCOUNT_BACKUP_FORMAT,
    createdAt: now,
    database: db.databaseName,
    userId: toObjectId(userId),
    collections,
    userFields: await readAccountUserFields(db, userId),
  };
}

/**
 * JSON estendido do Mongo (EJSON canônico): ObjectId e Date voltam como
 * eram — é o que permite restaurar com insertMany depois.
 */
export function serializeBackup(backup: AccountBackup): string {
  return mongoose.mongo.BSON.EJSON.stringify(backup, undefined, 2, { relaxed: false });
}

export function parseBackup(text: string): AccountBackup {
  return mongoose.mongo.BSON.EJSON.parse(text, { relaxed: false }) as AccountBackup;
}

/** Contagens de um backup (o relatório mostra só isto). */
export function backupCounts(backup: AccountBackup): Record<AccountDataCollection, number> {
  return Object.fromEntries(
    ACCOUNT_DATA_COLLECTIONS.map(({ name }) => [name, backup.collections[name]?.length ?? 0])
  ) as Record<AccountDataCollection, number>;
}

/**
 * Apaga os dados de nutrição e gamificação da conta e zera os derivados que
 * NÃO são do ponto único (XP, nível avisado, blendCount, maior streak). O
 * streak atual e o último dia do streak saem pelo ponto único de efeitos
 * (quem chama roda onDayChanged depois — a guarda do streak exige). O modo de
 * meta volta ao padrão só se apontava para a dieta (que foi apagada).
 */
export async function wipeAccountData(db: SeedDb, userId: unknown): Promise<Record<AccountDataCollection, number>> {
  const deleted = {} as Record<AccountDataCollection, number>;
  for (const { name } of ACCOUNT_DATA_COLLECTIONS) {
    const result = await db.collection(name).deleteMany(accountFilter(userId));
    deleted[name] = result.deletedCount ?? 0;
  }
  const users = db.collection('users');
  const _id = toObjectId(userId);
  await users.updateOne(
    { _id },
    {
      $set: { totalXP: 0, blendCount: 0, longestStreak: 0, supplementStack: [] },
      $unset: { lastLevelUp: 1, targetNotice: 1, supplementStackHistory: 1 },
    }
  );
  await users.updateOne({ _id, targetMode: 'diet' }, { $set: { targetMode: DEFAULT_TARGET_MODE } });
  return deleted;
}

// ─── Manifesto ───────────────────────────────────────────────────────────────

export interface DemoSeedManifest {
  _id?: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  createdAt: Date;
  scenarioVersion: number;
  /** Período do cenário (a limpeza reconfere estes dias). */
  from: string;
  to: string;
  /** _ids criados, por coleção. */
  ids: Record<AccountDataCollection, mongoose.Types.ObjectId[]>;
  /** supplementId de cada suplemento que o seed pôs no stack. */
  supplementIds: string[];
  /** Blends criados (a limpeza desconta do blendCount). */
  blendCount: number;
  /** A gravação terminou sem erro (false = parou no meio; rode --clean). */
  complete: boolean;
}

/**
 * Tudo da conta nas coleções acima, DEPOIS do seed: como a conta foi
 * esvaziada antes, é tudo do seed (ver o risco no relatório: um registro do
 * app feito durante o seed entra junto).
 */
export async function collectCreatedIds(db: SeedDb, userId: unknown): Promise<Record<AccountDataCollection, mongoose.Types.ObjectId[]>> {
  const ids = {} as Record<AccountDataCollection, mongoose.Types.ObjectId[]>;
  for (const { name } of ACCOUNT_DATA_COLLECTIONS) {
    const docs = await db.collection(name).find(accountFilter(userId), { projection: { _id: 1 } }).toArray();
    ids[name] = docs.map(doc => doc._id as mongoose.Types.ObjectId);
  }
  return ids;
}

export async function insertManifest(db: SeedDb, manifest: DemoSeedManifest): Promise<void> {
  await db.collection(DEMO_SEED_MANIFEST_COLLECTION).insertOne({ ...manifest, userId: toObjectId(manifest.userId) });
}

export async function readManifests(db: SeedDb, userId: unknown): Promise<DemoSeedManifest[]> {
  return (await db
    .collection(DEMO_SEED_MANIFEST_COLLECTION)
    .find({ userId: toObjectId(userId) })
    .toArray()) as unknown as DemoSeedManifest[];
}

export async function deleteManifests(db: SeedDb, userId: unknown): Promise<number> {
  const result = await db.collection(DEMO_SEED_MANIFEST_COLLECTION).deleteMany({ userId: toObjectId(userId) });
  return result.deletedCount ?? 0;
}

/** Ids de uma coleção somados de todos os manifestos (sem repetir). */
export function manifestIds(manifests: readonly DemoSeedManifest[], name: AccountDataCollection): mongoose.Types.ObjectId[] {
  const seen = new Map<string, mongoose.Types.ObjectId>();
  for (const manifest of manifests) {
    for (const id of manifest.ids?.[name] ?? []) seen.set(String(id), toObjectId(id));
  }
  return [...seen.values()];
}

/** Quantos dos ids dos manifestos ainda existem (dry-run da limpeza). */
export async function countManifestDocs(
  db: SeedDb,
  userId: unknown,
  manifests: readonly DemoSeedManifest[]
): Promise<Record<AccountDataCollection, number>> {
  const counts = {} as Record<AccountDataCollection, number>;
  for (const { name } of ACCOUNT_DATA_COLLECTIONS) {
    const ids = manifestIds(manifests, name);
    counts[name] = ids.length === 0 ? 0 : await db.collection(name).countDocuments({ ...accountFilter(userId), _id: { $in: ids } });
  }
  return counts;
}

/**
 * Apaga só os documentos dos manifestos (sempre com o userId no filtro),
 * menos as coleções em `skip` (o XP sai pelo revokeXP, em quem chama).
 */
export async function deleteManifestDocs(
  db: SeedDb,
  userId: unknown,
  manifests: readonly DemoSeedManifest[],
  skip: readonly AccountDataCollection[] = []
): Promise<Record<AccountDataCollection, number>> {
  const deleted = {} as Record<AccountDataCollection, number>;
  for (const { name } of ACCOUNT_DATA_COLLECTIONS) {
    const ids = manifestIds(manifests, name);
    if (skip.includes(name) || ids.length === 0) {
      deleted[name] = 0;
      continue;
    }
    const result = await db.collection(name).deleteMany({ ...accountFilter(userId), _id: { $in: ids } });
    deleted[name] = result.deletedCount ?? 0;
  }
  return deleted;
}

/** XPLog dos manifestos que ainda existem (a limpeza tira um a um pelo revokeXP). */
export async function findManifestXpLogs(
  db: SeedDb,
  userId: unknown,
  manifests: readonly DemoSeedManifest[]
): Promise<Array<{ xpType: string; logDate: string }>> {
  const ids = manifestIds(manifests, 'xp_logs');
  if (ids.length === 0) return [];
  const docs = await db
    .collection('xp_logs')
    .find({ ...accountFilter(userId), _id: { $in: ids } }, { projection: { xpType: 1, logDate: 1 } })
    .toArray();
  return docs.map(doc => ({ xpType: String(doc.xpType), logDate: String(doc.logDate) }));
}

/**
 * Depois de apagar o que o seed criou: tira do stack os suplementos do
 * seed, desconta os blends do contador (sem ficar negativo) e, se o modo
 * apontava para uma dieta que não existe mais, volta ao padrão. Sempre pelo
 * _id da conta.
 */
export async function restoreUserAfterClean(
  db: SeedDb,
  userId: unknown,
  manifests: readonly DemoSeedManifest[],
  hasDietLeft: boolean
): Promise<void> {
  const users = db.collection('users');
  const _id = toObjectId(userId);
  const supplementIds = [...new Set(manifests.flatMap(manifest => manifest.supplementIds ?? []))];
  if (supplementIds.length > 0) {
    // CP-N4.2: sai também o histórico do stack dos suplementos do cenário.
    await users.updateOne(
      { _id },
      {
        $pull: {
          supplementStack: { supplementId: { $in: supplementIds } },
          supplementStackHistory: { supplementId: { $in: supplementIds } },
        },
      }
    );
  }
  const blends = manifests.reduce((sum, manifest) => sum + (manifest.blendCount ?? 0), 0);
  if (blends > 0) {
    const [user] = await users.find({ _id }, { projection: { blendCount: 1 } }).toArray();
    const current = typeof user?.blendCount === 'number' ? user.blendCount : 0;
    await users.updateOne({ _id, blendCount: current }, { $set: { blendCount: Math.max(0, current - blends) } });
  }
  if (!hasDietLeft) {
    await users.updateOne({ _id, targetMode: 'diet' }, { $set: { targetMode: DEFAULT_TARGET_MODE }, $unset: { targetNotice: 1 } });
  }
}

/** Maior streak e nível avisado depois da limpeza (valores já calculados por quem chama). */
export async function setDerivedAfterClean(
  db: SeedDb,
  userId: unknown,
  values: { longestStreak: number; level: number }
): Promise<void> {
  const _id = toObjectId(userId);
  const users = db.collection('users');
  await users.updateOne({ _id }, { $set: { longestStreak: values.longestStreak } });
  // Nível avisado acima do nível de agora: desce (o próximo nível real é celebrado).
  await users.updateOne({ _id, 'lastLevelUp.level': { $gt: values.level } }, { $set: { 'lastLevelUp.level': values.level } });
}

/** Grava o instante simulado em createdAt/updatedAt (ordem e hora do Diário). */
export async function stampDocument(
  db: SeedDb,
  collection: AccountDataCollection,
  userId: unknown,
  id: unknown,
  at: Date,
  fields: ReadonlyArray<'createdAt' | 'updatedAt'>
): Promise<void> {
  if (fields.length === 0) return;
  await db
    .collection(collection)
    .updateOne({ ...accountFilter(userId), _id: toObjectId(id) }, { $set: Object.fromEntries(fields.map(field => [field, at])) });
}
