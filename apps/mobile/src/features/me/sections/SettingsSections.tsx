// CP-R2 (R4) — Ajustes do Perfil nas seções do mockup, com as âncoras do
// tutorial de antes:
// • NUTRIÇÃO: Minhas metas (me.nutritionGoals), Alergias (me.allergies),
//   Modelo e Objetivo (me.modelGoal);
// • APP: Tema, Idioma e Unidades (me.preferences) e, logo embaixo,
//   Notificações: os mesmos interruptores e o horário do Daily Pulse;
// • CONTA: Nome, Tutoriais (me.replay), Privacidade e Plano (Pro, me.plan),
//   depois Sair e Excluir conta; o rodapé com versão, "membro desde" e os
//   links legais.
// Só desenham: textos e ações chegam prontos do MeScreen.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fontSizes, fontWeights, fonts, opacities, sizes, spacing } from '@blendi/shared';

import { useColors } from '../../../hooks/useColors';
import { SettingRow } from '../../../components/me/SettingRow';
import { IconSquare, ListGroup, ListRow, SecondaryButton, SwitchRow } from '../../../components/surface';
import { TutorialAnchor } from '../../tutorial/TutorialAnchor';

export interface SettingItem {
  label: string;
  value: string;
  onPress: () => void;
  detail?: string;
}

export interface NutritionSectionProps {
  title: string;
  goals: SettingItem;
  allergies: SettingItem;
  model: SettingItem;
  goal: SettingItem;
}

export function NutritionSection({ title, goals, allergies, model, goal }: NutritionSectionProps) {
  return (
    <ListGroup title={title} testID="me-section-nutrition">
      <TutorialAnchor id="me.nutritionGoals">
        <SettingRow {...goals} icon="targets" tone="pink" />
      </TutorialAnchor>
      <TutorialAnchor id="me.allergies">
        <SettingRow {...allergies} icon="allergy" tone="red" divider />
      </TutorialAnchor>
      <TutorialAnchor id="me.modelGoal">
        <SettingRow {...model} icon="blend" tone="plum" divider />
        <SettingRow {...goal} icon="goal" tone="green" divider />
      </TutorialAnchor>
    </ListGroup>
  );
}

export interface NotificationItem {
  key: string;
  label: string;
  description: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}

export interface AppSectionProps {
  title: string;
  theme: SettingItem;
  language: SettingItem;
  units: SettingItem;
  notificationsTitle: string;
  notifications: readonly NotificationItem[];
  dailyPulseTime: SettingItem;
}

export function AppSection({ title, theme, language, units, notificationsTitle, notifications, dailyPulseTime }: AppSectionProps) {
  return (
    <>
      <ListGroup title={title} testID="me-section-app">
        <TutorialAnchor id="me.preferences">
          <SettingRow {...theme} icon="theme" tone="plum" />
          <SettingRow {...language} icon="language" tone="blue" divider />
          <SettingRow {...units} icon="units" tone="amber" divider />
        </TutorialAnchor>
      </ListGroup>
      <ListGroup title={notificationsTitle} testID="me-section-notifications">
        {notifications.map((item, index) => (
          <SwitchRow
            key={item.key}
            label={item.label}
            description={item.description}
            value={item.value}
            onValueChange={item.onValueChange}
            divider={index > 0}
            testID={`me-notification-${item.key}`}
          />
        ))}
        <ListRow
          title={dailyPulseTime.label}
          value={dailyPulseTime.value}
          leading={<IconSquare icon="time" tone="pink" size="sm" />}
          chevron
          tall
          divider
          onPress={dailyPulseTime.onPress}
          accessibilityLabel={`${dailyPulseTime.label}, ${dailyPulseTime.value}`}
          testID="me-daily-pulse-time"
        />
      </ListGroup>
    </>
  );
}

export interface AccountSectionProps {
  title: string;
  name: SettingItem;
  tutorials: SettingItem;
  privacy: SettingItem;
  /** Só no Pro (no grátis o plano é o hero de upgrade). */
  plan?: { label: string; value: string; detail: string };
}

export function AccountSection({ title, name, tutorials, privacy, plan }: AccountSectionProps) {
  return (
    <ListGroup title={title} testID="me-section-account">
      <SettingRow {...name} icon="person" tone="plum" />
      <TutorialAnchor id="me.replay">
        <SettingRow {...tutorials} icon="tutorial" tone="blue" divider />
      </TutorialAnchor>
      <SettingRow {...privacy} icon="privacy" tone="green" divider />
      {plan ? (
        <TutorialAnchor id="me.plan">
          <ListRow
            title={plan.label}
            detail={plan.detail}
            value={plan.value}
            leading={<IconSquare icon="plan" tone="amber" size="sm" />}
            tall
            divider
            accessibilityLabel={`${plan.label}, ${plan.value}. ${plan.detail}`}
            testID="me-plan-row"
          />
        </TutorialAnchor>
      ) : null}
    </ListGroup>
  );
}

export interface ProfileFooterProps {
  signOutLabel: string;
  onSignOut: () => void;
  deleteLabel: string;
  onDelete: () => void;
  version: string;
  onVersionLongPress?: () => void;
  memberSince?: string;
  legal: readonly { label: string; onPress: () => void }[];
}

export function ProfileFooter({ signOutLabel, onSignOut, deleteLabel, onDelete, version, onVersionLongPress, memberSince, legal }: ProfileFooterProps) {
  const colors = useColors();
  const palette = colors.surface;
  return (
    <View style={styles.footer}>
      <SecondaryButton label={signOutLabel} icon="signOut" onPress={onSignOut} testID="me-sign-out" />
      <Pressable
        accessibilityRole="button"
        onPress={onDelete}
        style={({ pressed }) => [styles.delete, pressed && styles.pressed]}
        testID="me-delete-account"
      >
        <Text style={[styles.deleteText, { color: palette.tones.red.fg }]}>{deleteLabel}</Text>
      </Pressable>
      <View style={styles.meta}>
        <Text
          style={[styles.metaText, { color: palette.textMuted }]}
          testID="me-version-text"
          {...(onVersionLongPress && { onLongPress: onVersionLongPress, delayLongPress: VERSION_LONG_PRESS_MS })}
        >
          {version}
        </Text>
        {memberSince ? <Text style={[styles.metaText, { color: palette.textMuted }]}>{memberSince}</Text> : null}
        <View style={styles.legal}>
          {legal.map(link => (
            <Text key={link.label} accessibilityRole="link" style={[styles.legalLink, { color: palette.textMuted }]} onPress={link.onPress}>
              {link.label}
            </Text>
          ))}
        </View>
      </View>
    </View>
  );
}

// Segurar a versão por 1,5 s (gatilho escondido do teste dos source maps, CP-N1.6).
const VERSION_LONG_PRESS_MS = 1500;

const styles = StyleSheet.create({
  footer: { gap: spacing.lg, marginTop: spacing.md },
  delete: { alignSelf: 'center', minHeight: sizes.touchTarget, justifyContent: 'center', paddingHorizontal: spacing.lg },
  deleteText: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  pressed: { opacity: opacities.pressed },
  meta: { alignItems: 'center', gap: spacing.sm },
  metaText: { fontFamily: fonts.body, fontSize: fontSizes.xs },
  legal: { flexDirection: 'row', gap: spacing.xl },
  legalLink: { fontFamily: fonts.body, fontSize: fontSizes.xs, textDecorationLine: 'underline', minHeight: sizes.touchTarget, textAlignVertical: 'center' },
});
