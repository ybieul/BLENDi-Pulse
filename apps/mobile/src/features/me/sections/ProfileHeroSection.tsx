// CP-R2 (R4) — Topo do Perfil: foto com o anel do nível (tocar troca a foto,
// como antes), nome, selo do plano + modelo, a linha do nível ("Nv. 7 · 380
// XP para …", tocar abre o LevelDetailSheet) e os 3 números (dias seguidos
// com o recorde embaixo, blends e XP total). Só desenha: tudo chega pronto
// do MeScreen.
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { fontWeights, fonts, opacities, spacing, surface, textLines } from '@blendi/shared';

import { useColors } from '../../../hooks/useColors';
import { ProfilePhoto } from '../../../components/profile/ProfilePhoto';
import { AppIcon, AvatarRing, HeroStats, PlanBadge, SurfaceHero, type HeroStat } from '../../../components/surface';
import { TutorialAnchor } from '../../tutorial/TutorialAnchor';

export interface ProfileHeroSectionProps {
  user: { id: string | null; name: string; hasProfilePhoto: boolean; profilePhotoUpdatedAt: string | null };
  photo: { title: string; previewUri: string | null; isLoading: boolean; onPress: () => void };
  plan: { isPro: boolean; label: string };
  modelName: string;
  level: { line: string; hint: string; fraction: number; onPress: () => void };
  stats: readonly HeroStat[];
}

export function ProfileHeroSection({ user, photo, plan, modelName, level, stats }: ProfileHeroSectionProps) {
  const palette = useColors().surface;
  return (
    <TutorialAnchor id="me.level">
      <SurfaceHero size="lg" testID="me-hero">
        <View style={styles.top}>
          <AvatarRing fraction={level.fraction} testID="me-level-ring">
            <Pressable
              accessibilityLabel={photo.title}
              accessibilityRole="button"
              onPress={photo.onPress}
              style={({ pressed }) => pressed && styles.pressed}
            >
              <ProfilePhoto
                userId={user.id ?? undefined}
                fullName={user.name}
                hasProfilePhoto={user.hasProfilePhoto}
                profilePhotoUpdatedAt={user.profilePhotoUpdatedAt}
                size={surface.profile.photo}
                previewImageUri={photo.previewUri}
                appearance="hero"
              />
              {photo.isLoading ? (
                <View style={[styles.photoLoading, { backgroundColor: palette.photoLabel }]}>
                  <ActivityIndicator color={palette.heroText} size="small" />
                </View>
              ) : null}
              <View style={[styles.cameraBadge, { backgroundColor: palette.optionOnBorder, borderColor: palette.heroBorder }]}>
                <AppIcon name="cameraFilled" size={surface.square.xs.icon} color={palette.primaryText} />
              </View>
            </Pressable>
          </AvatarRing>

          <View style={styles.identity}>
            <Text
              accessibilityRole="header"
              style={[styles.name, { color: palette.heroText }]}
              numberOfLines={textLines.double}
              maxFontSizeMultiplier={surface.type.maxFontScale}
            >
              {user.name}
            </Text>
            <View style={styles.planRow}>
              <PlanBadge isPro={plan.isPro} label={plan.label} testID="me-plan-badge" />
              <Text style={[styles.model, { color: palette.heroTextSecondary }]} numberOfLines={textLines.single}>
                {modelName}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={level.line}
              accessibilityHint={level.hint}
              hitSlop={LEVEL_HIT_SLOP}
              onPress={level.onPress}
              style={({ pressed }) => [styles.levelRow, pressed && styles.pressed]}
              testID="me-level"
            >
              <Text style={[styles.level, { color: palette.heroTextSecondary }]} numberOfLines={textLines.double}>
                {level.line}
              </Text>
              <AppIcon name="forward" size={surface.square.xs.icon} color={palette.heroTextSecondary} />
            </Pressable>
          </View>
        </View>

        <HeroStats items={stats} testID="me-stats" />
      </SurfaceHero>
    </TutorialAnchor>
  );
}

const LEVEL_HIT_SLOP = { top: spacing.md, bottom: spacing.md };

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.xl },
  pressed: { opacity: opacities.pressed },
  photoLoading: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: surface.profile.photo / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: surface.profile.cameraBadge,
    height: surface.profile.cameraBadge,
    borderRadius: surface.profile.cameraBadge / 2,
    borderWidth: surface.stroke.radio,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identity: { flex: 1, minWidth: 0, gap: spacing.md },
  name: {
    fontFamily: fonts.display,
    fontSize: surface.profile.nameSize,
    lineHeight: surface.profile.nameLineHeight,
    letterSpacing: surface.profile.nameLetterSpacing,
    fontWeight: fontWeights.extrabold,
  },
  planRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  model: { flexShrink: 1, fontFamily: fonts.body, fontSize: surface.type.caption },
  levelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, alignSelf: 'flex-start' },
  level: { flexShrink: 1, fontFamily: fonts.body, fontSize: surface.type.caption },
});
