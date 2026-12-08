// apps/api/scripts/drop-history-ttl-indexes.ts
// CP-N1.3 — Apaga SÓ os índices TTL (os que têm expireAfterSeconds — nunca
// pelo nome) de hydration_logs, supplement_logs e weekly_reports. Os outros
// índices dessas coleções e as outras coleções (xp_logs, daily_missions,
// conversations, notification_logs) não são tocados. Idempotente: sem TTL,
// não faz nada.
//
// O Mongo não apaga um índice TTL quando o código deixa de declarar o
// índice: sem este script, água/suplementos (1 ano) e relatórios (90 dias)
// continuariam sendo apagados.
//
// Rode DEPOIS que a API nova estiver no ar sozinha: uma instância antiga que
// reinicie recria o índice TTL (autoIndex do Mongoose).
//
// Uso (na pasta apps/api), dry-run primeiro:
//   npx tsx scripts/drop-history-ttl-indexes.ts            # dry-run
//   npx tsx scripts/drop-history-ttl-indexes.ts --apply
//
// Lê MONGODB_URI do .env (dotenv). Nenhuma variável de ambiente é impressa.
import 'dotenv/config';
import mongoose from 'mongoose';

import {
  dropHistoryTtlIndexes,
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
    const report = await dropHistoryTtlIndexes(db as unknown as MaintenanceDb, { apply: args.apply });
    console.log(formatReport('drop-history-ttl-indexes', report));
    if (!args.apply) console.log('\n(dry-run: nada foi apagado; rode com --apply para apagar)');
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('ERRO:', describeScriptError(error));
  process.exit(1);
});
