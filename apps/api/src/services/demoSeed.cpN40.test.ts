// CP-N4.0 — Dados de demonstração: parser do script, cenário puro (semente +
// hoje + fuso → ações) e a orquestração do seed/limpeza sobre um banco falso
// em memória (recusas, backup antes de apagar, nada apagado se o backup
// falha, só a conta alvo, limpeza só do manifesto, idempotência).
// O cenário de verdade pelos serviços reais está em demoSeedApply.cpN40.test.ts.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { before, beforeEach, describe, it, mock } from 'node:test';

import {
  addDays,
  diffDays,
  localDateWeekday,
  toLocalDate,
} from '@blendi/shared';
import mongoose from 'mongoose';

import { matches } from './nutritionTestFakes';
import {
  ACCOUNT_DATA_COLLECTIONS,
  DEMO_SEED_MANIFEST_COLLECTION,
  DemoSeedRefusal,
  parseBackup,
  type SeedCollection,
  type SeedDb,
} from './demoSeed/accountData';
import { parseDemoSeedArgs } from './demoSeed/demoSeedArgs';
import { countEvents, generateScenario, type DemoScenario } from './demoSeed/generateScenario';
import {
  DEMO_DAY_CATEGORIES,
  DEMO_PERIOD_DAYS,
  DEMO_SUPPLEMENTS,
  DEMO_TRAINING_WEEKDAYS,
  DEMO_WATER,
  DEMO_WEEKEND_WEEKDAYS,
  DEMO_DIET_VERSIONS,
} from './demoSeed/scenario';
import { parseScriptArgs } from './historyMaintenance.service';

type Doc = Record<string, unknown>;

// ─── Parser ──────────────────────────────────────────────────────────────────

describe('CP-N4.0 — parser do seed-demo-data', () => {
  it('--email=<valor> sozinho é dry-run; --apply grava; --clean limpa', () => {
    assert.deepEqual(parseDemoSeedArgs(['--email=a@b.co']), { email: 'a@b.co', apply: false, clean: false });
    assert.deepEqual(parseDemoSeedArgs(['--email=a@b.co', '--apply']), { email: 'a@b.co', apply: true, clean: false });
    assert.deepEqual(parseDemoSeedArgs(['--clean', '--email=a@b.co']), { email: 'a@b.co', apply: false, clean: true });
    assert.deepEqual(parseDemoSeedArgs(['--email=a@b.co', '--clean', '--apply']), { email: 'a@b.co', apply: true, clean: true });
    assert.deepEqual(parseDemoSeedArgs(['--email=a@b.co', '--dry-run']), { email: 'a@b.co', apply: false, clean: false });
  });

  it('recusa sem e-mail, e-mail vazio, repetido, desconhecido e --dry-run com --apply', () => {
    assert.throws(() => parseDemoSeedArgs([]), DemoSeedRefusal);
    assert.throws(() => parseDemoSeedArgs(['--apply']), DemoSeedRefusal);
    assert.throws(() => parseDemoSeedArgs(['--email=']), DemoSeedRefusal);
    assert.throws(() => parseDemoSeedArgs(['--email']), DemoSeedRefusal);
    assert.throws(() => parseDemoSeedArgs(['--email=a@b.co', '--email=c@d.co']), DemoSeedRefusal);
    assert.throws(() => parseDemoSeedArgs(['--email=a@b.co', '--force']), DemoSeedRefusal);
    assert.throws(() => parseDemoSeedArgs(['--email=a@b.co', '--dry-run', '--apply']), DemoSeedRefusal);
  });

  it('a mensagem de erro nunca repete o valor (o e-mail não vai para o terminal)', () => {
    for (const argv of [['--email=segredo@x.co', '--email=segredo@x.co'], ['--email=segredo@x.co', '--nome=segredo@x.co']]) {
      assert.throws(
        () => parseDemoSeedArgs(argv),
        (error: Error) => !error.message.includes('segredo')
      );
    }
  });

  it('parseScriptArgs dos scripts antigos continua igual (sem valores)', () => {
    const plain = parseScriptArgs(['--apply']);
    assert.equal(plain.apply, true);
    assert.deepEqual([...plain.flags], ['--apply']);
    assert.equal(plain.values.size, 0);
    assert.equal(parseScriptArgs([]).apply, false);
    assert.equal(parseScriptArgs(['--dry-run']).apply, false);
    assert.ok(parseScriptArgs(['--only-x'], ['--only-x']).flags.has('--only-x'));
    // `--nome=valor` só para nomes declarados com valor.
    assert.throws(() => parseScriptArgs(['--apply=1']));
    assert.throws(() => parseScriptArgs(['--only-x=1'], ['--only-x']));
    assert.equal(parseScriptArgs(['--email=a'], [], ['--email']).values.get('--email'), 'a');
  });
});

// ─── Cenário puro ────────────────────────────────────────────────────────────

const TZ = 'America/Sao_Paulo';
// Hoje às 21:00 em São Paulo (UTC−3): o dia quase inteiro já passou.
const NOW = new Date('2026-12-22T00:00:00.000Z');
const TODAY = toLocalDate(NOW, TZ);

function scenarioFor(now = NOW, timeZone = TZ, seed?: string): DemoScenario {
  return generateScenario({ today: toLocalDate(now, timeZone), timeZone, now, seed });
}

function eventsOf(scenario: DemoScenario) {
  return scenario.days.flatMap(day => day.events.map(event => ({ day, event })));
}

describe('CP-N4.0 — cenário (função pura)', () => {
  const scenario = scenarioFor();

  it('é determinístico: mesma semente, hoje e fuso → mesmas ações; outra semente → outras', () => {
    assert.deepEqual(scenarioFor(), scenario);
    assert.notDeepEqual(scenarioFor(NOW, TZ, 'outra-semente'), scenario);
  });

  it(`cobre ${DEMO_PERIOD_DAYS} dias até hoje, sem dia fora do período nem futuro`, () => {
    assert.equal(scenario.to, TODAY);
    assert.equal(diffDays(scenario.from, scenario.to), DEMO_PERIOD_DAYS - 1);
    assert.equal(scenario.days.length, DEMO_PERIOD_DAYS);
    scenario.days.forEach((day, index) => {
      assert.equal(day.localDate, addDays(scenario.from, index));
      assert.equal(day.daysAgo, DEMO_PERIOD_DAYS - 1 - index);
    });
    for (const { day, event } of eventsOf(scenario)) {
      assert.equal(event.localDate, day.localDate);
      assert.ok(event.localDate >= scenario.from && event.localDate <= scenario.to);
      assert.ok(event.at.getTime() <= NOW.getTime(), 'nenhuma ação no futuro');
      // O instante cai no dia local certo (no fuso da conta).
      assert.equal(toLocalDate(event.at, TZ), event.localDate);
    }
  });

  it('hoje de manhã: as ações depois de agora ficam de fora', () => {
    const morning = new Date('2026-12-21T11:00:00.000Z'); // 08:00 em SP
    const early = scenarioFor(morning);
    const today = early.days.at(-1);
    assert.ok(today);
    for (const event of today.events) assert.ok(event.at.getTime() <= morning.getTime());
    assert.ok(today.events.length < (scenario.days.at(-2)?.events.length ?? 0) + 1);
  });

  it('o fuso conta (horário de verão em Nova York): cada ação no seu dia local', () => {
    const now = new Date('2026-11-15T23:00:00.000Z');
    const ny = scenarioFor(now, 'America/New_York');
    for (const { event } of eventsOf(ny)) assert.equal(toLocalDate(event.at, 'America/New_York'), event.localDate);
  });

  it('dias por categoria: 2 vazios seguidos, fracos só com água, abaixo do piso e acima da meta', () => {
    const by = (category: string) => scenario.days.filter(day => day.category === category);
    const empty = by('empty');
    assert.deepEqual(empty.map(day => day.daysAgo).sort((a, b) => b - a), [...DEMO_DAY_CATEGORIES.emptyDaysAgo]);
    for (const day of empty) assert.equal(day.events.filter(event => event.type !== 'weeklyReport').length, 0);
    assert.equal(by('weak').length, DEMO_DAY_CATEGORIES.weakDays);
    for (const day of by('weak')) {
      assert.ok(day.events.some(event => event.type === 'water'));
      assert.ok(day.events.every(event => ['water', 'weeklyReport', 'stack', 'dietVersion'].includes(event.type)));
    }
    assert.ok(by('belowFloor').length >= 2);
    assert.ok(by('overTarget').length >= 2);
    assert.equal(scenario.days.at(-1)?.category, 'normal', 'hoje é um dia normal');
  });

  it('dia abaixo do piso: só porções parciais, sem blend nem registro rápido (a soma real é conferida no teste de integração)', () => {
    for (const day of scenario.days.filter(item => item.category === 'belowFloor')) {
      const marks = day.events.filter(event => event.type === 'mark' && event.status === 'eaten');
      assert.ok(marks.length > 0);
      assert.ok(day.events.every(event => event.type !== 'blend' && event.type !== 'quickLog'));
      assert.ok(marks.every(event => event.type === 'mark' && (event.portionFraction ?? 1) < 1), 'só porções parciais');
    }
  });

  it('blends em ~1/3 dos dias com registro; todos os dias acima da meta têm blend', () => {
    const eligible = scenario.days.filter(day => day.category !== 'empty' && day.category !== 'weak' && day.category !== 'belowFloor');
    const withBlend = scenario.days.filter(day => day.events.some(event => event.type === 'blend'));
    const share = withBlend.length / eligible.length;
    assert.ok(Math.abs(share - DEMO_DAY_CATEGORIES.blendDayShare) < 0.08, `fração de dias com blend ${share}`);
    for (const day of scenario.days.filter(item => item.category === 'overTarget')) {
      assert.ok(day.events.some(event => event.type === 'blend'));
    }
  });

  it('água 1,4–3 L nos dias com registro', () => {
    for (const day of scenario.days.filter(item => item.category !== 'empty' && item.daysAgo > 0)) {
      const total = day.events.reduce((sum, event) => sum + (event.type === 'water' ? event.amountMl : 0), 0);
      assert.ok(total >= DEMO_WATER.minDailyMl && total <= DEMO_WATER.maxDailyMl, `${day.localDate}: ${total} ml`);
    }
  });

  it('treino seg/qua/sex; dieta v2 há 30 dias; Vitamina D só nos últimos 12 dias', () => {
    for (const day of scenario.days) {
      assert.equal(day.training, DEMO_TRAINING_WEEKDAYS.includes(localDateWeekday(day.localDate)));
      const expected = DEMO_DIET_VERSIONS.reduce((index, version, i) => (day.daysAgo <= version.startsDaysAgo ? i : index), 0);
      assert.equal(day.dietVersion, expected);
    }
    const vitaminD = DEMO_SUPPLEMENTS.find(item => item.addedDaysAgo !== null);
    assert.ok(vitaminD?.addedDaysAgo != null);
    for (const { day, event } of eventsOf(scenario)) {
      if (event.type === 'supplement' && event.supplement === vitaminD.key) assert.ok(day.daysAgo <= vitaminD.addedDaysAgo);
    }
    const counts = countEvents(scenario);
    assert.equal(counts.setup, 1);
    assert.equal(counts.dietVersion, DEMO_DIET_VERSIONS.length - 1);
    assert.equal(counts.stack, 1);
  });

  it('marcações variadas: comi, ¼ ½ ¾, comi diferente, pulei e opção B em ≥ 2 refeições', () => {
    const marks = eventsOf(scenario).flatMap(({ event }) => (event.type === 'mark' ? [event] : []));
    const share = (predicate: (mark: (typeof marks)[number]) => boolean) => marks.filter(predicate).length / marks.length;
    assert.ok(share(mark => mark.status === 'eaten' && (mark.portionFraction ?? 1) === 1) > 0.55);
    for (const fraction of [0.25, 0.5, 0.75]) assert.ok(marks.some(mark => mark.portionFraction === fraction), `porção ${fraction}`);
    assert.ok(share(mark => mark.status === 'deviated') > 0.03);
    assert.ok(share(mark => mark.status === 'skipped') > 0.03);
    const optionBMeals = new Set(marks.filter(mark => mark.option === 'b').map(mark => mark.meal));
    assert.ok(optionBMeals.size >= 2, 'opção B em pelo menos 2 refeições');
    for (const mark of marks) if (mark.status === 'deviated') assert.ok((mark.items?.length ?? 0) > 0);
  });

  it('fim de semana marca mais tarde (média do café da manhã)', () => {
    const breakfastMinutes = (weekend: boolean) => {
      const list = eventsOf(scenario).flatMap(({ day, event }) =>
        event.type === 'mark' && event.meal === 'breakfast' && DEMO_WEEKEND_WEEKDAYS.includes(localDateWeekday(day.localDate)) === weekend
          ? [(event.at.getTime() - new Date(`${day.localDate}T00:00:00-03:00`).getTime()) / 60000]
          : []
      );
      return list.reduce((sum, value) => sum + value, 0) / list.length;
    };
    assert.ok(breakfastMinutes(true) > breakfastMinutes(false) + 30);
  });

  it('registros rápidos, refeição salva, alimento meu e um relatório por segunda do período', () => {
    const counts = countEvents(scenario);
    assert.ok(counts.quickLog > 0 && counts.savedMealLog > 0 && counts.userFoodLog > 0);
    const mondays = scenario.days.filter(day => localDateWeekday(day.localDate) === 1 && addDays(day.localDate, -1) >= scenario.from);
    assert.equal(counts.weeklyReport, mondays.length);
    assert.ok(counts.weeklyReport >= 12 && counts.weeklyReport <= 13);
    for (const { event } of eventsOf(scenario)) {
      if (event.type !== 'weeklyReport') continue;
      assert.equal(diffDays(event.weekStartDate, event.weekEndDate), 6);
      assert.ok(event.weekEndDate < event.localDate);
    }
  });

  it('clientRequestId único por ação (a repetição do script não duplica)', () => {
    const ids = eventsOf(scenario).map(({ event }) => event.clientRequestId);
    assert.equal(new Set(ids).size, ids.length);
  });
});

// ─── Banco falso (driver) ────────────────────────────────────────────────────

interface FakeSeedDb extends SeedDb {
  data: Map<string, Doc[]>;
  /** Ordem das operações que gravam (para "backup antes de apagar"). */
  writes: string[];
  docs(name: string): Doc[];
}

function setPath(doc: Doc, path: string, value: unknown): void {
  const parts = path.split('.');
  let target = doc;
  for (const part of parts.slice(0, -1)) {
    if (!target[part] || typeof target[part] !== 'object') target[part] = {};
    target = target[part] as Doc;
  }
  target[parts.at(-1) as string] = value;
}

function applyUpdate(doc: Doc, update: Doc): void {
  for (const [op, fields] of Object.entries(update)) {
    for (const [path, value] of Object.entries(fields as Doc)) {
      if (op === '$set') setPath(doc, path, value);
      else if (op === '$unset') delete doc[path];
      else if (op === '$pull') {
        const list = (doc[path] as Doc[] | undefined) ?? [];
        doc[path] = list.filter(item => !matches(item, value as Doc));
      } else throw new Error(`fake: update ${op}`);
    }
  }
}

function createFakeSeedDb(): FakeSeedDb {
  const data = new Map<string, Doc[]>();
  const writes: string[] = [];
  const docs = (name: string) => {
    if (!data.has(name)) data.set(name, []);
    return data.get(name) as Doc[];
  };
  const collection = (name: string): SeedCollection => ({
    find: (filter, options) => ({
      toArray: async () =>
        docs(name)
          .filter(doc => matches(doc, filter))
          .map(doc => {
            const projection = options?.projection;
            if (!projection) return { ...doc };
            return Object.fromEntries(Object.entries(doc).filter(([key]) => key === '_id' || key in projection));
          }),
    }),
    countDocuments: async filter => docs(name).filter(doc => matches(doc, filter)).length,
    deleteMany: async filter => {
      writes.push(`delete:${name}`);
      const before = docs(name).length;
      data.set(name, docs(name).filter(doc => !matches(doc, filter)));
      return { deletedCount: before - docs(name).length };
    },
    insertOne: async doc => {
      writes.push(`insert:${name}`);
      docs(name).push({ _id: new mongoose.Types.ObjectId(), ...doc });
      return {};
    },
    updateOne: async (filter, update) => {
      writes.push(`update:${name}`);
      const doc = docs(name).find(item => matches(item, filter));
      if (doc) applyUpdate(doc, update);
      return { matchedCount: doc ? 1 : 0, modifiedCount: doc ? 1 : 0 };
    },
  });
  return { databaseName: 'test', collection, data, writes, docs };
}

// ─── Orquestração (applyScenario trocado por um que cria docs no banco falso) ─

const target = new mongoose.Types.ObjectId();
const other = new mongoose.Types.ObjectId();
const EMAIL = 'demo@blendi.test';

let db: FakeSeedDb;
let failApply: Error | null = null;
let applyCalls = 0;

/** O que o "cenário" cria: 2 FoodLog, 1 XPLog e 1 blend; um suplemento no stack. */
async function fakeApplyScenario(userId: unknown, _scenario: DemoScenario, _deps: unknown, progress: { result: Doc }) {
  applyCalls += 1;
  const id = new mongoose.Types.ObjectId(String(userId));
  db.docs('food_logs').push({ _id: new mongoose.Types.ObjectId(), userId: id, localDate: TODAY });
  db.docs('food_logs').push({ _id: new mongoose.Types.ObjectId(), userId: id, localDate: TODAY });
  db.docs('xp_logs').push({ _id: new mongoose.Types.ObjectId(), userId: id, xpType: 'blend', logDate: TODAY });
  const user = db.docs('users').find(item => String(item._id) === String(id));
  if (user) {
    user.blendCount = Number(user.blendCount ?? 0) + 1;
    user.supplementStack = [{ supplementId: 'seed-sup' }];
  }
  progress.result.blendsCreated = 1;
  progress.result.supplementIds = ['seed-sup'];
  if (failApply) throw failApply;
  return progress.result;
}

let runDemoSeed: typeof import('./demoSeed/demoSeed.service').runDemoSeed;
let runDemoClean: typeof import('./demoSeed/demoSeed.service').runDemoClean;
let backupFileName: typeof import('./demoSeed/demoSeed.service').backupFileName;

const calls = { onDayChanged: [] as Doc[], revokeXP: [] as string[], recordTargetChange: 0, preflight: 0 };
let failPreflight: Error | null = null;

const services = {
  onDayChanged: async (change: Doc) => {
    calls.onDayChanged.push(change);
  },
  revokeXP: async (userId: string, xpType: string, logDate: string) => {
    calls.revokeXP.push(`${xpType}:${logDate}`);
    const list = db.docs('xp_logs');
    const index = list.findIndex(doc => String(doc.userId) === userId && doc.xpType === xpType && doc.logDate === logDate);
    if (index >= 0) list.splice(index, 1);
  },
  recordTargetChange: async () => {
    calls.recordTargetChange += 1;
  },
  hasDietPlan: async () => false,
  activeDays: async () => [],
  totalXP: async () => 0,
  storeWeeklyReport: async () => undefined,
  preflight: async () => {
    calls.preflight += 1;
    if (failPreflight) throw failPreflight;
  },
};

let backups: Array<{ fileName: string; content: string }> = [];
let failBackup = false;
const io = {
  writeBackup: async (fileName: string, content: string) => {
    db.writes.push('backup');
    if (failBackup) throw new Error('disco cheio');
    backups.push({ fileName, content });
    return `/tmp/${fileName}`;
  },
  hash: (text: string) => createHash('sha256').update(text).digest('hex'),
};

function seedAccounts(): void {
  db.docs('users').push(
    { _id: target, email: EMAIL, timezone: TZ, isPro: true, blendCount: 3, totalXP: 500, supplementStack: [{ supplementId: 'velho' }], targetMode: 'diet', onboardingComplete: true },
    { _id: other, email: 'outra@blendi.test', timezone: TZ, isPro: false, blendCount: 7, totalXP: 90, supplementStack: [] }
  );
  for (const userId of [target, other]) {
    db.docs('food_logs').push({ _id: new mongoose.Types.ObjectId(), userId, localDate: '2026-11-01', createdAt: new Date('2026-11-01T12:00:00Z') });
    db.docs('xp_logs').push({ _id: new mongoose.Types.ObjectId(), userId, xpType: 'proteinGoal', logDate: '2026-11-01' });
  }
  // Coleções que o seed não toca.
  db.docs('favorites').push({ _id: new mongoose.Types.ObjectId(), userId: target });
  db.docs('chat_conversations').push({ _id: new mongoose.Types.ObjectId(), userId: target });
}

const options = (apply: boolean, ...email: [string | undefined] | []) => ({ email: email.length === 0 ? EMAIL : email[0], apply, now: NOW });

describe('CP-N4.0 — seed e limpeza (banco falso)', () => {
  before(async () => {
    mock.module('./demoSeed/applyScenario', {
      namedExports: { applyScenario: fakeApplyScenario, buildDietPlanInput: () => ({}) },
    });
    ({ runDemoSeed, runDemoClean, backupFileName } = await import('./demoSeed/demoSeed.service.js'));
  });

  beforeEach(() => {
    db = createFakeSeedDb();
    seedAccounts();
    failApply = null;
    failBackup = false;
    applyCalls = 0;
    backups = [];
    calls.onDayChanged = [];
    calls.revokeXP = [];
    calls.recordTargetChange = 0;
    calls.preflight = 0;
    failPreflight = null;
  });

  it('conferência prévia recusou → nada apagado, nenhum backup, nada criado (dry-run e apply)', async () => {
    for (const code of ['consent/health-data-declined', 'demoSeed/health-data-consent-required', 'targets/diet-unavailable', 'targets/minor-deficit-blocked', 'targets/floor-confirmation-required']) {
      failPreflight = new DemoSeedRefusal(`Conferência prévia recusou: ${code}. Nada foi apagado nem gravado.`);
      for (const apply of [false, true]) {
        await assert.rejects(runDemoSeed(db, services, io, options(apply)), DemoSeedRefusal);
      }
    }
    assert.equal(calls.preflight, 10);
    assert.deepEqual(db.writes, []);
    assert.equal(backups.length, 0);
    assert.equal(applyCalls, 0);
    assert.equal(db.docs('food_logs').length, 2);
    assert.equal(db.docs(DEMO_SEED_MANIFEST_COLLECTION).length, 0);
  });

  it('a conferência prévia roda antes do backup (e no dry-run)', async () => {
    await runDemoSeed(db, services, io, options(false));
    assert.equal(calls.preflight, 1);
    const order: string[] = [];
    const tracked = { ...services, preflight: async () => { order.push('preflight'); } };
    const trackedIo = { ...io, writeBackup: async (name: string, content: string) => { order.push('backup'); return io.writeBackup(name, content); } };
    await runDemoSeed(db, tracked, trackedIo, options(true));
    assert.deepEqual(order, ['preflight', 'backup']);
  });

  it('recusa sem e-mail, e-mail inválido, nenhuma conta e mais de uma — sem gravar nada', async () => {
    for (const email of [undefined, '', 'não-é-email', 'ninguem@blendi.test']) {
      await assert.rejects(runDemoSeed(db, services, io, options(true, email)), DemoSeedRefusal);
    }
    db.docs('users').push({ _id: new mongoose.Types.ObjectId(), email: 'dupla@blendi.test', timezone: TZ });
    db.docs('users').push({ _id: new mongoose.Types.ObjectId(), email: 'dupla@blendi.test', timezone: TZ });
    await assert.rejects(runDemoSeed(db, services, io, options(true, 'dupla@blendi.test')), DemoSeedRefusal);
    await assert.rejects(runDemoClean(db, services, options(true, 'dupla@blendi.test')), DemoSeedRefusal);
    assert.deepEqual(db.writes, []);
    assert.equal(applyCalls, 0);
  });

  it('e-mail normalizado como o login (maiúsculas e espaços)', async () => {
    const report = await runDemoSeed(db, services, io, options(false, `  ${EMAIL.toUpperCase()} `));
    assert.equal(report.existing.food_logs, 1);
  });

  it('recusa a conta sem fuso válido', async () => {
    const user = db.docs('users')[0] as Doc;
    user.timezone = 'Lugar/Nenhum';
    await assert.rejects(runDemoSeed(db, services, io, options(true)), DemoSeedRefusal);
    assert.deepEqual(db.writes, []);
  });

  it('dry-run: só contagens e o nome do banco; nada gravado', async () => {
    const report = await runDemoSeed(db, services, io, options(false));
    assert.equal(report.mode, 'dry-run');
    assert.equal(report.database, 'test');
    assert.equal(report.plan, 'pro');
    assert.equal(report.existing.food_logs, 1);
    assert.equal(report.existing.xp_logs, 1);
    assert.equal(report.scenario.to, TODAY);
    assert.ok(report.scenario.actions.mark > 0);
    assert.deepEqual(db.writes, []);
    assert.equal(applyCalls, 0);
    const text = JSON.stringify(report);
    assert.ok(!text.includes(EMAIL) && !text.includes(String(target)), 'sem e-mail nem id no relatório');
  });

  it('apply: backup ANTES de apagar; apaga e cria só na conta alvo; manifesto completo', async () => {
    const report = await runDemoSeed(db, services, io, options(true));
    assert.equal(db.writes[0], 'backup');
    assert.ok(db.writes.indexOf('backup') < db.writes.findIndex(write => write.startsWith('delete:')));
    assert.equal(report.complete, true);

    // Backup restaurável (EJSON): ObjectId e Date voltam com a classe.
    assert.equal(backups.length, 1);
    const backup = parseBackup(backups[0]?.content ?? '');
    assert.equal(backup.collections.food_logs.length, 1);
    assert.ok(backup.collections.food_logs[0]?.userId instanceof mongoose.Types.ObjectId);
    assert.ok(backup.collections.food_logs[0]?.createdAt instanceof Date);
    // EJSON canônico: números voltam com o tipo BSON (Int32/Double), como estavam.
    assert.equal(Number(backup.userFields.totalXP), 500);
    assert.equal(Number(backup.userFields.blendCount), 3);
    // Nome do arquivo: data + hash curto (nunca o id nem o e-mail).
    assert.ok(!backups[0]?.fileName.includes(String(target)) && !backups[0]?.fileName.includes('demo'));
    assert.match(backups[0]?.fileName ?? '', /^\d{4}-\d{2}-\d{2}T[\d-]+Z-[0-9a-f]{8}\.json$/);

    // Conta alvo: dados antigos fora, os do cenário dentro.
    const mine = (name: string) => db.docs(name).filter(doc => String(doc.userId) === String(target));
    assert.equal(mine('food_logs').length, 2);
    assert.equal(mine('xp_logs').length, 1);
    const user = db.docs('users').find(doc => String(doc._id) === String(target)) as Doc;
    assert.equal(user.totalXP, 0);
    assert.equal(user.blendCount, 1);
    assert.equal(user.onboardingComplete, true, 'onboarding intacto');
    assert.equal(user.isPro, true, 'assinatura intacta');

    // Outra conta e coleções de fora intactas.
    const others = (name: string) => db.docs(name).filter(doc => String(doc.userId) === String(other));
    assert.equal(others('food_logs').length, 1);
    assert.equal(others('xp_logs').length, 1);
    const otherUser = db.docs('users').find(doc => String(doc._id) === String(other)) as Doc;
    assert.equal(otherUser.blendCount, 7);
    assert.equal(otherUser.totalXP, 90);
    assert.equal(db.docs('favorites').length, 1);
    assert.equal(db.docs('chat_conversations').length, 1);

    // Manifesto: os ids criados, sem campo nos modelos do app.
    const [manifest, ...rest] = db.docs(DEMO_SEED_MANIFEST_COLLECTION);
    assert.equal(rest.length, 0);
    assert.equal(String(manifest?.userId), String(target));
    assert.equal((manifest?.ids as Record<string, unknown[]>).food_logs.length, 2);
    assert.equal(manifest?.complete, true);
    assert.equal(manifest?.blendCount, 1);
    // Streak pelo ponto único depois de apagar.
    assert.equal(calls.onDayChanged.length, 1);
  });

  it('backup falhou → nada é apagado nem criado', async () => {
    failBackup = true;
    await assert.rejects(runDemoSeed(db, services, io, options(true)), /disco cheio/);
    assert.deepEqual(db.writes, ['backup']);
    assert.equal(applyCalls, 0);
    assert.equal(db.docs('food_logs').length, 2);
    assert.equal(db.docs(DEMO_SEED_MANIFEST_COLLECTION).length, 0);
  });

  it('cenário parou no meio → manifesto parcial gravado (incompleto) e erro só pelo nome', async () => {
    failApply = Object.assign(new Error(`falhou para ${EMAIL}`), { name: 'ValidationError' });
    const report = await runDemoSeed(db, services, io, options(true));
    assert.equal(report.complete, false);
    assert.equal(report.stoppedBy, 'ValidationError');
    const [manifest] = db.docs(DEMO_SEED_MANIFEST_COLLECTION);
    assert.equal(manifest?.complete, false);
    assert.equal((manifest?.ids as Record<string, unknown[]>).food_logs.length, 2);
  });

  it('--clean: dry-run só conta; apply apaga só o manifesto, recalcula e é idempotente', async () => {
    await runDemoSeed(db, services, io, options(true));
    // Um registro feito pelo app DEPOIS do seed (fora do manifesto) fica.
    const appLog = { _id: new mongoose.Types.ObjectId(), userId: target, localDate: TODAY };
    db.docs('food_logs').push(appLog);
    const writesBefore = db.writes.length;

    const dry = await runDemoClean(db, services, options(false));
    assert.equal(dry.manifests, 1);
    assert.equal(dry.documents.food_logs, 2);
    assert.equal(db.writes.length, writesBefore, 'dry-run não grava');

    calls.onDayChanged = [];
    const clean = await runDemoClean(db, services, options(true));
    assert.equal(clean.documents.food_logs, 2);
    assert.equal(clean.xpRevoked, 1);
    assert.deepEqual(calls.revokeXP, [`blend:${TODAY}`], 'XP pelo serviço real');
    assert.deepEqual(
      db.docs('food_logs').filter(doc => String(doc.userId) === String(target)).map(doc => String(doc._id)),
      [String(appLog._id)]
    );
    const user = db.docs('users').find(doc => String(doc._id) === String(target)) as Doc;
    assert.equal(user.blendCount, 0);
    assert.deepEqual(user.supplementStack, []);
    assert.equal(user.targetMode, 'app', 'sem dieta: volta ao padrão');
    assert.equal(db.docs(DEMO_SEED_MANIFEST_COLLECTION).length, 0);
    assert.equal(calls.onDayChanged.length, 1);
    assert.equal(clean.daysRechecked, DEMO_PERIOD_DAYS);
    assert.equal(calls.recordTargetChange, 1);
    // Outra conta intacta.
    assert.equal(db.docs('food_logs').filter(doc => String(doc.userId) === String(other)).length, 1);
    assert.equal(db.docs('xp_logs').filter(doc => String(doc.userId) === String(other)).length, 1);

    // De novo: nada a limpar, nada muda.
    const snapshot = JSON.stringify([...db.data.entries()]);
    const again = await runDemoClean(db, services, options(true));
    assert.equal(again.manifests, 0);
    assert.equal(JSON.stringify([...db.data.entries()]), snapshot);
    // Não restaura o backup: os dados antigos não voltam.
    assert.equal(db.docs('xp_logs').filter(doc => String(doc.userId) === String(target)).length, 0);
  });

  it('rodar o seed duas vezes: o manifesto antigo sai junto, fica um só', async () => {
    await runDemoSeed(db, services, io, options(true));
    const second = await runDemoSeed(db, services, io, { ...options(true), now: new Date(NOW.getTime() + 60_000) });
    assert.equal(second.hasPreviousManifest, true);
    assert.equal(db.docs(DEMO_SEED_MANIFEST_COLLECTION).length, 1);
    assert.equal(db.docs('food_logs').filter(doc => String(doc.userId) === String(target)).length, 2);
    assert.equal(backups.length, 2);
  });

  it('backupFileName: mesmo instante e conta → mesmo nome; contas diferentes → hash diferente', () => {
    assert.equal(backupFileName(target, NOW, io.hash), backupFileName(target, NOW, io.hash));
    assert.notEqual(backupFileName(target, NOW, io.hash), backupFileName(other, NOW, io.hash));
  });

  it('as 12 coleções da lista são as do prompt', () => {
    assert.equal(ACCOUNT_DATA_COLLECTIONS.length, 12);
  });
});
