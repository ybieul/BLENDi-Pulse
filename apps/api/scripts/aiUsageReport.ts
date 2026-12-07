// apps/api/scripts/aiUsageReport.ts
// CP-N0.4 — Relatório de custo da IA (SOMENTE LEITURA): custo e chamadas por
// dia UTC, por feature, por modelo e os 10 usuários mais caros (por userHash).
//
// Uso (na pasta apps/api):
//   npx tsx scripts/aiUsageReport.ts                      # últimos 7 dias
//   npx tsx scripts/aiUsageReport.ts --from 2026-12-01 --to 2026-12-07
//   npx tsx scripts/aiUsageReport.ts --from 2026-12-01 --json
//
// Lê MONGODB_URI do .env (dotenv) e, se existir, LOG_USER_HASH_SALT — o
// userHash sai igual ao do log do Railway, para cruzar. Sem o sal, usa um sal
// aleatório desta execução (o hash não cruza com nada). Nenhum valor de
// variável de ambiente é impresso: a saída só diz se o sal existe.
//
// Nunca imprime e-mail, nome nem id do usuário; o AiUsage não tem conteúdo.
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';

import { AiUsageModel } from '../src/models/AiUsage';
import {
  buildAiUsageReport,
  formatAiUsageReport,
  parseAiUsageReportArgs,
} from '../src/services/aiUsageReport.service';

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const range = parseAiUsageReportArgs(argv, new Date());

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI não definida.');

  const configuredSalt = process.env.LOG_USER_HASH_SALT?.trim();
  const salt = configuredSalt || randomBytes(16).toString('hex');

  // autoIndex desligado: o script não cria nem altera índice nenhum.
  await mongoose.connect(uri, { autoIndex: false });
  try {
    const report = await buildAiUsageReport(AiUsageModel, range, salt);
    if (argv.includes('--json')) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatAiUsageReport(report));
      console.log(
        configuredSalt
          ? '\n(userHash com o sal do log: cruza com @userHash no Railway)'
          : '\n(LOG_USER_HASH_SALT ausente: userHash válido só nesta execução)'
      );
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  // Só o nome e a mensagem (a URI de conexão nunca entra aqui).
  console.error('ERRO:', error instanceof Error ? `${error.name}: ${error.message.replace(/\/\/[^@\s]+@/g, '//[credenciais]@')}` : 'desconhecido');
  process.exit(1);
});
