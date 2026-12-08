// apps/api/src/utils/transaction.utils.ts
// CP-N1.2 — Roda `work` numa transação do MongoDB (session.withTransaction,
// o mesmo padrão já usado em controllers/user.controller.ts e que funciona no
// Atlas). O withTransaction pode repetir `work` em erro transitório
// (WriteConflict): `work` precisa recomeçar do zero a cada chamada e não
// pode ter efeito fora do banco. Devolve o valor da ÚLTIMA execução (a que
// confirmou). Erros que não são transitórios (ex.: chave duplicada) saem
// daqui como vieram.

import mongoose, { type ClientSession } from 'mongoose';

export async function runInTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.connection.startSession();
  try {
    let result: { value: T } | undefined;
    await session.withTransaction(async () => {
      result = undefined;
      result = { value: await work(session) };
    });
    if (!result) throw new Error('runInTransaction: transaction finished without a result');
    return result.value;
  } finally {
    await session.endSession();
  }
}
