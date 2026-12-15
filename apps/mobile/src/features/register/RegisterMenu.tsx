// CP-N2.2 — Opções do Painel "+ Registrar": só o que já existe, todas do mesmo
// tamanho e sem destaque, nesta ordem.
//
// Próximas opções entram NESTA lista, junto com a função pronta (nada de "em
// breve"): bloco 3 — refeição da dieta, Meus alimentos e refeições salvas;
// bloco 5 — foto do prato e descrever com IA.

import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { QUICK_WATER_GLASS_ML, borderRadius, fontSizes, fonts, fontWeights, spacing } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useUnits } from '../../hooks/useUnits';
import { useAuthStore } from '../../store/auth.store';
import { getBlendShakeText } from '../../utils/blenderOwnership.utils';

const ROW_MIN_HEIGHT = 72;

interface RegisterOption {
  id: 'quick' | 'water' | 'blend';
  icon: ComponentProps<typeof Ionicons>['name'];
  title: string;
  subtitle: string;
  onPress: () => void;
}

export interface RegisterMenuProps {
  onSelectQuick: () => void;
  onSelectWater: () => void;
  onSelectBlend: () => void;
}

export function RegisterMenu({ onSelectQuick, onSelectWater, onSelectBlend }: RegisterMenuProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { displayVolume } = useUnits();
  const user = useAuthStore(state => state.user);

  const shake = getBlendShakeText(user);
  const options: RegisterOption[] = [
    {
      id: 'quick',
      icon: 'create-outline',
      title: t('register.quick.title'),
      subtitle: t('register.quick.subtitle'),
      onPress: onSelectQuick,
    },
    {
      id: 'water',
      icon: 'water-outline',
      title: t('register.water.title'),
      subtitle: t('register.water.subtitle', { glass: displayVolume(QUICK_WATER_GLASS_ML) }),
      onPress: onSelectWater,
    },
    {
      id: 'blend',
      icon: 'flash-outline',
      title: t('register.blend.title'),
      subtitle: shake.key === 'register.blend.generic' ? t(shake.key) : t(shake.key, { model: t(shake.modelKey) }),
      onPress: onSelectBlend,
    },
  ];

  const styles = StyleSheet.create({
    list: { gap: spacing.lg },
    row: {
      minHeight: ROW_MIN_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xl,
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.lg,
      borderRadius: borderRadius.lg,
      borderWidth: 1,
      borderColor: colors.overlay.plum[12],
      backgroundColor: colors.overlay.plum[5],
    },
    texts: { flex: 1, gap: spacing.xs },
    title: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.bold,
    },
    subtitle: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
  });

  return (
    <View style={styles.list}>
      {options.map(option => (
        <Pressable
          key={option.id}
          testID={`register-option-${option.id}`}
          accessibilityRole="button"
          accessibilityLabel={`${option.title}. ${option.subtitle}`}
          onPress={option.onPress}
          style={styles.row}
        >
          <Ionicons name={option.icon} size={22} color={colors.brand.pulse} />
          <View style={styles.texts}>
            <Text style={styles.title}>{option.title}</Text>
            <Text style={styles.subtitle}>{option.subtitle}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.text.secondary} />
        </Pressable>
      ))}
    </View>
  );
}
