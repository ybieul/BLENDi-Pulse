// CP-N3.3 (S15) — Banco em memória para os testes de marcar refeição da
// dieta, do dia da dieta, de registrar alimento/refeição salva e da cópia com
// vínculo: junta os dois fakes que já existiam.
//
// • nutritionTestFakes: FoodLog (com o índice único parcial da marcação),
//   DailyTarget, User do streak/XP, XPLog, ActivityDay…
// • dietTestFakes: UserFood, SavedMeal, DietPlan (validação real e índices
//   lidos do schema).
// Os dois trocam UserModel.findById e mongoose.connection.startSession: aqui
// a lista de usuários é UMA só (a do fake da nutrição) e a transação aninha
// as duas (o desfazer de cada fake vale junto). Não é código de produção.
import { mock } from 'node:test';

import mongoose from 'mongoose';

import { installDietFakes, type DietFakeDb } from './dietTestFakes';
import { installNutritionFakes, type FakeDb } from './nutritionTestFakes';

export interface DietMarkingFakeDb {
  nutrition: FakeDb;
  diet: DietFakeDb;
  reset(): void;
}

type FakeSession = { withTransaction(work: () => Promise<unknown>): Promise<void>; endSession(): Promise<void> };
type StartSession = () => Promise<FakeSession>;

/** Instala os dois fakes (uma vez por arquivo de teste, no before). */
export function installDietMarkingFakes(): DietMarkingFakeDb {
  const nutrition = installNutritionFakes();
  const nutritionStart = mongoose.connection.startSession as unknown as StartSession;
  const diet = installDietFakes();
  const dietStart = mongoose.connection.startSession as unknown as StartSession;

  // Uma lista de usuários só: o findById do fake da dieta (o último instalado)
  // lê `diet.users`, que passa a ser a mesma lista do fake da nutrição.
  diet.users = nutrition.users;

  mock.method(mongoose.connection, 'startSession', async () => {
    const outer = await nutritionStart.call(mongoose.connection);
    const inner = await dietStart.call(mongoose.connection);
    return {
      withTransaction: (work: () => Promise<unknown>) => outer.withTransaction(() => inner.withTransaction(work)),
      async endSession() {},
    };
  });

  return {
    nutrition,
    diet,
    reset() {
      nutrition.reset();
      diet.reset();
    },
  };
}
