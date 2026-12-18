// apps/api/src/services/onboardingBackfill.service.ts
// CP-N3.4 (decisão 10) — Marca como "onboarding concluído" as contas que já
// usaram o app de fato (blendCount > 0, corpo real/hasRealBodyProfile ou
// algum FoodLog) e ainda não têm a data:
// • contas ANTIGAS (campo onboardingCompletedAt AUSENTE = "unknown");
// • contas com null explícito ("pending") COM atividade — criadas por build
//   antigo que pulou o corpo antes do sinal `goal` no PATCH (ver updateMe):
//   ficariam presas no onboarding. Sem atividade, o null fica (é um
//   onboarding de verdade em andamento).
// Data gravada: updatedAt da conta (senão createdAt, senão agora).
//
// • Idempotente: o filtro `onboardingCompletedAt: null` do Mongo casa campo
//   ausente OU null, nunca uma data; a escrita é condicionada ao mesmo filtro
//   — nunca troca uma data já gravada (app ou migração preguiçosa do
//   GET /users/me).
// • Conta antiga sem atividade nenhuma fica "unknown" (o app decide pela
//   marca do aparelho; nunca vai para o onboarding por falta de resposta).
// • Relatório só com contagens (nenhum id, e-mail ou dado da conta).
// O script fica em scripts/backfill-onboarding-completed.ts (dry-run padrão).

type Doc = Record<string, unknown>;

export interface OnboardingBackfillCollections {
  users: {
    find(filter: Doc, options?: { projection?: Doc }): AsyncIterable<Doc>;
    bulkWrite(operations: Doc[], options?: { ordered?: boolean }): Promise<{ modifiedCount: number }>;
  };
  foodLogs: {
    findOne(filter: Doc, options?: { projection?: Doc }): Promise<Doc | null>;
  };
}

export interface OnboardingBackfillReport {
  scanned: number;
  /** Destas, quantas tinham null explícito (pending) em vez do campo ausente. */
  scannedPending: number;
  activeByBlend: number;
  activeByBody: number;
  activeByFoodLog: number;
  inactiveLeftUnknown: number;
  toMark: number;
  written: number;
  failed: number;
}

const BATCH_SIZE = 500;

export async function backfillOnboardingCompleted(
  collections: OnboardingBackfillCollections,
  options: { apply: boolean; now?: Date }
): Promise<OnboardingBackfillReport> {
  const now = options.now ?? new Date();
  const report: OnboardingBackfillReport = {
    scanned: 0,
    scannedPending: 0,
    activeByBlend: 0,
    activeByBody: 0,
    activeByFoodLog: 0,
    inactiveLeftUnknown: 0,
    toMark: 0,
    written: 0,
    failed: 0,
  };
  let batch: Doc[] = [];

  const flush = async () => {
    if (batch.length === 0) return;
    const operations = batch;
    batch = [];
    try {
      const result = await collections.users.bulkWrite(operations, { ordered: false });
      report.written += result.modifiedCount;
      report.failed += operations.length - result.modifiedCount;
    } catch {
      report.failed += operations.length;
    }
  };

  const cursor = collections.users.find(
    { onboardingCompletedAt: null },
    {
      projection: { _id: 1, blendCount: 1, hasRealBodyProfile: 1, updatedAt: 1, createdAt: 1, onboardingCompletedAt: 1 },
    }
  );
  for await (const user of cursor) {
    // Defesa: o filtro já exclui datas; um fake/driver que devolva uma data
    // não pode virar escrita.
    if (user.onboardingCompletedAt instanceof Date) continue;
    report.scanned += 1;
    if (user.onboardingCompletedAt === null) report.scannedPending += 1;
    let active = false;
    if (typeof user.blendCount === 'number' && user.blendCount > 0) {
      report.activeByBlend += 1;
      active = true;
    } else if (user.hasRealBodyProfile === true) {
      report.activeByBody += 1;
      active = true;
    } else if (await collections.foodLogs.findOne({ userId: user._id }, { projection: { _id: 1 } })) {
      report.activeByFoodLog += 1;
      active = true;
    }
    if (!active) {
      report.inactiveLeftUnknown += 1;
      continue;
    }
    report.toMark += 1;
    if (!options.apply) continue;
    const completedAt = (user.updatedAt as Date | undefined) ?? (user.createdAt as Date | undefined) ?? now;
    batch.push({
      updateOne: {
        filter: { _id: user._id, onboardingCompletedAt: null },
        update: { $set: { onboardingCompletedAt: completedAt } },
      },
    });
    if (batch.length >= BATCH_SIZE) await flush();
  }
  await flush();
  return report;
}
