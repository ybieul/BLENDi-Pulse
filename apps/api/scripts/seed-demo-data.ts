// apps/api/scripts/seed-demo-data.ts
// CP-N4.0 — Dados de demonstração: 90 dias realistas numa conta de TESTE,
// com cópia de segurança antes e uma limpeza que apaga só o que o seed
// criou. Regras em src/services/demoSeed/ (cenário em scenario.ts e
// scenarioTexts.ts; relatório em docs/fixes/cp-n4-0-dados-de-demonstracao.md).
//
// Uso (na pasta apps/api), dry-run primeiro:
//   npx tsx scripts/seed-demo-data.ts --email=<email>                 # dry-run
//   npx tsx scripts/seed-demo-data.ts --email=<email> --apply         # backup + apaga + cria
//   npx tsx scripts/seed-demo-data.ts --email=<email> --clean         # dry-run da limpeza
//   npx tsx scripts/seed-demo-data.ts --email=<email> --clean --apply # apaga só o que o seed criou
//
// Lê MONGODB_URI do .env (dotenv). Nunca imprime variável de ambiente, o
// endereço do banco, o e-mail, ids ou dado de saúde: só o NOME do banco,
// contagens e o caminho do backup. O backup (apps/api/.demo-backups/, fora
// do git) tem dados de saúde: nunca commitar nem abrir em lugar público.
import './demoSeedSafety';

import { createHash } from 'node:crypto';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import mongoose from 'mongoose';

import { storeWeeklyReport } from '../src/jobs/notifications.jobs';
import { ActivityDayModel } from '../src/models/ActivityDay';
import { DietPlanModel } from '../src/models/DietPlan';
import { UserModel } from '../src/models/User';
import { recordTargetChange } from '../src/services/dailyTarget.service';
import { onDayChanged } from '../src/services/dayEffects.service';
import {
  ACCOUNT_DATA_COLLECTIONS,
  ACCOUNT_DATA_KEPT,
  ACCOUNT_DATA_USER_FIELDS,
  DemoSeedRefusal,
  type SeedDb,
} from '../src/services/demoSeed/accountData';
import { parseDemoSeedArgs } from '../src/services/demoSeed/demoSeedArgs';
import { runDemoClean, runDemoSeed, type DemoSeedServices } from '../src/services/demoSeed/demoSeed.service';
import { preflightDemoSeed } from '../src/services/demoSeed/preflight';
import { formatReport } from '../src/services/historyMaintenance.service';
import { revokeXP } from '../src/services/xp.service';

const BACKUP_DIR = join(__dirname, '..', '.demo-backups');
const PRIVATE_DIR_MODE = 0o700;
const PRIVATE_FILE_MODE = 0o600;

async function writeBackup(fileName: string, content: string): Promise<string> {
  await mkdir(BACKUP_DIR, { recursive: true, mode: PRIVATE_DIR_MODE });
  const path = join(BACKUP_DIR, fileName);
  // 'wx': nunca sobrescreve um backup que já existe.
  await writeFile(path, content, { encoding: 'utf8', mode: PRIVATE_FILE_MODE, flag: 'wx' });
  await chmod(path, PRIVATE_FILE_MODE);
  return path;
}

const services: DemoSeedServices = {
  onDayChanged: change => onDayChanged(change),
  revokeXP: (userId, xpType, logDate) => revokeXP(userId, xpType as Parameters<typeof revokeXP>[1], logDate),
  recordTargetChange: (user, now) => recordTargetChange(user as Parameters<typeof recordTargetChange>[0], now),
  hasDietPlan: async userId => Boolean(await DietPlanModel.exists({ userId })),
  activeDays: async userId =>
    (await ActivityDayModel.find({ userId }).select({ localDate: 1 }).lean<Array<{ localDate: string }>>()).map(row => row.localDate),
  totalXP: async userId => (await UserModel.findById(userId).select({ totalXP: 1 }).lean<{ totalXP?: number }>())?.totalXP ?? 0,
  storeWeeklyReport,
  preflight: (userId, scenario, seed) => preflightDemoSeed(userId, scenario, { seed }),
};

function printScope(): void {
  console.log('Coleções da conta (backup, apagar e criar):');
  for (const { name, why } of ACCOUNT_DATA_COLLECTIONS) console.log(`  - ${name}: ${why}`);
  console.log('Campos do usuário:');
  for (const { field, why } of ACCOUNT_DATA_USER_FIELDS) console.log(`  - ${field}: ${why}`);
  console.log('Nunca tocados:');
  for (const item of ACCOUNT_DATA_KEPT) console.log(`  - ${item}`);
}

async function main(): Promise<void> {
  const args = parseDemoSeedArgs(process.argv.slice(2));
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI não definida.');

  await mongoose.connect(uri, { autoIndex: false });
  try {
    const db = mongoose.connection.db;
    if (!db) throw new Error('Sem conexão com o banco.');
    console.log(`banco: ${db.databaseName}`);
    const seedDb = db as unknown as SeedDb;
    const options = { email: args.email, apply: args.apply, now: new Date() };

    if (args.clean) {
      const report = await runDemoClean(seedDb, services, options);
      console.log(formatReport('seed-demo-data --clean', report));
      if (report.manifests === 0) console.log('\n(nenhum manifesto do seed nesta conta: nada a limpar)');
    } else {
      if (!args.apply) printScope();
      const report = await runDemoSeed(
        seedDb,
        services,
        {
          writeBackup,
          hash: text => createHash('sha256').update(text).digest('hex'),
          onDayDone: (index, total) => {
            if (index % 10 === 0 || index === total) console.log(`  dia ${index}/${total}`);
          },
        },
        options
      );
      console.log(formatReport('seed-demo-data', report));
      if (report.stoppedBy) {
        console.log('\nO cenário PAROU no meio (o manifesto guarda o que entrou). Rode --clean --apply e confira o erro acima.');
        process.exitCode = 1;
      }
    }
    if (!args.apply) console.log('\n(dry-run: nada foi gravado; rode com --apply para gravar)');
  } finally {
    await mongoose.disconnect();
  }
}

/**
 * Erro sem dado: a recusa do seed (texto nosso, sem e-mail) sai inteira; o
 * resto só com nome e código — a mensagem de um E11000 ou de validação do
 * Mongoose pode trazer o valor (id da conta, nome de alimento).
 */
function describeSeedError(error: unknown): string {
  if (error instanceof DemoSeedRefusal) return error.message;
  if (!(error instanceof Error)) return 'desconhecido';
  const { code, statusCode } = error as { code?: unknown; statusCode?: unknown };
  const details = [typeof code === 'string' || typeof code === 'number' ? String(code) : null, typeof statusCode === 'number' ? String(statusCode) : null]
    .filter(Boolean)
    .join(', ');
  return details ? `${error.name} (${details})` : error.name;
}

main().catch((error: unknown) => {
  console.error('ERRO:', describeSeedError(error));
  process.exit(1);
});
