// apps/mobile/src/features/targets/hooks/useTargetsState.ts
// CP-N3.4 — Estado das metas (GET /users/me/targets) na chave própria
// ['targets'] (QUERY_KEYS.targets). Só memória: sem rede, a tela Metas fica no
// que já sabe e não deixa trocar o modo (A12).

import { useQuery } from '@tanstack/react-query';
import type { TargetsStateResponse } from '@blendi/shared';

import { CACHE_CONFIG, QUERY_KEYS } from '../../../config/cache.config';
import { getTargetsState } from '../api/targets.service';

export function useTargetsState(options: { enabled?: boolean } = {}) {
  return useQuery<TargetsStateResponse, Error, TargetsStateResponse, typeof QUERY_KEYS.targets>({
    queryKey: QUERY_KEYS.targets,
    queryFn: getTargetsState,
    staleTime: CACHE_CONFIG.TARGETS_TTL,
    retry: 1,
    enabled: options.enabled ?? true,
  });
}
