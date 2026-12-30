// CP-R3 — Paywall no layout e nos textos do mockup (decisão 5): topo em
// degradê com o brilho âmbar, selo "PULSE PRO", título e subtítulo, as 6
// vantagens com ✓, dois cartões de plano (anual marcado de início, com o selo
// de economia), "Assinar o Pulse Pro" e "Restaurar compra · Termos ·
// Privacidade". Preço (da loja ou o reserva em USD), equivalente por mês,
// economia, compra, restauração, links legais, paywall_viewed {trigger} e o
// fechar: iguais. O fechar agora tem nome para o leitor de tela.
import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { borderRadius, fontSizes, fonts, fontWeights, lineHeights, opacities, sizes, spacing, surface } from '@blendi/shared';
import { AppIcon, LinkButton, PrimaryButton, SurfaceCard } from '../components/surface';
import { RadialGlow } from '../components/dataviz/RadialGlow';
import { TERMS_URL, PRIVACY_URL } from '../config/legal';
import { PRICING_CONFIG } from '../config/pricing.config';
import { usePulseProPurchase } from '../hooks/usePulseProPurchase';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import type { TranslationKey } from '../locales/i18n';
import type { RootStackParamList } from '../navigation/types';
import { trackEvent } from '../services/analytics.service';
import type { PurchasePlanId } from '../services/purchase.service';
import { formatUsdCurrency } from '../utils/pricing.utils';

const pay = surface.paywall;
const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 0 };
/** O anual aparece primeiro (à esquerda), como no mockup. */
const PLAN_ORDER: readonly PurchasePlanId[] = ['annual', 'monthly'];

/** As 6 vantagens do mockup, na ordem. Ressalvas de cada uma: docs/fixes/cp-r3-redesign-rodada-3.md. */
const BENEFIT_KEYS = [
  'me.upgradeScreen.benefitMealOptions',
  'me.upgradeScreen.benefitDayTypes',
  'me.upgradeScreen.benefitHistory',
  'me.upgradeScreen.benefitReport',
  'me.upgradeScreen.benefitAiPantry',
  'me.upgradeScreen.benefitCopyDays',
] as const satisfies readonly TranslationKey[];

type UpgradeScreenProps = NativeStackScreenProps<RootStackParamList, 'Upgrade'>;

interface DisplayPlan {
  id: PurchasePlanId;
  title: string;
  priceString: string;
  monthlyEquivalent?: string;
  savingsText?: string;
}

export function UpgradeScreen({ navigation, route }: UpgradeScreenProps) {
  // CP-N2.3: paywall_viewed { trigger } uma vez por abertura (só quem diz a origem).
  const paywallTrigger = route.params?.trigger;
  useEffect(() => {
    if (paywallTrigger) trackEvent('paywall_viewed', { trigger: paywallTrigger });
  }, [paywallTrigger]);

  const colors = useColors();
  const palette = colors.surface;

  const insets = useSafeAreaInsets();
  const { t, locale } = useAppTranslation();
  const {
    availablePlans,
    activePlanId,
    isRestoring,
    loadPurchasePlans,
    purchaseProPlan,
    restoreProAccess,
  } = usePulseProPurchase();
  const [selectedPlanId, setSelectedPlanId] = useState<PurchasePlanId>('annual');

  useEffect(() => {
    void loadPurchasePlans();
  }, [loadPurchasePlans]);

  // Fallback só usado enquanto os planos reais da loja ainda não carregaram,
  // ou se a RevenueCat estiver indisponível (ex: ambiente de desenvolvimento
  // sem REVENUECAT_APP_ID) — PRICING_CONFIG é uma constante USD, não o preço
  // real cobrado do usuário no país dele.
  const fallbackAnnualSavingsPercent = useMemo(() => {
    const yearlyMonthlyTotal = PRICING_CONFIG.PRO_MONTHLY_PRICE_USD * 12;
    if (yearlyMonthlyTotal <= 0) {
      return 0;
    }

    return Math.max(
      0,
      Math.round(
        ((yearlyMonthlyTotal - PRICING_CONFIG.PRO_ANNUAL_PRICE_USD) / yearlyMonthlyTotal) * 100,
      ),
    );
  }, []);

  const plans = useMemo<DisplayPlan[]>(() => {
    const realMonthlyPlan = availablePlans.find((plan) => plan.id === 'monthly');
    const realAnnualPlan = availablePlans.find((plan) => plan.id === 'annual');

    if (realMonthlyPlan && realAnnualPlan) {
      const yearlyMonthlyTotal = realMonthlyPlan.price * 12;
      const savingsPercent = yearlyMonthlyTotal > 0
        ? Math.max(
          0,
          Math.round(((yearlyMonthlyTotal - realAnnualPlan.price) / yearlyMonthlyTotal) * 100),
        )
        : 0;

      return [
        {
          id: 'monthly',
          title: t('me.upgradeScreen.plans.monthly'),
          // Preço real localizado pela loja (RevenueCat/App Store/Play Store) —
          // já formatado na moeda e no idioma do país do usuário.
          priceString: realMonthlyPlan.priceString,
        },
        {
          id: 'annual',
          title: t('me.upgradeScreen.plans.annual'),
          priceString: realAnnualPlan.priceString,
          monthlyEquivalent: realAnnualPlan.pricePerMonthString
            ? t('me.upgradeScreen.plans.annualEquivalent', {
              price: realAnnualPlan.pricePerMonthString,
            })
            : undefined,
          savingsText: t('me.upgradeScreen.plans.save', { percent: savingsPercent }),
        },
      ];
    }

    const monthlyPriceString = formatUsdCurrency(locale, PRICING_CONFIG.PRO_MONTHLY_PRICE_USD);
    const annualPriceString = formatUsdCurrency(locale, PRICING_CONFIG.PRO_ANNUAL_PRICE_USD);
    const annualMonthlyEquivalent = formatUsdCurrency(
      locale,
      PRICING_CONFIG.PRO_ANNUAL_PRICE_USD / 12,
    );

    return [
      {
        id: 'monthly',
        title: t('me.upgradeScreen.plans.monthly'),
        priceString: monthlyPriceString,
      },
      {
        id: 'annual',
        title: t('me.upgradeScreen.plans.annual'),
        priceString: annualPriceString,
        monthlyEquivalent: t('me.upgradeScreen.plans.annualEquivalent', {
          price: annualMonthlyEquivalent,
        }),
        savingsText: t('me.upgradeScreen.plans.save', { percent: fallbackAnnualSavingsPercent }),
      },
    ];
  }, [availablePlans, fallbackAnnualSavingsPercent, locale, t]);

  const benefitItems = useMemo(() => BENEFIT_KEYS.map((key) => ({ key, text: t(key) })), [t]);

  const isPurchasingSelectedPlan = activePlanId === selectedPlanId;
  const isBusy = isRestoring || activePlanId !== null;

  const handleClose = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }

    navigation.navigate('AppFlow');
  };

  const handlePurchase = () => {
    void purchaseProPlan(selectedPlanId, { onActivated: handleClose });
  };

  const handleRestore = () => {
    void restoreProAccess({ onActivated: handleClose });
  };

  const orderedPlans = PLAN_ORDER.flatMap((id) => plans.filter((plan) => plan.id === id));
  const heroColors = palette.paywallHero.colors;
  const heroLast = heroColors[heroColors.length - 1] ?? colors.background.primary;

  return (
    <View style={[styles.root, { backgroundColor: colors.background.primary }]} testID="upgrade-screen">
      <ScrollView
        bounces={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + spacing['3xl'] }}
        showsVerticalScrollIndicator={false}
      >
        {/* Topo: o degradê fica atrás do bloco do título e rola com ele. */}
        <View style={[styles.hero, { paddingTop: insets.top + spacing.lg }]} testID="upgrade-hero">
          <LinearGradient
            pointerEvents="none"
            colors={heroColors}
            start={pay.heroStart}
            end={pay.heroEnd}
            style={StyleSheet.absoluteFill}
          />
          <View pointerEvents="none" style={styles.glow}>
            <RadialGlow glow={palette.paywallGlow} originX={pay.glowCenter} originY={pay.glowCenter} radius={pay.glowRadius} />
          </View>

          <Pressable
            testID="upgrade-close"
            accessibilityRole="button"
            accessibilityLabel={t('common.actions.close')}
            onPress={handleClose}
            style={({ pressed }) => [styles.close, { backgroundColor: palette.heroStatBg }, pressed && { opacity: opacities.pressed }]}
          >
            <AppIcon name="close" size={sizes.iconMd} color={palette.heroText} />
          </Pressable>

          <LinearGradient colors={palette.proBadge.colors} start={GRADIENT_START} end={GRADIENT_END} style={styles.badge}>
            <Text style={[styles.badgeText, { color: palette.proBadgeText }]} maxFontSizeMultiplier={surface.type.maxFontScale}>
              {t('me.upgradeScreen.badge')}
            </Text>
          </LinearGradient>

          <View style={styles.heading}>
            <Text accessibilityRole="header" style={[styles.title, { color: palette.heroText }]}>
              {t('me.upgradeScreen.title')}
            </Text>
            <Text style={[styles.subtitle, { color: palette.heroTextSecondary }]}>{t('me.upgradeScreen.subtitle')}</Text>
          </View>
        </View>
        <LinearGradient pointerEvents="none" colors={[heroLast, colors.background.primary]} style={styles.fade} />

        <View style={styles.content}>
        <SurfaceCard style={styles.perks} testID="upgrade-benefits">
          <View accessibilityRole="list" accessibilityLabel={t('me.upgradeScreen.benefitsA11y')}>
            {benefitItems.map((benefit, index) => (
              <View
                key={benefit.key}
                testID={`upgrade-benefit-${index + 1}`}
                style={[styles.perkRow, index > 0 && [styles.perkDivider, { borderTopColor: palette.divider }]]}
              >
                <View style={[styles.perkIcon, { backgroundColor: palette.tones.green.bg }]}>
                  <AppIcon name="check" size={sizes.iconSm} color={palette.tones.green.fg} />
                </View>
                <Text style={[styles.perkText, { color: colors.text.primary }]}>{benefit.text}</Text>
              </View>
            ))}
          </View>
        </SurfaceCard>

        <View style={styles.planRow} accessibilityRole="radiogroup" accessibilityLabel={t('me.upgradeScreen.plans.groupA11y')}>
          {orderedPlans.map((plan) => {
            const isSelected = plan.id === selectedPlanId;
            const detail = plan.monthlyEquivalent ?? t('me.upgradeScreen.plans.perMonth');
            const spoken = [plan.title, plan.priceString, detail, plan.savingsText].filter(Boolean).join('. ');

            return (
              <Pressable
                key={plan.id}
                testID={`upgrade-plan-${plan.id}`}
                accessibilityRole="radio"
                accessibilityLabel={spoken}
                accessibilityState={{ checked: isSelected, selected: isSelected, disabled: isBusy }}
                disabled={isBusy}
                onPress={() => {
                  setSelectedPlanId(plan.id);
                }}
                style={({ pressed }) => [
                  styles.planCard,
                  isSelected
                    ? [styles.planSelected, { borderColor: palette.optionOnBorder, backgroundColor: palette.accentBg }]
                    : { borderColor: palette.fieldBorder, backgroundColor: palette.inner },
                  isBusy && !isSelected && { opacity: opacities.disabled },
                  pressed && !isBusy && { opacity: opacities.pressed },
                ]}
              >
                {plan.savingsText ? (
                  <View style={[styles.save, { backgroundColor: palette.saveBadge }]} testID={`upgrade-plan-${plan.id}-save`}>
                    <Text style={[styles.saveText, { color: palette.saveBadgeText }]} maxFontSizeMultiplier={surface.type.maxFontScale}>
                      {plan.savingsText}
                    </Text>
                  </View>
                ) : null}
                <Text style={[styles.planTitle, { color: colors.text.primary }]}>{plan.title}</Text>
                <Text style={[styles.planPrice, { color: colors.text.primary }]} testID={`upgrade-plan-${plan.id}-price`}>
                  {plan.priceString}
                </Text>
                <Text style={[styles.planDetail, { color: colors.text.secondary }]}>{detail}</Text>
              </Pressable>
            );
          })}
        </View>

        <PrimaryButton
          size="tall"
          label={t('me.upgradeScreen.cta')}
          disabled={isBusy}
          loading={isPurchasingSelectedPlan}
          onPress={handlePurchase}
          testID="upgrade-cta"
        />

        <View style={styles.footer}>
          <LinkButton tone="muted" label={t('me.upgradeScreen.footerRestore')} disabled={isBusy} onPress={handleRestore} testID="upgrade-restore" />
          <LinkButton
            tone="muted"
            accessibilityRole="link"
            label={t('me.upgradeScreen.footerTerms')}
            onPress={() => { void Linking.openURL(TERMS_URL); }}
            testID="upgrade-terms"
          />
          <LinkButton
            tone="muted"
            accessibilityRole="link"
            label={t('me.upgradeScreen.footerPrivacy')}
            onPress={() => { void Linking.openURL(PRIVACY_URL); }}
            testID="upgrade-privacy"
          />
        </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  hero: { gap: spacing.xl, paddingHorizontal: surface.screen.paddingX, paddingBottom: spacing.xl, overflow: 'hidden' },
  fade: { height: pay.fadeHeight, marginBottom: -pay.fadeHeight },
  glow: {
    position: 'absolute',
    top: -pay.glowOffsetY,
    right: -pay.glowOffsetX,
    width: pay.glowSize,
    height: pay.glowSize,
  },
  content: { gap: spacing.xl, paddingHorizontal: surface.screen.paddingX },
  close: {
    alignSelf: 'flex-end',
    width: sizes.touchTarget,
    height: sizes.touchTarget,
    marginRight: -spacing.md,
    borderRadius: borderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: surface.pill.tagPaddingX,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.full,
  },
  badgeText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    fontWeight: fontWeights.bold,
    letterSpacing: surface.type.badgeLetterSpacing,
  },
  heading: { gap: spacing.lg },
  title: {
    fontFamily: fonts.display,
    fontWeight: fontWeights.extrabold,
    fontSize: surface.type.paywallTitle,
    lineHeight: surface.type.paywallTitleLineHeight,
    letterSpacing: surface.type.paywallTitleLetterSpacing,
  },
  subtitle: { fontFamily: fonts.body, fontSize: fontSizes.md, lineHeight: fontSizes.md * lineHeights.normal },
  perks: { paddingVertical: spacing.sm },
  perkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, minHeight: pay.perkMinHeight },
  perkDivider: { borderTopWidth: sizes.hairline },
  perkIcon: {
    width: pay.perkIcon,
    height: pay.perkIcon,
    borderRadius: pay.perkIconRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perkText: { flex: 1, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  planRow: { flexDirection: 'row', gap: spacing.lg, paddingTop: pay.saveOffset },
  planCard: {
    flex: 1,
    gap: spacing.xs,
    padding: pay.planPadding,
    borderRadius: pay.planRadius,
    borderWidth: sizes.hairline,
  },
  planSelected: { borderWidth: surface.stroke.selected },
  save: {
    position: 'absolute',
    top: -pay.saveOffset,
    right: spacing.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: borderRadius.full,
  },
  saveText: { fontFamily: fonts.body, fontSize: fontSizes.xs, fontWeight: fontWeights.bold },
  planTitle: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  planPrice: { marginTop: spacing.sm, fontFamily: fonts.display, fontSize: fontSizes.lg, fontWeight: fontWeights.extrabold },
  planDetail: { fontFamily: fonts.body, fontSize: surface.type.caption, lineHeight: surface.type.captionLineHeight },
  footer: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: spacing.xl },
});
