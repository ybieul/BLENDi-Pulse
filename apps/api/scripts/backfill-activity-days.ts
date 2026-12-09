// apps/api/scripts/backfill-activity-days.ts
// CP-N1.4a — Dias de atividade e streak a partir dos registros existentes:
// marca streakEligible nos registros antigos, cria os ActivityDay que faltam
// (comida, água, suplemento e blend antigo) e recalcula o streak de cada
// conta com computeStreak (longestStreak nunca diminui). Regras em
// src/services/activityBackfill.service.ts. Rode DEPOIS do deploy da API.
//
// Uso (na pasta apps/api), dry-run primeiro:
//   npx tsx scripts/backfill-activity-days.ts            # dry-run
//   npx tsx scripts/backfill-activity-days.ts --apply
//
// Lê MONGODB_URI do .env (dotenv). Nenhuma variável de ambiente é impressa;
// o relatório só tem contagens (nenhum id, dia, fuso ou registro).
import 'dotenv/config';
import mongoose from 'mongoose';

import {
  backfillActivityDays,
  parseScriptArgs,
  type BackfillDb,
} from '../src/services/activityBackfill.service';
import { formatReport } from '../src/services/historyMaintenance.service';
import { describeScriptError } from './scriptErrors';

async function main(): Promise<void> {
  const args = parseScriptArgs(process.argv.slice(2));
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI não definida.');

  await mongoose.connect(uri, { autoIndex: false });
  try {
    const db = mongoose.connection.db;
    if (!db) throw new Error('Sem conexão com o banco.');
    const report = await backfillActivityDays(db as unknown as BackfillDb, { apply: args.apply });
    console.log(formatReport('backfill-activity-days', report));
    if (!args.apply) console.log('\n(dry-run: nada foi gravado; rode com --apply para gravar)');
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('ERRO:', describeScriptError(error));
  process.exit(1);
});
