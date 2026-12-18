// apps/api/src/utils/accountDefaults.utils.ts
//
// Valores-placeholder aplicados SÓ na criação da conta (POST /auth/register
// e POST /auth/google/callback, Caso 3 — primeiro acesso via Google).
//
// birthDate/biologicalSex/weightGoal/activityLevel são obrigatórios no
// modelo (User.ts) desde a correção de BMR/TDEE real (ver cp-a-macros.md),
// mas o app mobile ainda não tem nenhuma tela que colete esses 4 dados do
// usuário — isso quebrava literalmente a criação de conta nos dois
// caminhos, porque UserModel.create() sempre falhava com ValidationError
// por campo obrigatório ausente (achado 1 do CP-A, Tarefa 6, "Desvio 2":
// aceito e documentado como pendência na época, nunca corrigido até agora).
//
// Estes valores só destravam a criação da conta — são sobrescritos pelo
// primeiro PATCH /users/me real que trouxer os dados verdadeiros do usuário
// (a tela de onboarding/perfil que os coletaria é outro CP, ainda não
// construído). biologicalSex='male' e idade 30 (via birthDate) reproduzem
// deliberadamente a MESMA suposição que o próprio sistema já fazia,
// hardcoded dentro da fórmula, antes de toda esta linha de correção (ver
// diagnostico-macros.md: "idade sempre 30, sexo sempre a constante
// masculina") — não é um viés novo introduzido aqui, é o mesmo placeholder
// histórico, agora um dado explícito no documento em vez de uma constante
// escondida dentro do cálculo.
import { ACCOUNT_PLACEHOLDER_AGE_YEARS, resolveDailyTargets } from '@blendi/shared';
import { subYears } from 'date-fns';

import type { ActivityLevel, BiologicalSex, UserGoal, WeightGoal } from '../models/User';
import { resolveAccountCreationWeightGoal } from './weightLossGoal.utils';

export interface AccountCreationBodyProfileDefaults {
  weightGoal: WeightGoal;
  biologicalSex: BiologicalSex;
  activityLevel: ActivityLevel;
  birthDate: Date;
}

/**
 * CP-N1.3 — Gordura e carboidrato gravados na criação da conta, pela função
 * única (resolveDailyTargets). Antes o carbo vinha do default 200 do schema
 * do User, que não tinha relação com as calorias da pessoa.
 */
export function getAccountCreationMacroTargets(
  dailyCalorieTarget: number,
  dailyProteinTarget: number
): { dailyFatTarget: number; dailyCarbTarget: number } {
  const targets = resolveDailyTargets({ dailyCalorieTarget, dailyProteinTarget });
  return { dailyFatTarget: targets.fat, dailyCarbTarget: targets.carbs };
}

const WEIGHT_GOAL_PLACEHOLDER: WeightGoal = 'maintain';

// `goal` (CP-1.1.9): uma conta criada já com WeightLoss nasce com weightGoal
// 'lose' em vez do placeholder 'maintain' — WeightLoss nunca existe sem 'lose'.
export function getAccountCreationBodyProfileDefaults(goal?: UserGoal): AccountCreationBodyProfileDefaults {
  return {
    weightGoal: goal ? resolveAccountCreationWeightGoal(goal, WEIGHT_GOAL_PLACEHOLDER) : WEIGHT_GOAL_PLACEHOLDER,
    biologicalSex: 'male',
    activityLevel: 'moderatelyActive',
    // CP-N3.4 (C7): a idade do placeholder vem do shared (nunca vale como data real).
    birthDate: subYears(new Date(), ACCOUNT_PLACEHOLDER_AGE_YEARS),
  };
}
