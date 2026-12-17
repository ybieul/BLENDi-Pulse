// apps/mobile/src/features/diet/model/dietRevision.ts
// CP-N3.2 (D11, risco C2) — A revision que o app conhece depois do PRÓPRIO
// DELETE /diet-plan.
//
// O DELETE grava a versão desativada com revision R+1 (R = a da dieta
// apagada) e o GET seguinte dá 404, sem revision nenhuma. Sem guardar R+1, o
// próximo PUT iria sem baseRevision e regravaria calado uma dieta criada
// nesse meio tempo em outro aparelho. Regra do baseRevision do PUT:
//   • há dieta no servidor (GET 200)         → a revision dela;
//   • sem dieta, depois do próprio DELETE   → R+1 (guardado aqui);
//   • sem dieta e sem histórico conhecido   → 0 (primeira dieta da vida);
//   • a pessoa confirmou "Salvar por cima"  → sem baseRevision (overwrite).
//
// M2 (correções) — o R+1 fica GRAVADO no aparelho (MMKV), marcado com o id da
// conta: fechar o app entre desativar e cadastrar a dieta nova não pode cair
// no baseRevision 0 (409 → "Sua dieta mudou em outro aparelho", falso). É só
// um número e o id da conta — nada do conteúdo da dieta. Sai depois de um PUT
// que deu certo (a revision passa a vir da resposta — C3) e no fim de sessão
// (clearDietDeviceData, chamado por clearAccountDeviceData).
//
// CP-N3.3 (Tarefa 0) — o 404 dietPlan/not-found passou a trazer data.revision
// (a revision da última versão da conta). Ela é a fonte da verdade e cobre o
// que o R+1 não cobria: primeira dieta depois de um DELETE feito em OUTRO
// aparelho, ou app reinstalado. Toda vez que o GET da ativa dá 404 com
// revision, ela vai para a MESMA chave (rememberServerDietRevision). O R+1 do
// próprio DELETE continua: vale offline logo depois de desativar (sem GET) e
// quando o DELETE ficou sem resposta; o próximo 404 com revision o corrige.

import { createAppStorage } from '../../../config/storage';

/** Primeira dieta: nenhuma versão no servidor conta como revision 0. */
export const FIRST_DIET_BASE_REVISION = 0;

const DIET_REVISION_STORAGE_NAMESPACE = 'blendi-pulse';
const DIET_REVISION_STORAGE_KEY = 'diet_known_revision_after_delete';

const storage = createAppStorage(DIET_REVISION_STORAGE_NAMESPACE);

interface StoredRevision {
  userId: string;
  revision: number;
}

function isValidRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function readStored(): StoredRevision | null {
  try {
    const raw = storage.getString(DIET_REVISION_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const record = parsed as Partial<StoredRevision> | null;
    if (!record || typeof record.userId !== 'string' || record.userId.length === 0 || !isValidRevision(record.revision)) {
      return null;
    }
    return { userId: record.userId, revision: record.revision };
  } catch {
    // Falha de leitura já vai para o monitoramento (createAppStorage); sem o
    // número, o pior caso é a pergunta de "Salvar por cima" (D11).
    return null;
  }
}

/**
 * Depois do 204 do próprio DELETE: guarda R+1 (R = revision da dieta apagada)
 * para a conta `userId`. Sem conta conhecida, não grava nada.
 */
export function rememberDeletedDietRevision(userId: string | null | undefined, deletedRevision: number): void {
  if (!userId || !isValidRevision(deletedRevision)) {
    clearKnownDietRevision();
    return;
  }
  try {
    storage.set(DIET_REVISION_STORAGE_KEY, JSON.stringify({ userId, revision: deletedRevision + 1 } satisfies StoredRevision));
  } catch {
    // Melhor esforço (ver readStored).
  }
}

/**
 * CP-N3.3 — O servidor disse (404 com data.revision) que a conta não tem
 * dieta ativa e que a última versão tem esta revision: é o baseRevision do
 * próximo PUT. Sem conta ou valor inválido, não mexe no que está guardado.
 */
export function rememberServerDietRevision(userId: string | null | undefined, revision: number | null): void {
  if (!userId || revision === null || !isValidRevision(revision)) return;
  try {
    storage.set(DIET_REVISION_STORAGE_KEY, JSON.stringify({ userId, revision } satisfies StoredRevision));
  } catch {
    // Melhor esforço (ver readStored).
  }
}

/** R+1 (ou a revision do 404 — CP-N3.3) guardada para ESTA conta (outra conta ou nada guardado → null). */
export function getKnownRevisionAfterDelete(userId: string | null | undefined): number | null {
  if (!userId) return null;
  const stored = readStored();
  return stored && stored.userId === userId ? stored.revision : null;
}

/** Um PUT deu certo (a revision passa a vir da resposta — C3) ou a sessão acabou. */
export function clearKnownDietRevision(): void {
  try {
    storage.delete(DIET_REVISION_STORAGE_KEY);
  } catch {
    // Melhor esforço (ver readStored).
  }
}

/**
 * baseRevision do próximo PUT (D11). `serverRevision` = revision da dieta de
 * onde o rascunho partiu (null = sem dieta).
 */
export function resolveDietBaseRevision(serverRevision: number | null, knownAfterDelete: number | null): number {
  if (serverRevision !== null) return serverRevision;
  if (knownAfterDelete !== null) return knownAfterDelete;
  return FIRST_DIET_BASE_REVISION;
}
