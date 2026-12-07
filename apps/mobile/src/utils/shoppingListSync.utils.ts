import type { ShoppingListDetail } from '@blendi/shared';

import { createAppStorage } from '../config/storage';

const SHOPPING_LIST_SYNC_STORAGE_ID = 'blendi-pulse';
const SHOPPING_LISTS_DIRTY_STORAGE_KEY = 'shopping_lists_dirty';

const shoppingListSyncStorage = createAppStorage(SHOPPING_LIST_SYNC_STORAGE_ID);

type DirtyShoppingListsMap = Record<string, boolean>;

function sanitizeDirtyShoppingListsMap(value: unknown): DirtyShoppingListsMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, boolean] => typeof entry[0] === 'string' && typeof entry[1] === 'boolean',
    ),
  );
}

function readDirtyShoppingListsMap(): DirtyShoppingListsMap {
  const serializedDirtyFlags = shoppingListSyncStorage.getString(SHOPPING_LISTS_DIRTY_STORAGE_KEY);

  if (!serializedDirtyFlags) {
    return {};
  }

  try {
    const parsed: unknown = JSON.parse(serializedDirtyFlags);
    return sanitizeDirtyShoppingListsMap(parsed);
  } catch {
    return {};
  }
}

function persistDirtyShoppingListsMap(dirtyFlags: DirtyShoppingListsMap): void {
  if (Object.keys(dirtyFlags).length === 0) {
    shoppingListSyncStorage.delete(SHOPPING_LISTS_DIRTY_STORAGE_KEY);
    return;
  }

  shoppingListSyncStorage.set(
    SHOPPING_LISTS_DIRTY_STORAGE_KEY,
    JSON.stringify(dirtyFlags),
  );
}

export function markListDirty(listId: string): void {
  const dirtyFlags = readDirtyShoppingListsMap();

  persistDirtyShoppingListsMap({
    ...dirtyFlags,
    [listId]: true,
  });
}

export function markListClean(listId: string): void {
  const dirtyFlags = readDirtyShoppingListsMap();

  persistDirtyShoppingListsMap({
    ...dirtyFlags,
    [listId]: false,
  });
}

export function getDirtyLists(): string[] {
  return Object.entries(readDirtyShoppingListsMap())
    .filter(([, isDirty]) => isDirty)
    .map(([listId]) => listId);
}

export function clearAllDirtyFlags(): void {
  shoppingListSyncStorage.delete(SHOPPING_LISTS_DIRTY_STORAGE_KEY);
}

// ─── CP-N0.3b — Edições não enviadas guardadas por conta no logout ───────────
// A edição offline mora no cache do React Query (shoppingListDetail), que o
// logout apaga. Antes de apagar, as listas sujas vão para uma chave da conta
// e voltam (cache + marca de suja) quando a MESMA conta entrar de novo.

const PENDING_EDITS_KEY_PREFIX = 'shopping_lists_pending:';

type PendingShoppingListEdits = Record<string, ShoppingListDetail>;

function pendingEditsKey(userId: string): string {
  return `${PENDING_EDITS_KEY_PREFIX}${userId}`;
}

function isShoppingListDetail(value: unknown): value is ShoppingListDetail {
  return !!value && typeof value === 'object' && Array.isArray((value as { items?: unknown }).items);
}

function readPendingEdits(userId: string): PendingShoppingListEdits {
  const serialized = shoppingListSyncStorage.getString(pendingEditsKey(userId));
  if (!serialized) return {};
  try {
    const parsed: unknown = JSON.parse(serialized);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, ShoppingListDetail] => isShoppingListDetail(entry[1])),
    );
  } catch {
    return {};
  }
}

/**
 * Logout: guarda no nome de `userId` as listas sujas cuja edição está no
 * cache (`readDetail`) e limpa as marcas. Chamar ANTES de apagar o cache.
 */
export function stashDirtyShoppingListsForUser(
  userId: string,
  readDetail: (listId: string) => ShoppingListDetail | undefined,
): void {
  const stashed = readPendingEdits(userId);
  for (const listId of getDirtyLists()) {
    const detail = readDetail(listId);
    if (isShoppingListDetail(detail)) stashed[listId] = detail;
  }
  clearAllDirtyFlags();
  if (Object.keys(stashed).length === 0) return;
  shoppingListSyncStorage.set(pendingEditsKey(userId), JSON.stringify(stashed));
}

/**
 * Login de `userId`: devolve as edições guardadas no logout dela (o chamador
 * põe cada uma no cache) e marca as listas como sujas para o envio.
 */
export function takeStashedShoppingListsForUser(userId: string): Array<{ listId: string; detail: ShoppingListDetail }> {
  const stashed = readPendingEdits(userId);
  shoppingListSyncStorage.delete(pendingEditsKey(userId));
  const entries = Object.entries(stashed).map(([listId, detail]) => ({ listId, detail }));
  for (const { listId } of entries) markListDirty(listId);
  return entries;
}

/** Exclusão da conta: descarta as edições guardadas e as marcas. */
export function discardShoppingListsForUser(userId: string): void {
  clearAllDirtyFlags();
  shoppingListSyncStorage.delete(pendingEditsKey(userId));
}
