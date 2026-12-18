// apps/api/scripts/backfill-onboarding-completed.ts
// CP-N3.4 (decisão 10) — Conclusão do onboarding no servidor para as contas
// sem a data (campo ausente = antigas, ou null = pending de build antigo que
// pulou o corpo) que já usaram o app: blend, corpo real ou algum registro no
// diário. Regras e idempotência em
// src/services/onboardingBackfill.service.ts. Quem roda é o Gabriel.
//
// Uso (na pasta apps/api), dry-run primeiro:
//   npx tsx scripts/backfill-onboarding-completed.ts           # dry-run (padrão)
//   npx tsx scripts/backfill-onboarding-completed.ts --apply   # grava
//
// Lê MONGODB_URI do .env (dotenv), o mesmo banco da API. Nenhuma variável de
// ambiente é impressa; o relatório só tem contagens.
import 'dotenv/config';
import mongoose from 'mongoose';

import { formatReport, parseScriptArgs } from '../src/services/historyMaintenance.service';
import {
  backfillOnboardingCompleted,
  type OnboardingBackfillCollections,
} from '../src/services/onboardingBackfill.service';
import { describeScriptError } from './scriptErrors';

async function main(): Promise<void> {
  const args = parseScriptArgs(process.argv.slice(2));
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI não definida.');

  // autoIndex desligado: o script não cria nem altera índice nenhum.
  await mongoose.connect(uri, { autoIndex: false });
  try {
    const db = mongoose.connection.db;
    if (!db) throw new Error('Sem conexão com o banco.');
    const report = await backfillOnboardingCompleted(
      {
        users: db.collection('users'),
        foodLogs: db.collection('food_logs'),
      } as unknown as OnboardingBackfillCollections,
      { apply: args.apply }
    );
    console.log(formatReport('backfill-onboarding-completed', report));
    if (!args.apply) console.log('\n(dry-run: nada foi gravado; rode com --apply para gravar)');
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('ERRO:', describeScriptError(error));
  process.exit(1);
});
