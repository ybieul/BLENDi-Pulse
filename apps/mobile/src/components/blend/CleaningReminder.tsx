// CP-R2 — Lembrete de limpeza no kit (NoticeCard âmbar com "Limpo ✓").
// Mesma regra (7 dias), a mesma animação e o mesmo sumiço automático.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';
import type { BlendiOwnership } from '@blendi/shared';
import { surface } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { CompactButton, NoticeCard } from '../surface';
import { markCleaned } from '../../services/user.service';
import { useAuthStore } from '../../store/auth.store';
import { resolveBlenderTextKey } from '../../utils/blenderText.utils';

const MOTION = surface.motion;
const REMINDER_AUTO_DISMISS_MS = 5000;
const REMINDER_STALE_DAYS = 7;

interface CleaningReminderStoreSnapshot {
  user?: {
    lastCleanedAt?: unknown;
    blendiOwnership?: BlendiOwnership;
  } | null;
  updateUserProfile: (updates: { lastCleanedAt?: string | null }) => void;
}

export interface CleaningReminderProps {
  visible: boolean;
}

function normalizeLastCleanedAt(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function shouldShowReminder(lastCleanedAt?: string | null): boolean {
  if (!lastCleanedAt) {
    return true;
  }

  const cleanedAt = new Date(lastCleanedAt);
  const now = new Date();
  const staleAt = new Date(cleanedAt.getTime() + REMINDER_STALE_DAYS * 24 * 60 * 60 * 1000);

  return staleAt.getTime() <= now.getTime();
}

export function CleaningReminder({ visible }: CleaningReminderProps) {
  const palette = useColors().surface;
  const { t } = useAppTranslation();
  const authState = useAuthStore.getState() as CleaningReminderStoreSnapshot;
  const lastCleanedAt = normalizeLastCleanedAt(authState.user?.lastCleanedAt);
  const updateUserProfile = useAuthStore.getState().updateUserProfile;

  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(MOTION.reminderDistance)).current;

  const [isRendered, setIsRendered] = useState(false);

  const isEligible = useMemo(
    () => visible && shouldShowReminder(lastCleanedAt),
    [lastCleanedAt, visible]
  );

  useEffect(() => {
    if (!isEligible) {
      const exitAnimation = Animated.parallel([
        Animated.timing(opacity, {
          toValue: 0,
          duration: MOTION.reminderExitMs,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: MOTION.reminderDistance,
          duration: MOTION.reminderExitMs,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
      ]);

      exitAnimation.start(({ finished }) => {
        if (finished) {
          setIsRendered(false);
        }
      });

      return () => {
        exitAnimation.stop();
      };
    }

    setIsRendered(true);
    opacity.setValue(0);
    translateY.setValue(MOTION.reminderDistance);

    const entryAnimation = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: MOTION.reminderEntryMs,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: MOTION.reminderEntryMs,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);

    entryAnimation.start();

    const timeoutId = setTimeout(() => {
      Animated.timing(opacity, {
        toValue: 0,
        duration: MOTION.reminderFadeMs,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setIsRendered(false);
        }
      });
    }, REMINDER_AUTO_DISMISS_MS);

    return () => {
      clearTimeout(timeoutId);
      entryAnimation.stop();
      opacity.stopAnimation();
      translateY.stopAnimation();
    };
  }, [isEligible, opacity, translateY]);

  const handleMarkCleaned = async () => {
    try {
      const nextLastCleanedAt = await markCleaned();
      updateUserProfile({ lastCleanedAt: nextLastCleanedAt });

      Animated.timing(opacity, {
        toValue: 0,
        duration: MOTION.reminderFadeMs,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setIsRendered(false);
        }
      });
    } catch {
      return;
    }
  };

  if (!isRendered) {
    return null;
  }

  return (
    <Animated.View style={{ opacity, transform: [{ translateY }] }} testID="blend-cleaning-reminder">
      <NoticeCard
        tone="warning"
        icon="pulseAi"
        title={t(resolveBlenderTextKey('blend.cleanReminder', authState.user?.blendiOwnership))}
        action={
          <CompactButton
            label={t('blend.markCleaned')}
            variant="tone"
            tone={palette.tones.amber}
            onPress={() => {
              void handleMarkCleaned();
            }}
            testID="blend-mark-cleaned"
          />
        }
      />
    </Animated.View>
  );
}
