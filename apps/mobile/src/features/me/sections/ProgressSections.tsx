// CP-R2 (R4) — Relatório semanal (linha que abre o relatório, âncora
// me.weeklyReport) e Conquistas (medalhas que quebram em linhas, "N de M" e o
// toque que abre o detalhe, âncora me.badges). Só desenham.
import { StyleSheet, View } from 'react-native';
import { spacing } from '@blendi/shared';

import { BadgeMedal, IconSquare, ListRow, SectionHeader, SurfaceCard } from '../../../components/surface';
import type { UserBadge } from '../../../utils/badges.utils';
import { TutorialAnchor } from '../../tutorial/TutorialAnchor';
import { badgeIconOf } from '../badgeIcons';

export interface WeeklyReportRowProps {
  title: string;
  subtitle: string;
  onPress: () => void;
}

export function WeeklyReportRow({ title, subtitle, onPress }: WeeklyReportRowProps) {
  return (
    <TutorialAnchor id="me.weeklyReport">
      <SurfaceCard size="sm" style={styles.reportCard}>
        <ListRow
          title={title}
          detail={subtitle}
          leading={<IconSquare icon="weeklyReport" tone="plum" size="xl" />}
          chevron
          onPress={onPress}
          accessibilityLabel={title}
          accessibilityHint={subtitle}
          testID="me-weekly-report"
        />
      </SurfaceCard>
    </TutorialAnchor>
  );
}

export interface BadgesSectionProps {
  title: string;
  /** "9 de 24". */
  count: string;
  badges: readonly UserBadge[];
  labelOf: (badge: UserBadge) => string;
  accessibilityLabelOf: (badge: UserBadge) => string;
  onBadgePress: (badge: UserBadge) => void;
}

export function BadgesSection({ title, count, badges, labelOf, accessibilityLabelOf, onBadgePress }: BadgesSectionProps) {
  return (
    <TutorialAnchor id="me.badges">
      <SurfaceCard size="sm" style={styles.badgesCard} testID="me-badges">
        <SectionHeader title={title} right={count} />
        <View style={styles.medals}>
          {badges.map(badge => (
            <BadgeMedal
              key={badge.id}
              label={labelOf(badge)}
              tier={badge.currentStage}
              icon={badgeIconOf(badge)}
              onPress={() => onBadgePress(badge)}
              accessibilityLabel={accessibilityLabelOf(badge)}
              testID={`me-badge-${badge.id}`}
            />
          ))}
        </View>
      </SurfaceCard>
    </TutorialAnchor>
  );
}

const styles = StyleSheet.create({
  reportCard: { paddingVertical: 0 },
  badgesCard: { gap: spacing.xl },
  medals: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.xl },
});
