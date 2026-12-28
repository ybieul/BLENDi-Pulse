// apps/api/src/services/supplementStackHistory.service.ts
// CP-N4.2 — Histórico do stack de suplementos: quando cada suplemento entrou
// e saiu. É o que deixa o Progresso não contar como "esquecido" um dia em que
// o suplemento ainda não estava no stack.
//
// Onde mora (decisão): no próprio User.
// • O período EM CURSO é o item do stack: `addedAt` (dia local de quando
//   entrou ou voltou a ficar ativo).
// • Os períodos ENCERRADOS (removido pelo DELETE, tirado da lista pelo PUT ou
//   pausado com isActive false) vão para `supplementStackHistory`
//   ({ supplementId, name, addedAt, removedAt }), no máximo
//   SUPPLEMENT_STACK_HISTORY_MAX (os mais novos). removedAt é exclusivo.
// Uma leitura do User traz tudo (nenhuma coleção nova, nenhuma consulta a
// mais no histórico) e a exclusão da conta já apaga junto com o documento.
//
// Item antigo, sem addedAt (migração preguiçosa, ensureStackAddedAt): o dia
// do PRIMEIRO SupplementLog dele; sem registro nenhum, HOJE. O item do stack
// não tem data de criação; usar a data da conta pintaria como "esquecido"
// cada dia desde o cadastro, e o suplemento pode ter entrado ontem. A data
// preenchida é gravada só nos itens que ainda não têm (arrayFilters com
// $exists: false): duas leituras ao mesmo tempo gravam o mesmo valor.

import { SUPPLEMENT_STACK_HISTORY_MAX, isLocalDate, type LocalDate, type SupplementStackPeriod } from '@blendi/shared';
import mongoose from 'mongoose';

import { SupplementLogModel } from '../models/SupplementLog';
import { UserModel, type IUserSupplement, type IUserSupplementPeriod } from '../models/User';

export interface StackState {
  supplementStack: IUserSupplement[];
  supplementStackHistory: IUserSupplementPeriod[];
}

/** Fecha um período; vazio (entrou e saiu no mesmo dia) não guarda nada. */
function closedPeriod(item: IUserSupplement, today: LocalDate): IUserSupplementPeriod[] {
  if (!item.addedAt || item.addedAt >= today) return [];
  return [{ supplementId: item.supplementId, name: item.name, addedAt: item.addedAt, removedAt: today }];
}

/**
 * O stack novo com `addedAt` e o histórico com os períodos que fecharam.
 * Pura. `previous` já deve ter passado por ensureStackAddedAt.
 *   • continua ativo → mantém addedAt;
 *   • entrou, ou voltou a ficar ativo → addedAt = hoje;
 *   • saiu da lista ou foi pausado → o período fecha hoje;
 *   • pausado continua pausado → sem addedAt (não está no stack).
 */
export function buildStackChange(
  previous: readonly IUserSupplement[],
  history: readonly IUserSupplementPeriod[],
  next: readonly IUserSupplement[],
  today: LocalDate
): StackState {
  const before = new Map(previous.map(item => [item.supplementId, item]));
  const closed: IUserSupplementPeriod[] = [];

  const supplementStack = next.map(item => {
    const { addedAt: _ignored, ...rest } = item;
    const old = before.get(item.supplementId);
    const wasActive = old?.isActive === true;
    if (!item.isActive) {
      if (old && wasActive) closed.push(...closedPeriod(old, today));
      return rest;
    }
    if (old && wasActive) return old.addedAt ? { ...rest, addedAt: old.addedAt } : rest;
    return { ...rest, addedAt: today };
  });

  const kept = new Set(next.map(item => item.supplementId));
  for (const old of previous) {
    if (!kept.has(old.supplementId) && old.isActive) closed.push(...closedPeriod(old, today));
  }

  return {
    supplementStack,
    supplementStackHistory: [...history, ...closed].slice(-SUPPLEMENT_STACK_HISTORY_MAX),
  };
}

function asLocalDate(value: string | undefined): LocalDate | null {
  return isLocalDate(value) ? value : null;
}

/** Períodos para supplementDaySeries: o stack atual (pela ordem) e depois os encerrados. */
export function stackPeriods(
  stack: readonly IUserSupplement[],
  history: readonly IUserSupplementPeriod[] = []
): SupplementStackPeriod[] {
  const current = [...stack]
    .sort((left, right) => left.order - right.order)
    .filter(item => item.isActive)
    .map(item => ({ supplementId: item.supplementId, name: item.name, from: asLocalDate(item.addedAt), to: null }));
  const ended = [...history].reverse().flatMap(period => {
    const from = asLocalDate(period.addedAt);
    const to = asLocalDate(period.removedAt);
    return from && to ? [{ supplementId: period.supplementId, name: period.name, from, to }] : [];
  });
  return [...current, ...ended];
}

/**
 * Migração preguiçosa: preenche (e grava) `addedAt` dos itens ATIVOS que não
 * têm. Uma consulta agregada para todos os que faltam; nenhuma quando nada
 * falta. Devolve o stack preenchido.
 */
export async function ensureStackAddedAt(
  userId: string | mongoose.Types.ObjectId,
  stack: readonly IUserSupplement[],
  today: LocalDate
): Promise<IUserSupplement[]> {
  const missing = stack.filter(item => item.isActive && !item.addedAt).map(item => item.supplementId);
  if (missing.length === 0) return [...stack];

  const objectId = userId instanceof mongoose.Types.ObjectId ? userId : new mongoose.Types.ObjectId(String(userId));
  const rows = await SupplementLogModel.aggregate<{ _id: string; first: string }>([
    { $match: { userId: objectId, supplementId: { $in: missing } } },
    { $group: { _id: '$supplementId', first: { $min: '$logDate' } } },
  ]);
  const firstLog = new Map(rows.map(row => [row._id, row.first]));
  const filled = new Map(missing.map(id => [id, firstLog.get(id) ?? today]));

  const set: Record<string, string> = {};
  const arrayFilters: Array<Record<string, unknown>> = [];
  missing.forEach((supplementId, index) => {
    const name = `s${index}`;
    set[`supplementStack.$[${name}].addedAt`] = filled.get(supplementId) ?? today;
    arrayFilters.push({ [`${name}.supplementId`]: supplementId, [`${name}.addedAt`]: { $exists: false } });
  });
  await UserModel.updateOne({ _id: objectId }, { $set: set }, { arrayFilters });

  return stack.map(item => {
    const addedAt = filled.get(item.supplementId);
    return addedAt ? { ...item, addedAt } : item;
  });
}
