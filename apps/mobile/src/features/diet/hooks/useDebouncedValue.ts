// apps/mobile/src/features/diet/hooks/useDebouncedValue.ts
// CP-N3.2 — Valor atrasado (busca do FoodPicker/Meus alimentos): a digitação
// contínua não dispara uma busca por letra. Padrão: DIET_SEARCH_DEBOUNCE_MS.

import { useEffect, useState } from 'react';
import { DIET_SEARCH_DEBOUNCE_MS } from '@blendi/shared';

export function useDebouncedValue<T>(value: T, delayMs: number = DIET_SEARCH_DEBOUNCE_MS): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
