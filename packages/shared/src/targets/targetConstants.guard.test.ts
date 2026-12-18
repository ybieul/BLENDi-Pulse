// CP-N3.4 — Fonte única das metas (decisão 11: nada hardcoded): valores
// atuais de targets/targetConstants.ts, invariantes entre eles e um guarda
// que falha se um piso, o 7.700, a idade adulta, a versão do consentimento ou
// as listas fechadas (modos, bases, "segue um plano?") aparecerem como cópia
// fora da fonte. Padrão de diet/dietConstants.guard.test.ts e
// dailyTargets.guard.test.ts.
// Rodar com: pnpm --filter @blendi/shared test
//
// ── O que é varrido ──────────────────────────────────────────────────────────
// Código (sem comentários) de apps/api/src, apps/api/scripts, apps/mobile/src
// e packages/shared/src; ficam fora *.test.ts(x) (os testes de tabela usam
// valores LITERAIS de propósito), *.d.ts, node_modules e dist.
// 1. Em TODO arquivo (fora da fonte):
//    • piso 1200/1500 na mesma linha que floor/Floor/piso (Math.floor não
//      conta);
//    • 7700 (kcal por kg de peso);
//    • 18 na mesma linha que idade/menor/adulto (age, Age, AGE, minor,
//      adult…);
//    • versão do consentimento com número (HEALTH_DATA_CONSENT_VERSION = 1 ou
//      `version: 1` logo depois de "consent");
//    • as listas TARGET_MODES, DIET_TARGETS_BASIS e PLAN_FOLLOWING_ANSWERS
//      redeclaradas (pelo nome ou pelo conteúdo, como array ou união de tipos).
// 2. Nos arquivos NOVOS do CP-N3.4 (N34_PATHS + os achados pelo nome):
//    .max()/.min()/.default() com número ≥ 2, constante local
//    MAX/MIN/LIMIT com número e, em .tsx, borderRadius/size/fontSize com
//    número literal. No shared, também conta com kcal por grama solta (× 4,
//    × 9 — use KCAL_PER_GRAM_*).
//
// ── Exceções justificadas ────────────────────────────────────────────────────
// • packages/shared/src/targets/targetConstants.ts — a fonte.
// • packages/shared/src/schemas/user.ts — AUTO_CALORIE_TARGET_MIN_SUGGESTION
//   (1_200) é o mínimo da SUGESTÃO automática (anterior ao CP; a API passa a
//   usar max(sugestão, piso)); a linha não fala em piso, então não casa.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { describe, it } from 'node:test';

import {
  ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET,
  ACCOUNT_DEFAULT_DAILY_PROTEIN_TARGET,
  ACCOUNT_PLACEHOLDER_AGE_YEARS,
  ADULT_AGE_YEARS,
  CALORIE_FLOOR_FEMALE_KCAL,
  CALORIE_FLOOR_MALE_KCAL,
  CALORIE_FLOOR_UNSPECIFIED_KCAL,
  DAILY_CALORIE_TARGET_MAX,
  DAILY_CALORIE_TARGET_MIN,
  DAILY_PROTEIN_TARGET_VALIDATION_MAX,
  DAILY_PROTEIN_TARGET_VALIDATION_MIN,
  DAILY_TARGET_SOURCES,
  DAYS_PER_WEEK,
  DEFAULT_DIET_TARGETS_BASIS,
  DEFAULT_FAT_CALORIE_SHARE,
  DEFAULT_TARGET_MODE,
  DIET_TARGETS_BASIS,
  HEALTH_DATA_CONSENT_STATUSES,
  HEALTH_DATA_CONSENT_VERSION,
  KCAL_PER_KG_BODY_WEIGHT_CHANGE,
  MAX_WEEKLY_WEIGHT_LOSS_PERCENT,
  MINOR_DEFICIT_TOLERANCE_PERCENT,
  ONBOARDING_STATUSES,
  PERCENT_BASE,
  PLAN_FOLLOWING_ANSWERS,
  TARGETS_ERROR_CODES,
  TARGET_MODES,
  TARGET_NOTICE_CODES,
  TARGET_WARNING_CODES,
  deriveFatTarget,
} from '../index';

const REPO = join(__dirname, '..', '..', '..', '..');

function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (name === 'node_modules' || name === 'dist') return [];
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

/** Código sem os comentários (um comentário pode citar o número). */
function withoutComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

type SourceFile = { path: string; code: string };

const files: SourceFile[] = ['apps/api/src', 'apps/api/scripts', 'apps/mobile/src', 'packages/shared/src'].flatMap(dir =>
  sourceFiles(join(REPO, dir)).map(path => ({
    path: relative(REPO, path),
    code: withoutComments(readFileSync(path, 'utf8')),
  }))
);

const SOURCE = 'packages/shared/src/targets/targetConstants.ts';

type Rule = { label: string; pattern: RegExp; except?: string[] };

// Palavras de idade/menor/adulto (PAGE_SIZE, image, message não casam).
const AGE_WORD = String.raw`(?:\bages?\b|[a-z0-9]Ages?\b|\bAge\w*|(?<![A-Z])AGE|\bminor|Minor|MINOR|\badult|Adult|ADULT)`;
const FLOOR_WORD = String.raw`(?:(?<!Math\.)\bfloor|Floor|FLOOR|\bpiso|Piso|PISO)`;
const FLOOR_NUMBER = String.raw`\b1[_,.]?[25]00\b`;
const quoted = (value: string) => `['"\`]${value}['"\`]`;
const listPattern = (values: string[]) =>
  new RegExp(String.raw`\[\s*${values.map(quoted).join(String.raw`\s*,\s*`)}\s*,?\s*\]|${values.map(quoted).join(String.raw`\s*\|\s*`)}`);

const COPY_RULES: Rule[] = [
  {
    label: 'piso de calorias (1200/1500) com número (use CALORIE_FLOOR_* / calorieFloorFor)',
    pattern: new RegExp(`${FLOOR_WORD}[^\\n]*${FLOOR_NUMBER}|${FLOOR_NUMBER}[^\\n]*${FLOOR_WORD}`),
  },
  { label: '7700 kcal/kg solto (use KCAL_PER_KG_BODY_WEIGHT_CHANGE)', pattern: /\b7[_,.]?700\b/ },
  {
    label: 'idade adulta 18 com número (use ADULT_AGE_YEARS / isMinor)',
    pattern: new RegExp(`${AGE_WORD}[^\\n]*\\b18\\b|\\b18\\b[^\\n]*${AGE_WORD}`),
  },
  {
    label: 'versão do consentimento com número (use HEALTH_DATA_CONSENT_VERSION)',
    pattern: /\bHEALTH_DATA_CONSENT_VERSION\s*[:=]\s*\d|(?:consent|Consent|CONSENT)[\s\S]{0,120}?\bversion\s*[:=]\s*\d/,
  },
  {
    label: 'lista fechada das metas redeclarada (importe TARGET_MODES / DIET_TARGETS_BASIS / PLAN_FOLLOWING_ANSWERS)',
    pattern: /\b(TARGET_MODES|DIET_TARGETS_BASIS|PLAN_FOLLOWING_ANSWERS)\s*[:=]\s*[[(]/,
  },
  { label: "modos ['app','diet','manual'] redeclarados (use TARGET_MODES)", pattern: listPattern(['app', 'diet', 'manual']) },
  { label: "bases ['declared','calculated'] redeclaradas (use DIET_TARGETS_BASIS)", pattern: listPattern(['declared', 'calculated']) },
  {
    label: "respostas ['nutritionist','self','none'] redeclaradas (use PLAN_FOLLOWING_ANSWERS)",
    pattern: listPattern(['nutritionist', 'self', 'none']),
  },
];

// ── Arquivos novos do CP-N3.4 ────────────────────────────────────────────────

/** Do shared (existem: a guarda TEM de enxergá-los). */
const N34_SHARED_PATHS = [
  'packages/shared/src/targets/targetRules.ts',
  'packages/shared/src/schemas/targets.ts',
  'packages/shared/src/diet/dietAdherence.ts',
  // D11 — a função única das metas (0,3/9/4 soltos até o CP-N3.4).
  'packages/shared/src/utils/dailyTargets.utils.ts',
];

/**
 * Da API e do app (criados em paralelo neste CP): entram se existirem.
 * Pastas valem por todos os arquivos de dentro.
 */
const N34_OPTIONAL_PATHS = [
  'apps/api/src/services/targetResolution.service.ts',
  'apps/api/src/services/dailyTarget.service.ts',
  'apps/api/src/controllers/targets.controller.ts',
  'apps/api/src/controllers/consent.controller.ts',
  'apps/api/src/controllers/healthDataConsent.controller.ts',
  'apps/api/src/routes/targets.ts',
  'apps/api/src/routes/consents.ts',
  'apps/api/scripts/backfill-onboarding-completed.ts',
  'apps/mobile/src/features/targets',
  'apps/mobile/src/features/consent',
  'apps/mobile/src/features/onboarding',
  'apps/mobile/src/utils/nutritionGoals.utils.ts',
  // D11 — a tela de metas vira "Metas" (3 modos) neste CP.
  'apps/mobile/src/screens/NutritionGoalsScreen.tsx',
];

/** Nomes de arquivo do CP-N3.4 achados em qualquer lugar da API/app (nome de rota/tela ainda não fixado). */
const N34_NAME =
  /^(targetResolution|targets?|\w*[Cc]onsent\w*|\w*HealthData\w*|\w*healthData\w*|\w*PlanFollowing\w*|\w*planFollowing\w*|Targets\w*Screen|\w*TargetMode\w*|\w*targetMode\w*)(\.(controller|service|routes?|utils|types|model))?\.tsx?$/;

function isN34File(file: SourceFile): boolean {
  if (N34_SHARED_PATHS.includes(file.path)) return true;
  if (N34_OPTIONAL_PATHS.some(path => file.path === path || file.path.startsWith(`${path}/`))) return true;
  return (file.path.startsWith('apps/api/') || file.path.startsWith('apps/mobile/')) && N34_NAME.test(basename(file.path));
}

const N34_RULES: Rule[] = [
  { label: '.max()/.min() com número (use as constantes)', pattern: /\.(max|min)\(\s*(?![01]\b)\d/ },
  { label: '.default() com número', pattern: /\.default\(\s*(?![01]\b)\d/ },
  { label: 'constante local de limite com número', pattern: /\b\w*(MAX|MIN|LIMIT|Max|Min|Limit)\w*\s*[:=]\s*\d/ },
];

const N34_TSX_RULES: Rule[] = [
  { label: 'borderRadius/size/fontSize com número (use os tokens do tema)', pattern: /\b(borderRadius|size|fontSize)\s*[:=]\s*\{?\s*(?!0(?![.\d]))\d/ },
];

const N34_SHARED_RULES: Rule[] = [
  { label: 'conta com kcal por grama solta (use KCAL_PER_GRAM_*)', pattern: /[*/]\s*[49]\b(?!\.)|\b[49]\s*\*/ },
  { label: 'fração de gordura 0,3 solta (use DEFAULT_FAT_CALORIE_SHARE)', pattern: /[*/]\s*0?\.3\b|\b0?\.3\s*\*/ },
];

function hits(rules: Rule[], list: SourceFile[]): string[] {
  return list.flatMap(({ path, code }) =>
    rules.filter(({ pattern, except }) => !(except ?? []).includes(path) && pattern.test(code)).map(({ label }) => `${path}: ${label}`)
  );
}

describe('CP-N3.4 — constantes das metas', () => {
  it('valores atuais (mudar aqui muda a regra de saúde: combine com o Gabriel e o Jon)', () => {
    assert.deepEqual([...TARGET_MODES], ['app', 'diet', 'manual']);
    assert.equal(DEFAULT_TARGET_MODE, 'app');
    assert.deepEqual([...DIET_TARGETS_BASIS], ['declared', 'calculated']);
    assert.equal(DEFAULT_DIET_TARGETS_BASIS, 'declared');
    assert.deepEqual([...PLAN_FOLLOWING_ANSWERS], ['nutritionist', 'self', 'none']);
    assert.deepEqual([CALORIE_FLOOR_FEMALE_KCAL, CALORIE_FLOOR_MALE_KCAL, CALORIE_FLOOR_UNSPECIFIED_KCAL], [1200, 1500, 1500]);
    assert.equal(MAX_WEEKLY_WEIGHT_LOSS_PERCENT, 1);
    assert.equal(KCAL_PER_KG_BODY_WEIGHT_CHANGE, 7700);
    assert.equal(DAYS_PER_WEEK, 7);
    assert.equal(PERCENT_BASE, 100);
    assert.equal(ADULT_AGE_YEARS, 18);
    assert.equal(MINOR_DEFICIT_TOLERANCE_PERCENT, 5);
    assert.equal(ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET, 2000);
    assert.equal(ACCOUNT_DEFAULT_DAILY_PROTEIN_TARGET, 150);
    assert.equal(ACCOUNT_PLACEHOLDER_AGE_YEARS, 30);
    assert.equal(HEALTH_DATA_CONSENT_VERSION, 1);
    assert.deepEqual([...HEALTH_DATA_CONSENT_STATUSES], ['granted', 'declined']);
    assert.deepEqual([...ONBOARDING_STATUSES], ['completed', 'pending', 'unknown']);
    assert.deepEqual([...TARGET_WARNING_CODES], [
      'belowFloor',
      'minorDeficitBlocked',
      'minorDeficit',
      'dietIncomplete',
      'dietAboveCap',
      'dietMissing',
      'weeklyLossAboveLimit',
      'dietDeactivatedFallback',
      'manualMacrosMismatch',
    ]);
    assert.deepEqual([...TARGET_NOTICE_CODES], ['dietDeactivatedFallback']);
    assert.deepEqual(TARGETS_ERROR_CODES, {
      minorDeficitBlocked: 'targets/minor-deficit-blocked',
      floorConfirmationRequired: 'targets/floor-confirmation-required',
      dietUnavailable: 'targets/diet-unavailable',
      healthDataConsentDeclined: 'consent/health-data-declined',
      consentVersionMismatch: 'consent/version-mismatch',
    });
    assert.deepEqual([...DAILY_TARGET_SOURCES], ['user_profile', 'diet_plan', 'manual']);
    // D11 — a gordura derivada (30% das kcal) tem nome.
    assert.equal(DEFAULT_FAT_CALORIE_SHARE, 0.3);
    assert.equal(deriveFatTarget(2000), 67);
  });

  it('invariantes', () => {
    // Os pisos cabem na faixa da meta; "não informado" usa o piso mais protetor.
    for (const floor of [CALORIE_FLOOR_FEMALE_KCAL, CALORIE_FLOOR_MALE_KCAL, CALORIE_FLOOR_UNSPECIFIED_KCAL]) {
      assert.ok(floor >= DAILY_CALORIE_TARGET_MIN && floor <= DAILY_CALORIE_TARGET_MAX, String(floor));
    }
    assert.equal(CALORIE_FLOOR_UNSPECIFIED_KCAL, Math.max(CALORIE_FLOOR_FEMALE_KCAL, CALORIE_FLOOR_MALE_KCAL));
    // A meta padrão de conta nunca fica abaixo de piso nenhum (nem pede confirmação).
    assert.ok(ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET >= CALORIE_FLOOR_UNSPECIFIED_KCAL);
    assert.ok(
      ACCOUNT_DEFAULT_DAILY_PROTEIN_TARGET >= DAILY_PROTEIN_TARGET_VALIDATION_MIN &&
        ACCOUNT_DEFAULT_DAILY_PROTEIN_TARGET <= DAILY_PROTEIN_TARGET_VALIDATION_MAX
    );
    // O placeholder de idade nunca é de menor (ele nem vale como data real, mas por garantia).
    assert.ok(ACCOUNT_PLACEHOLDER_AGE_YEARS >= ADULT_AGE_YEARS);
    // Folga do menor e limite semanal são porcentagens.
    assert.ok(MINOR_DEFICIT_TOLERANCE_PERCENT > 0 && MINOR_DEFICIT_TOLERANCE_PERCENT < PERCENT_BASE);
    assert.ok(MAX_WEEKLY_WEIGHT_LOSS_PERCENT > 0 && MAX_WEEKLY_WEIGHT_LOSS_PERCENT < PERCENT_BASE);
    // Todo aviso único também é um aviso tipado; os modos têm o padrão na lista.
    for (const code of TARGET_NOTICE_CODES) assert.ok((TARGET_WARNING_CODES as readonly string[]).includes(code), code);
    assert.ok((TARGET_MODES as readonly string[]).includes(DEFAULT_TARGET_MODE));
    assert.ok((DIET_TARGETS_BASIS as readonly string[]).includes(DEFAULT_DIET_TARGETS_BASIS));
    assert.ok(HEALTH_DATA_CONSENT_VERSION >= 1 && Number.isInteger(HEALTH_DATA_CONSENT_VERSION));
  });
});

describe('CP-N3.4 — guarda contra cópia das metas', () => {
  it('a guarda enxerga a API, os scripts, o app e o shared (e os arquivos novos do CP)', () => {
    assert.ok(files.some(file => file.path.startsWith('apps/api/src/controllers/')));
    assert.ok(files.some(file => file.path.startsWith('apps/api/scripts/')));
    assert.ok(files.some(file => file.path.startsWith('apps/mobile/src/screens/')));
    assert.ok(files.some(file => file.path === SOURCE));
    const n34 = files.filter(isN34File).map(file => file.path);
    for (const path of N34_SHARED_PATHS) assert.ok(n34.includes(path), path);
    // Os da API e do app entram quando existem (tolerante: criados em paralelo).
    for (const path of N34_OPTIONAL_PATHS) {
      const absolute = join(REPO, path);
      if (!existsSync(absolute)) continue;
      if (statSync(absolute).isDirectory()) {
        for (const file of sourceFiles(absolute)) assert.ok(n34.includes(relative(REPO, file)), relative(REPO, file));
      } else {
        assert.ok(n34.includes(path), path);
      }
    }
    // A fonte nunca é "arquivo novo" (ela TEM os números).
    assert.ok(!n34.includes(SOURCE));
    // Nomes que a guarda reconhece sem estar na lista.
    for (const name of [
      'targetResolution.service.ts',
      'targets.controller.ts',
      'HealthDataConsentScreen.tsx',
      'healthDataConsent.service.ts',
      'OnboardingPlanFollowingScreen.tsx',
      'TargetModeSelector.tsx',
      'TargetsScreen.tsx',
    ]) {
      assert.ok(isN34File({ path: `apps/mobile/src/x/${name}`, code: '' }), name);
    }
    assert.ok(!isN34File({ path: 'apps/mobile/src/screens/HomeScreen.tsx', code: '' }));
  });

  it('a guarda pega os padrões', () => {
    const copies = [
      'const FLOOR = 1200;',
      'const minKcal = sex === "female" ? 1200 : 1500; // calorieFloor',
      "const pisoKcal = 1_500;",
      'if (kcal < 1500) showFloorWarning();',
      'const deficit = (weight * 0.01 * 7700) / 7;',
      'const KCAL_PER_KG = 7_700;',
      'if (age < 18) return;',
      'const isMinor = ageOnLocalDate(birth, today) < 18;',
      'const ADULT_AGE = 18;',
      'const HEALTH_DATA_CONSENT_VERSION = 1;',
      "await api.post('/users/me/consents/health-data', { status, version: 1 });",
      "const TARGET_MODES = ['app', 'diet', 'manual'] as const;",
      "type Mode = 'app' | 'diet' | 'manual';",
      "const modes = [\"app\", \"diet\", \"manual\"];",
      "z.enum(['declared', 'calculated'])",
      "const answers = ['nutritionist', 'self', 'none'];",
    ];
    for (const code of copies) {
      assert.ok(hits(COPY_RULES, [{ path: 'apps/mobile/src/x.tsx', code }]).length > 0, code);
    }
    const fine = [
      'const pages = Math.floor(total / 1500);',
      'const floorKcal = calorieFloorFor(sex);',
      'if (isBelowFloorKcal(total, CALORIE_FLOOR_FEMALE_KCAL)) warn();',
      'const minor = isMinor(user.birthDate, today, isRealBirthDate(user));',
      'const PAGE_SIZE = 18;',
      'const message = text.slice(0, 18);',
      'const imageWidth = 18;',
      'const body = { status, version: HEALTH_DATA_CONSENT_VERSION };',
      "z.enum(TARGET_MODES)",
      "const mode: TargetMode = 'app';",
      "if (mode === 'diet' || mode === 'manual') return;",
      'const total = calories * 4;',
    ];
    for (const code of fine) {
      assert.deepEqual(hits(COPY_RULES, [{ path: 'apps/mobile/src/x.tsx', code }]), [], code);
    }
    for (const code of ["calories: z.number().max(15000, 'x')", 'z.number().default(2000)', 'const MAX_KCAL = 15000;', 'const proteinLimit = 800;']) {
      assert.ok(hits(N34_RULES, [{ path: 'apps/api/src/services/targetResolution.service.ts', code }]).length > 0, code);
    }
    for (const code of ['borderRadius: 12,', '<Ionicons size={18} />', 'fontSize: 14,']) {
      assert.ok(hits(N34_TSX_RULES, [{ path: 'apps/mobile/src/features/targets/x.tsx', code }]).length > 0, code);
    }
    for (const code of ['borderRadius: borderRadius.md,', '<Ionicons size={sizes.iconSm} />', 'fontSize: typography.body.fontSize,', 'borderRadius: 0,']) {
      assert.deepEqual(hits(N34_TSX_RULES, [{ path: 'apps/mobile/src/features/targets/x.tsx', code }]), [], code);
    }
    for (const code of ['return Math.round((kcal * 0.3) / 9);', 'const carbs = (kcal - protein * 4 - fat * 9) / 4;']) {
      assert.ok(hits(N34_SHARED_RULES, [{ path: 'packages/shared/src/utils/dailyTargets.utils.ts', code }]).length > 0, code);
    }
    assert.deepEqual(
      hits(N34_SHARED_RULES, [{ path: 'x.ts', code: 'Math.round((kcal * DEFAULT_FAT_CALORIE_SHARE) / KCAL_PER_GRAM_FAT);' }]),
      []
    );
  });

  it('nenhuma cópia de piso, 7700, idade adulta, versão do consentimento ou listas fora da fonte', () => {
    assert.deepEqual(hits(COPY_RULES, files.filter(file => file.path !== SOURCE)), []);
  });

  it('nenhum número solto nos arquivos novos do CP-N3.4', () => {
    const n34 = files.filter(isN34File);
    assert.deepEqual(hits(N34_RULES, n34), []);
    assert.deepEqual(hits(N34_TSX_RULES, n34.filter(file => file.path.endsWith('.tsx'))), []);
    assert.deepEqual(hits(N34_SHARED_RULES, n34.filter(file => file.path.startsWith('packages/shared/'))), []);
  });

  it('o shared usa a fonte única', () => {
    const uses: Record<string, string[]> = {
      'packages/shared/src/targets/targetRules.ts': [
        'CALORIE_FLOOR_FEMALE_KCAL',
        'CALORIE_FLOOR_MALE_KCAL',
        'CALORIE_FLOOR_UNSPECIFIED_KCAL',
        'ADULT_AGE_YEARS',
        'KCAL_PER_KG_BODY_WEIGHT_CHANGE',
        'MAX_WEEKLY_WEIGHT_LOSS_PERCENT',
        'MINOR_DEFICIT_TOLERANCE_PERCENT',
        'KCAL_PER_GRAM_FAT',
      ],
      'packages/shared/src/schemas/targets.ts': [
        'TARGET_MODES',
        'DIET_TARGETS_BASIS',
        'PLAN_FOLLOWING_ANSWERS',
        'HEALTH_DATA_CONSENT_STATUSES',
        'DIET_TARGET_RANGES',
      ],
      'packages/shared/src/utils/dailyTargets.utils.ts': [
        'DEFAULT_FAT_CALORIE_SHARE',
        'KCAL_PER_GRAM_PROTEIN',
        'KCAL_PER_GRAM_CARBS',
        'KCAL_PER_GRAM_FAT',
      ],
      'packages/shared/src/diet/dietAdherence.ts': ['FOOD_LOG_STATUSES'],
    };
    for (const [path, names] of Object.entries(uses)) {
      const file = files.find(item => item.path === path);
      assert.ok(file, path);
      for (const name of names) assert.match(file.code, new RegExp(`\\b${name}\\b`), `${path} não usa ${name}`);
    }
  });
});
