// apps/api/scripts/backfill-macro-targets.ts
// CP-N1.3 — Grava carbo e/ou gordura nas contas que não têm, pela função
// única (resolveDailyTargets): gordura = 30% das kcal ÷ 9; carbo = o que sobra
// das kcal, nunca negativo. Nunca altera um valor já salvo; idempotente.
//
// Com --include-default-200 (decisão do Gabriel, 08/12): também troca o carbo
// 200 do antigo default do schema nas contas que NUNCA fizeram o onboarding
// do corpo (hasRealBodyProfile ≠ true). Nessas, a meta de hoje do diário é
// regravada (recordTargetChange), senão o /nutrition continuaria com 200.
//
// Uso (na pasta apps/api), dry-run primeiro:
//   npx tsx scripts/backfill-macro-targets.ts                        # dry-run
//   npx tsx scripts/backfill-macro-targets.ts --include-default-200  # dry-run
//   npx tsx scripts/backfill-macro-targets.ts --apply --include-default-200
//
// Lê MONGODB_URI do .env (dotenv), o mesmo banco da API. Nenhuma variável de
// ambiente é impressa; o relatório só tem contagens.
import 'dotenv/config';
import mongoose from 'mongoose';

import { recordTargetChange, type TargetUser } from '../src/services/dailyTarget.service';
import {
  backfillMacroTargets,
  formatReport,
  parseScriptArgs,
  type MaintenanceCollection,
} from '../src/services/historyMaintenance.service';
import { describeScriptError } from './scriptErrors';

async function main(): Promise<void> {
  const args = parseScriptArgs(process.argv.slice(2), ['--include-default-200']);
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI não definida.');

  // autoIndex desligado: o script não cria nem altera índice nenhum.
  await mongoose.connect(uri, { autoIndex: false });
  try {
    const db = mongoose.connection.db;
    if (!db) throw new Error('Sem conexão com o banco.');
    const report = await backfillMacroTargets(db.collection('users') as unknown as MaintenanceCollection, {
      apply: args.apply,
      includeDefault200: args.flags.has('--include-default-200'),
      onLegacyCarbReplaced: user => recordTargetChange(user as unknown as TargetUser, new Date()),
    });
    console.log(formatReport('backfill-macro-targets', report));
    if (!args.apply) console.log('\n(dry-run: nada foi gravado; rode com --apply para gravar)');
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('ERRO:', describeScriptError(error));
  process.exit(1);
});
