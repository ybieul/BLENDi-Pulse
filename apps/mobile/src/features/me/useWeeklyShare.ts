// CP-R2 (decisão 3) — Compartilhar a semana (cartão de imagem), tirado do
// MeScreen sem mudança: só aparece com 7 dias de conta (pelo fuso da conta),
// busca blends e suplementos dos 7 dias (cache do React Query) e gera o
// cartão depois de montado.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { CACHE_CONFIG, QUERY_KEYS } from '../../config/cache.config';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useToday } from '../../hooks/useToday';
import type { WeeklyShareCardHandle } from '../../components/shareCards/WeeklyShareCard';
import { getBlendHistory, type BlendHistoryData } from '../../services/blendLog.service';
import { getSupplementHistory, type SupplementHistoryData } from '../../services/supplementLog.service';
import { buildHistoryRange } from '../../utils/historyRange.utils';
import { generateAndShare } from '../../utils/shareCard.utils';
import { showToast } from '../../utils/toast.utils';
import { getLocalDateKey } from './meProfile';

const WEEK_DAYS = 7;
const WEEKLY_SHARE_DELAY = 240;
const PERCENT = 100;
const DATE_KEY_LENGTH = 10;

export interface WeeklySharePayload {
  weekStart: string;
  weekEnd: string;
  totalBlends: number;
  averageDailyProtein: number;
  currentStreak: number;
  supplementAdherenceRate: number;
}

export function useWeeklyShare(createdAt: string, timezone: string, currentStreak: number) {
  const { t } = useAppTranslation();
  const queryClient = useQueryClient();
  const [isLoading, setIsLoading] = useState(false);
  const [pending, setPending] = useState<WeeklySharePayload | null>(null);
  const cardRef = useRef<WeeklyShareCardHandle | null>(null);

  // CP-N2.1 — a janela de 7 dias sai de hoje (useToday) e vira na meia-noite.
  const today = useToday();
  const range = useMemo(() => buildHistoryRange(WEEK_DAYS, today), [today]);
  const canShare = useMemo(() => {
    if (!createdAt) return false;
    // CP-N2.1: `from` já é o dia local; convertê-lo de novo voltava um dia nos fusos negativos.
    return getLocalDateKey(createdAt, timezone) <= range.from.slice(0, DATE_KEY_LENGTH);
  }, [createdAt, timezone, range.from]);
  const blendKey = useMemo(() => [...QUERY_KEYS.blendHistory, today, WEEK_DAYS] as const, [today]);
  const supplementKey = useMemo(() => [...QUERY_KEYS.supplementHistory, today, WEEK_DAYS] as const, [today]);

  useEffect(() => {
    if (!pending) return undefined;
    const timeoutId = setTimeout(() => {
      void (async () => {
        await generateAndShare(cardRef);
        setPending(null);
        setIsLoading(false);
      })();
    }, WEEKLY_SHARE_DELAY);
    return () => clearTimeout(timeoutId);
  }, [pending]);

  const share = useCallback(async () => {
    if (!canShare || isLoading) return;
    setIsLoading(true);
    try {
      const [blendHistory, supplementHistory] = await Promise.all([
        queryClient.ensureQueryData<BlendHistoryData>({
          queryKey: blendKey,
          queryFn: () => getBlendHistory(range.from, range.to, 1, WEEK_DAYS),
          staleTime: CACHE_CONFIG.BLEND_HISTORY_TTL,
          retry: 1,
        }),
        queryClient.ensureQueryData<SupplementHistoryData>({
          queryKey: supplementKey,
          queryFn: () => getSupplementHistory(range.from, range.to),
          staleTime: CACHE_CONFIG.BLEND_HISTORY_TTL,
          retry: 1,
        }),
      ]);
      setPending({
        weekStart: range.from,
        weekEnd: range.to,
        totalBlends: blendHistory.summary.blendCount,
        averageDailyProtein: blendHistory.summary.averageDailyProtein,
        currentStreak,
        supplementAdherenceRate: supplementHistory.summary.averageAdherence * PERCENT,
      });
    } catch {
      setIsLoading(false);
      showToast({ message: t('me.weeklyShare.error'), tone: 'error' });
    }
  }, [blendKey, canShare, currentStreak, isLoading, queryClient, range.from, range.to, supplementKey, t]);

  return { canShare, isLoading, share, pending, cardRef };
}
