// CP-R2 (R4) — Plano e avisos do Perfil:
// • UpgradeHero (grátis, logo depois de Conquistas): o cartão de upgrade de
//   antes num hero, com os mesmos 3 benefícios, o preço (loja ou o padrão),
//   o botão para o paywall e "Restaurar" (âncora me.plan);
// • ProfileNotices: "completar perfil" (abre a tela) e o convite de alergia
//   (cadastrar ou fechar), no aviso do kit.
// Só desenham: textos e ações chegam prontos.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fontSizes, fontWeights, fonts, opacities, sizes, spacing, surface } from '@blendi/shared';

import { useColors } from '../../../hooks/useColors';
import { AppIcon, CompactButton, NoticeCard, Overline, PrimaryButton, SurfaceHero } from '../../../components/surface';
import { TutorialAnchor } from '../../tutorial/TutorialAnchor';

export interface UpgradeHeroProps {
  overline: string;
  title: string;
  benefits: readonly string[];
  price: string;
  ctaLabel: string;
  onUpgrade: () => void;
  restoreLabel: string;
  onRestore: () => void;
  restoreDisabled: boolean;
}

export function UpgradeHero({ overline, title, benefits, price, ctaLabel, onUpgrade, restoreLabel, onRestore, restoreDisabled }: UpgradeHeroProps) {
  const palette = useColors().surface;
  return (
    <TutorialAnchor id="me.plan">
      <SurfaceHero size="md" testID="me-upgrade">
        <Overline>{overline}</Overline>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.heroText }]}>
          {title}
        </Text>
        <View style={styles.benefits}>
          {benefits.map(benefit => (
            <View key={benefit} style={styles.benefit}>
              <AppIcon name="checkCircle" size={sizes.iconSm} color={palette.heroGoalReached} />
              <Text style={[styles.benefitText, { color: palette.heroText }]}>{benefit}</Text>
            </View>
          ))}
        </View>
        <Text style={[styles.price, { color: palette.heroTextSecondary }]}>{price}</Text>
        <PrimaryButton label={ctaLabel} onPress={onUpgrade} testID="me-upgrade-button" />
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: restoreDisabled }}
          disabled={restoreDisabled}
          onPress={onRestore}
          style={({ pressed }) => [styles.restore, (pressed || restoreDisabled) && { opacity: restoreDisabled ? opacities.disabled : opacities.pressed }]}
          testID="me-restore"
        >
          <Text style={[styles.restoreText, { color: palette.heroText }]}>{restoreLabel}</Text>
        </Pressable>
      </SurfaceHero>
    </TutorialAnchor>
  );
}

export interface ProfileNoticesProps {
  completeProfile?: { title: string; description: string; onPress: () => void };
  allergyInvite?: {
    title: string;
    body: string;
    ctaLabel: string;
    dismissLabel: string;
    onCta: () => void;
    onDismiss: () => void;
  };
}

export function ProfileNotices({ completeProfile, allergyInvite }: ProfileNoticesProps) {
  if (!completeProfile && !allergyInvite) return null;
  return (
    <View style={styles.notices}>
      {completeProfile ? (
        <NoticeCard
          tone="warning"
          icon="alert"
          title={completeProfile.title}
          description={completeProfile.description}
          onPress={completeProfile.onPress}
          testID="me-complete-profile"
        />
      ) : null}
      {allergyInvite ? (
        <NoticeCard
          tone="warning"
          icon="allergy"
          title={allergyInvite.title}
          description={allergyInvite.body}
          dismiss={{ onPress: allergyInvite.onDismiss, accessibilityLabel: allergyInvite.dismissLabel, testID: 'allergy-invite-dismiss' }}
          action={<CompactButton label={allergyInvite.ctaLabel} onPress={allergyInvite.onCta} testID="allergy-invite-cta" />}
          testID="allergy-invite"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: fonts.display,
    fontSize: surface.type.sectionTitle,
    lineHeight: surface.type.sectionTitleLineHeight,
    fontWeight: fontWeights.bold,
  },
  benefits: { gap: spacing.md },
  benefit: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  benefitText: { flex: 1, fontFamily: fonts.body, fontSize: fontSizes.sm },
  price: { fontFamily: fonts.body, fontSize: fontSizes.sm },
  restore: { alignSelf: 'center', minHeight: sizes.touchTarget, justifyContent: 'center', paddingHorizontal: spacing.lg },
  restoreText: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  notices: { gap: spacing.lg },
});
