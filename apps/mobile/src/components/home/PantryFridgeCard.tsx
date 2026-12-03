// apps/mobile/src/components/home/PantryFridgeCard.tsx
// CP-D2 — Card "O que tem na sua geladeira?" da Home: convida a fotografar a
// geladeira e abre a aba do Pantry Scanner no Pulse AI.
//
// Plano grátis: scans restantes no ciclo (usePantryScanStatus: GET /users/me
// ou a última leitura da sessão; limite da fonte única planLimits). Sem
// scans, convida ao Pro como o Pantry faz (sem limite mensal); o botão
// continua abrindo o Pantry, que ainda oferece a prévia do ciclo. Pro: sem
// contador. Saldo ainda desconhecido: sem contador (nunca um número chutado).
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { borderRadius, fontSizes, fonts, fontWeights, spacing } from '@blendi/shared';

import { AuthButton } from '../ui/AuthButton';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';

const ICON_BOX_SIZE = 44;

export interface PantryFridgeCardProps {
  isPro: boolean;
  /** Scans restantes no ciclo (grátis); null = desconhecido ou Pro. */
  scansRemaining: number | null;
  onOpenPantry: () => void;
  onUpgrade: () => void;
}

export function PantryFridgeCard({ isPro, scansRemaining, onOpenPantry, onUpgrade }: PantryFridgeCardProps) {
  const colors = useColors();
  const { t } = useAppTranslation();

  const showCounter = !isPro && scansRemaining !== null;
  const isOutOfScans = showCounter && scansRemaining === 0;

  const styles = StyleSheet.create({
    card: {
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.overlay.plum[10],
      backgroundColor: colors.overlay.plum[7],
      padding: spacing.xl,
      gap: spacing.md,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
    },
    iconBox: {
      width: ICON_BOX_SIZE,
      height: ICON_BOX_SIZE,
      borderRadius: borderRadius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.overlay.pulse[22],
    },
    texts: {
      flex: 1,
      gap: spacing.xs,
    },
    title: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.bold,
    },
    body: {
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      lineHeight: 18,
    },
    counter: {
      color: colors.brand.pulse,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      fontWeight: fontWeights.medium,
    },
    proInvite: {
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      lineHeight: 16,
    },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    upgradeLink: {
      minHeight: 44,
      justifyContent: 'center',
    },
    upgradeLabel: {
      color: colors.brand.pulse,
      fontFamily: fonts.body,
      fontSize: 13,
      fontWeight: fontWeights.medium,
    },
    ctaButton: {
      height: 36,
      paddingHorizontal: spacing.lg,
      minWidth: 132,
    },
    ctaLabel: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: 13,
      fontWeight: fontWeights.medium,
    },
  });

  return (
    <View style={styles.card} testID="home-pantry-card">
      <View style={styles.headerRow}>
        <View style={styles.iconBox} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Ionicons name="camera-outline" size={22} color={colors.brand.pulse} />
        </View>
        <View style={styles.texts}>
          <Text style={styles.title} accessibilityRole="header">{t('home.pantryCard.title')}</Text>
          <Text style={styles.body}>{t('home.pantryCard.body')}</Text>
        </View>
      </View>

      {showCounter && !isOutOfScans ? (
        <Text style={styles.counter} testID="home-pantry-card-counter">
          {t('home.pantryCard.scansLeft', { count: scansRemaining })}
        </Text>
      ) : null}

      {isOutOfScans ? (
        <Text style={styles.proInvite} testID="home-pantry-card-pro-invite">
          {t('home.pantryCard.noScansLeft')}
        </Text>
      ) : null}

      <View style={styles.footer}>
        {isOutOfScans ? (
          <Pressable accessibilityRole="button" onPress={onUpgrade} style={styles.upgradeLink} hitSlop={6}>
            <Text style={styles.upgradeLabel}>{t('home.pantryCard.upgrade')}</Text>
          </Pressable>
        ) : (
          <View />
        )}
        <AuthButton
          fullWidth={false}
          onPress={onOpenPantry}
          style={styles.ctaButton}
          accessibilityLabel={t('home.pantryCard.cta')}
        >
          <Text style={styles.ctaLabel}>{t('home.pantryCard.cta')}</Text>
        </AuthButton>
      </View>
    </View>
  );
}
