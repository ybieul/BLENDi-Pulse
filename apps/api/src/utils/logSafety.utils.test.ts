// CP-L1 — Logs de erro sem dado da conta: o helper tira o objeto bruto
// (payload do jose, keyValue do Mongo, destinatário do nodemailer, tokens) e
// um guarda varre todo console.error/console.warn da API.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';

import mongoose from 'mongoose';

import { describeErrorForLog, redactForLog, safeStackForLog } from './logSafety.utils';
import { LOG_EVENTS } from './logger';
import {
  ALCOHOL_LIMIT_RESTRICTION,
  ALLERGY_RESTRICTION,
  LITE_NO_ICE_RESTRICTION,
  NO_ALCOHOL_RESTRICTION,
  summarizeRestrictionViolations,
  type RecipeRestrictionViolation,
} from './recipeRestrictions.utils';

// CP-N0.1a: nomes de dieta (revelam a dieta do usuário) e faixas de idade.
const DIET_VALUES = ['vegan', 'dairy_free', 'nut_free', 'no_added_sugar'] as const;
const AGE_BANDS = ['of-age', 'under-age'] as const;

const EMAIL = 'pessoa.real@exemplo.com';
const USER_ID = '665f1b2c3d4e5f6a7b8c9d0e';

describe('CP-L1 — describeErrorForLog / redactForLog', () => {
  it('erro do jose com payload: só nome, código e mensagem', () => {
    const err = Object.assign(new Error('"aud" claim check failed'), {
      name: 'JWTClaimValidationFailed',
      code: 'ERR_JWT_CLAIM_VALIDATION_FAILED',
      payload: { email: EMAIL, sub: 'apple-sub-123' },
    });
    const info = describeErrorForLog(err, { includeMessage: true });
    assert.deepEqual(info, {
      errorName: 'JWTClaimValidationFailed',
      errorCode: 'ERR_JWT_CLAIM_VALIDATION_FAILED',
      errorMessage: '"aud" claim check failed',
    });
    assert.equal(JSON.stringify(info).includes(EMAIL), false);
  });

  it('chave duplicada do Mongo: sem keyValue nem mensagem por padrão', () => {
    const err = Object.assign(new Error(`E11000 duplicate key error dup key: { email: "${EMAIL}" }`), {
      name: 'MongoServerError',
      code: 11000,
      keyValue: { email: EMAIL, userId: USER_ID },
    });
    const info = describeErrorForLog(err);
    assert.deepEqual(info, { errorName: 'MongoServerError', errorCode: 11000 });
  });

  it('CP-N1.2: erro de validação/conversão REAL do Mongoose: só os caminhos, nunca o valor', () => {
    const secretName = 'Receita-Secreta-ABC';
    const model = mongoose.model(
      'CpN12LogSafetyProbe',
      new mongoose.Schema({ name: { type: String, maxlength: 5 }, calories: { type: Number, min: 0 }, ref: mongoose.Schema.Types.ObjectId })
    );
    const validation = new model({ name: secretName, calories: -987 }).validateSync();
    assert.ok(validation, 'deveria falhar');
    assert.ok(validation.message.includes(secretName), 'a mensagem crua do Mongoose traz o valor (motivo do filtro)');
    const info = describeErrorForLog(validation, { includeMessage: true });
    assert.equal(info.errorName, 'ValidationError');
    assert.match(String(info.errorMessage), /^validation failed at: (name, calories|calories, name)$/);
    for (const secret of [secretName, '-987']) assert.equal(JSON.stringify(info).includes(secret), false, secret);

    const cast = new model({ ref: 'nao-e-objectid-secreto' }).validateSync()?.errors.ref;
    assert.ok(cast);
    const castInfo = describeErrorForLog(cast, { includeMessage: true });
    assert.equal(JSON.stringify(castInfo).includes('nao-e-objectid-secreto'), false);
    assert.match(String(castInfo.errorMessage), /at: ref$/);

    const stack = String(safeStackForLog(validation));
    assert.equal(stack.includes(secretName), false);
    assert.ok(stack.startsWith('ValidationError: validation failed at:'));
    assert.match(stack, /\n\s+at /);
    // Erro comum: a stack fica como está.
    const plain = new Error('plain');
    assert.equal(safeStackForLog(plain), plain.stack);
  });

  it('nodemailer: código e status SMTP, nunca o destinatário', () => {
    const err = Object.assign(new Error(`Recipient address rejected: ${EMAIL}`), {
      code: 'EENVELOPE',
      responseCode: 550,
      envelope: { to: [EMAIL] },
    });
    assert.deepEqual(describeErrorForLog(err), { errorName: 'Error', errorCode: 'EENVELOPE', statusCode: 550 });
  });

  it('mensagem incluída é mascarada (e-mail, JWT, token de push, credencial de URI)', () => {
    const text = `x ${EMAIL} eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc ExponentPushToken[abc123] mongodb+srv://admin:s3cr3t@cluster0.mongodb.net/db`;
    const redacted = redactForLog(text);
    for (const secret of [EMAIL, 'eyJhbGci', 'abc123', 's3cr3t', 'admin:']) {
      assert.equal(redacted.includes(secret), false, secret);
    }
  });

  it('não-Error vira só o tipo', () => {
    assert.deepEqual(describeErrorForLog({ email: EMAIL }), { errorName: 'NonErrorObject' });
    assert.deepEqual(describeErrorForLog('texto'), { errorName: 'string' });
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts') ? [path] : [];
  });
}

describe('CP-L1 / CP-N0.1 — guarda dos logs da API (console.error/warn e logger)', () => {
  const SRC = join(__dirname, '..');
  const calls = sourceFiles(SRC).flatMap(path => {
    const code = readFileSync(path, 'utf8');
    return [
      ...code.matchAll(/(?:console\.(?:error|warn)|logger\.(?:error|warn|info|debug))\(([\s\S]*?)\);/g),
    ].map(match => ({
      path: relative(SRC, path),
      args: match[1] ?? '',
    }));
  });
  const loggerCalls = sourceFiles(SRC).flatMap(path =>
    [...readFileSync(path, 'utf8').matchAll(/logger\.(?:error|warn|info|debug)\(\s*'([^']*)'/g)].map(match => ({
      path: relative(SRC, path),
      event: match[1] ?? '',
    }))
  );

  it('o guarda enxerga os logs', () => {
    assert.ok(calls.length > 100, String(calls.length));
    assert.ok(loggerCalls.length > 100, String(loggerCalls.length));
  });

  it('CP-N0.1: erro e aviso da API saem pelo logger (console.error/warn só no logger e no boot do env)', () => {
    const allowed = new Set(['utils/logger.ts', 'config/env.ts']);
    const hits = sourceFiles(SRC)
      .map(path => ({ path: relative(SRC, path), code: readFileSync(path, 'utf8') }))
      .filter(({ path, code }) => !allowed.has(path) && /console\.(?:error|warn|info)\(/.test(code))
      .map(({ path }) => path);
    assert.deepEqual(hits, []);
  });

  it('CP-N0.1: todo logger.x(...) usa um evento da lista LOG_EVENTS', () => {
    const known = new Set<string>(LOG_EVENTS);
    const unknown = loggerCalls.filter(({ event }) => !known.has(event)).map(({ path, event }) => `${path}: ${event}`);
    assert.deepEqual(unknown, []);
  });

  it('nenhum log leva userId, e-mail, sub, id do usuário ou token', () => {
    const hits = calls
      .filter(({ args }) =>
        /\buserId\b|\bemail\b|\bsub\b|user\._id|\bpushToken\b|refreshToken|identityToken\s*[,}]/.test(
          args.replace(/'[^']*'|`[^`]*`|"[^"]*"/g, '')
        )
      )
      .map(({ path, args }) => `${path}: ${args.slice(0, 80)}`);
    assert.deepEqual(hits, []);
  });

  it('nenhum log leva o objeto de erro bruto (err/error/reason)', () => {
    const hits = calls
      .filter(({ args }) => {
        // Só conta o objeto como VALOR (argumento solto ou campo do log):
        // `fn(err)` (describeErrorForLog, getters de status) é seguro.
        const code = args.replace(/'[^']*'|`[^`]*`|"[^"]*"/g, "''");
        return /(?:^|[,{]\s*)(?:err|error|reason)\s*(?:$|[,}])/m.test(code);
      })
      .map(({ path, args }) => `${path}: ${args.slice(0, 80)}`);
    assert.deepEqual(hits, []);
  });

  it('CP-N0.1a: nenhum log leva restrição, termo, faixa de idade, dieta, alergia ou dado do corpo', () => {
    const hits = calls
      .filter(({ args }) => {
        const code = args.replace(/'[^']*'|`[^`]*`|"[^"]*"/g, "''");
        // Como campo do log (`{ restriction: ...}`, `{ term }`, `alcoholAge,`)...
        const forbiddenKey =
          /(?:^|[,{]\s*)(?:restrictions?|terms?|alcoholAge|allergens?|allergies|dietaryPreferences|diet|goal|weight|height|birthDate|age)\s*[:,}]/m;
        // ...ou como valor vindo do perfil (`x: user.alcoholAge,`).
        const forbiddenValue =
          /\.(?:alcoholAge|dietaryPreferences|allergies|goal|weight|height|birthDate)\s*(?:$|[,})])/m;
        // Nomes de dieta e faixas de idade escritos no código do log.
        const forbiddenLiteral = new RegExp(`['"\`](?:${[...DIET_VALUES, ...AGE_BANDS].join('|')})['"\`]`);
        return forbiddenKey.test(code) || forbiddenValue.test(code) || forbiddenLiteral.test(args);
      })
      .map(({ path, args }) => `${path}: ${args.slice(0, 120)}`);
    assert.deepEqual(hits, []);
  });

  it('CP-N1.1/N1.2/N1.4a/N1.4b/N1.4c/N3.1/N3.4: logs do contador de calorias (blend, água, suplemento, streak e dieta) não levam alimento, marca, receita, refeição, quantidade, valor nutricional nem meta', () => {
    const nutritionFiles = new Set([
      'controllers/foodLog.controller.ts',
      'controllers/nutrition.controller.ts',
      'services/foodLog.service.ts',
      'services/nutrition.service.ts',
      'services/dailyTarget.service.ts',
      'models/FoodLog.ts',
      'models/DailyTarget.ts',
      // CP-N1.2 — blend no diário.
      'controllers/blendLog.controller.ts',
      'services/blendFoodLog.service.ts',
      'jobs/nutrition.jobs.ts',
      'utils/transaction.utils.ts',
      'models/BlendLog.ts',
      // CP-N1.4a — ponto único de efeitos, streak, água/suplemento no streak e o script.
      'services/dayEffects.service.ts',
      'services/activityBackfill.service.ts',
      'services/hydration.service.ts',
      'controllers/hydration.controller.ts',
      'controllers/supplementStack.controller.ts',
      'models/ActivityDay.ts',
      'utils/streak.utils.ts',
      // CP-N1.4b — metas do dia e XP derivado.
      'services/dayGoals.service.ts',
      'services/xp.service.ts',
      'models/XPLog.ts',
      // CP-N1.4c — relatório semanal pelo diário, regeneração e histórico de suplementos.
      'services/weeklyReportGenerator.service.ts',
      'models/WeeklyReport.ts',
      'jobs/notifications.jobs.ts',
      'controllers/supplementLog.controller.ts',
      'controllers/user.controller.ts',
      // CP-N4.4 — gravar/refazer o relatório e a rota que corta o grátis e refaz na leitura.
      'services/weeklyReportStore.service.ts',
      'controllers/weeklyReport.controller.ts',
      'services/notificationContent.service.ts',
      // CP-N3.1 — Minha dieta: Meus alimentos, refeições salvas e dieta com versões.
      'controllers/userFood.controller.ts',
      'controllers/savedMeal.controller.ts',
      'controllers/dietPlan.controller.ts',
      'services/userFood.service.ts',
      'services/savedMeal.service.ts',
      'services/dietPlan.service.ts',
      'services/dietFoods.service.ts',
      'utils/dietHttp.utils.ts',
      'middlewares/dietPlanBody.ts',
      'models/UserFood.ts',
      'models/SavedMeal.ts',
      'models/DietPlan.ts',
      'models/dietItemSchema.ts',
      // CP-N3.3 — marcar refeição, registrar alimento/refeição salva e a cópia com vínculo.
      'controllers/dietMealLog.controller.ts',
      'services/dietMealLog.service.ts',
      'services/userFoodLog.service.ts',
      'services/foodLogCopy.service.ts',
      // CP-N3.4 — metas por modo, consentimento de dados de saúde, onboarding
      // no servidor e as metas de hoje no prompt da IA.
      'services/targetResolution.service.ts',
      'services/targets.service.ts',
      'services/promptTargets.service.ts',
      'controllers/targets.controller.ts',
      'utils/targetProfile.utils.ts',
      'utils/macroCalculation.utils.ts',
      'models/User.ts',
    ]);
    // O guarda enxerga os arquivos (um arquivo renomeado não some em silêncio).
    const seen = new Set(sourceFiles(SRC).map(path => relative(SRC, path)));
    for (const file of nutritionFiles) assert.ok(seen.has(file), file);

    const forbidden =
      /\b(?:items?|name|quantity|unit|resolvedGrams|resolvedMl|calories|protein|carbs|fat|totals|remaining|targets?|snapshot|hydrationMl|clientRequestId|localDate|input|body|log|foodLog|user|recipeName|blend|blendLog|blendLogId|portionFraction|mealSlot|brand|servings?|label|density\w*|unitWeightGrams|declaredTargets|dayTypes|meals?|options?|search|normalizedName|userFood|savedMeal|dietPlan|food|dietMealId|dietOptionId|optionId|mealId|markRequestIds|clientMarkedAt|outcome|previous|mark|day|biologicalSex|sex|activityLevel|weightGoal|weightHistory|imc|hasRealBodyProfile|healthDataConsent|consent|status|planFollowing|onboardingCompletedAt|manualTargets|manual|floorConfirmedFor|floorKcal|calorieFloor|targetMode|mode|basis|isMinor|minor|birthDateSetAt|birthDate|weight|resolved|warnings|dayTypeSchedule)\b/;
    const hits = calls
      .filter(({ path }) => nutritionFiles.has(path))
      .filter(({ args }) => forbidden.test(args.replace(/'[^']*'|`[^`]*`|"[^"]*"/g, "''")))
      .map(({ path, args }) => `${path}: ${args.slice(0, 120)}`);
    assert.deepEqual(hits, []);
  });

  it('CP-N0.1a: o resumo de violações para log não leva dieta, termo nem alérgeno', () => {
    const restrictions: Array<RecipeRestrictionViolation['restriction']> = [
      ...DIET_VALUES,
      LITE_NO_ICE_RESTRICTION,
      NO_ALCOHOL_RESTRICTION,
      ALCOHOL_LIMIT_RESTRICTION,
      ALLERGY_RESTRICTION,
    ];
    const violations: RecipeRestrictionViolation[] = restrictions.map((restriction, index) => ({
      restriction,
      term: `termo-secreto-${index}`,
      field: index % 2 === 0 ? 'ingredient' : 'step',
      index,
      ...(restriction === ALLERGY_RESTRICTION ? { allergen: 'peanut' } : {}),
    }));
    const summary = summarizeRestrictionViolations(violations);
    assert.deepEqual(summary, {
      restrictionCount: restrictions.length,
      kinds: ['diet', 'allergy', 'blender', 'alcohol'],
      fields: ['ingredient', 'step'],
    });
    const serialized = JSON.stringify(summary);
    for (const forbidden of [...DIET_VALUES, ...AGE_BANDS, 'termo-secreto', 'peanut', 'lite_no_ice', 'no_alcohol', 'alcohol_limit']) {
      assert.ok(!serialized.includes(forbidden), forbidden);
    }
  });
});
