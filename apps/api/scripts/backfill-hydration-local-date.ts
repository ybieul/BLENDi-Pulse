// apps/api/scripts/backfill-hydration-local-date.ts
// CP-N1.3 — Dá localDate aos registros de água antigos: o dia de createdAt no
// fuso ATUAL da conta (conta sem fuso válido ou que não existe mais → UTC,
// contado no relatório). Em lotes; só grava em registro ainda sem localDate
// (idempotente). Rode depois do deploy da API: a leitura nova usa só localDate.
//
// Uso (na pasta apps/api), dry-run primeiro:
//   npx tsx scripts/backfill-hydration-local-date.ts            # dry-run
//   npx tsx scripts/backfill-hydration-local-date.ts --apply
//
// Lê MONGODB_URI do .env (dotenv). Nenhuma variável de ambiente é impressa;
// o relatório só tem contagens (nenhuma quantidade de água, id ou fuso).
import 'dotenv/config';
import mongoose from 'mongoose';

import {
  backfillHydrationLocalDate,
  formatReport,
  parseScriptArgs,
  type MaintenanceDb,
} from '../src/services/historyMaintenance.service';
import { describeScriptError } from './scriptErrors';

async function main(): Promise<void> {
  const args = parseScriptArgs(process.argv.slice(2));
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI não definida.');

  await mongoose.connect(uri, { autoIndex: false });
  try {
    const db = mongoose.connection.db;
    if (!db) throw new Error('Sem conexão com o banco.');
    const report = await backfillHydrationLocalDate(db as unknown as MaintenanceDb, { apply: args.apply });
    console.log(formatReport('backfill-hydration-local-date', report));
    if (!args.apply) console.log('\n(dry-run: nada foi gravado; rode com --apply para gravar)');
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('ERRO:', describeScriptError(error));
  process.exit(1);
});
