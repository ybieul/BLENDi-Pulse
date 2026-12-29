import { useMemo } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ListRenderItem,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import {
  fontWeights,
  fonts,
  fontSizes,
  sizes,
  spacing,
  surface,
  textLines,
} from '@blendi/shared';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { AppIcon, type AppIconName } from '../surface/icons';

const { protocol } = surface;
const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

type ProtocolIconName = Extract<AppIconName, 'protocolGym' | 'protocolMoms' | 'protocolBeach' | 'protocolTravel'>;

export interface QuickProtocol {
  id: 'gym-protein' | 'active-moms' | 'cocktail-beach' | 'travel';
  title: string;
  prompt: string;
  icon: ProtocolIconName;
}

export interface QuickProtocolCardsProps {
  onProtocolSelect: (protocol: QuickProtocol) => void;
}

export function QuickProtocolCards({ onProtocolSelect }: QuickProtocolCardsProps) {
  const palette = useColors().surface;

  const { t } = useAppTranslation();

  const protocols = useMemo<QuickProtocol[]>(() => [
    {
      id: 'gym-protein',
      title: t('home.protocols.gym_protein.name'),
      icon: 'protocolGym',
      prompt: t('home.protocolPrompts.gym_protein'),
    },
    {
      id: 'active-moms',
      title: t('home.protocols.active_moms.name'),
      icon: 'protocolMoms',
      prompt: t('home.protocolPrompts.active_moms'),
    },
    {
      id: 'cocktail-beach',
      title: t('home.protocols.beach_cocktails.name'),
      icon: 'protocolBeach',
      prompt: t('home.protocolPrompts.beach_cocktails'),
    },
    {
      id: 'travel',
      title: t('home.protocols.travel.name'),
      icon: 'protocolTravel',
      prompt: t('home.protocolPrompts.travel'),
    },
  ], [t]);

  const renderItem: ListRenderItem<QuickProtocol> = ({ item, index }) => (
    <Pressable
      onPress={() => { onProtocolSelect(item); }}
      accessibilityRole="button"
      accessibilityLabel={item.title}
      testID={`quick-protocol-${item.id}`}
    >
      <LinearGradient
        colors={palette.protocolCards[index % palette.protocolCards.length]?.colors ?? palette.primary.colors}
        start={GRADIENT_START}
        end={GRADIENT_END}
        style={styles.card}
      >
        <View style={[styles.deco, { backgroundColor: palette.protocolDeco }]} />
        <View style={[styles.square, { backgroundColor: palette.protocolSquare }]}>
          <AppIcon name={item.icon} size={sizes.iconMd} color={palette.protocolText} />
        </View>
        <Text style={[styles.cardTitle, { color: palette.protocolText }]} numberOfLines={textLines.double}>
          {item.title}
        </Text>
      </LinearGradient>
    </Pressable>
  );

  return (
    <FlatList
      data={protocols}
      horizontal
      showsHorizontalScrollIndicator={false}
      initialNumToRender={2}
      maxToRenderPerBatch={2}
      windowSize={3}
      keyExtractor={(item) => item.id}
      renderItem={renderItem}
      ItemSeparatorComponent={CardSeparator}
      contentContainerStyle={styles.contentContainer}
    />
  );
}

function CardSeparator() {
  return <View style={separatorStyles.separator} />;
}

const separatorStyles = StyleSheet.create({
  separator: {
    width: spacing.lg,
  },
});

const styles = StyleSheet.create({
  contentContainer: {
    paddingRight: surface.screen.paddingX,
  },
  card: {
    width: protocol.width,
    height: protocol.height,
    borderRadius: protocol.radius,
    padding: surface.inner.padding,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  deco: {
    position: 'absolute',
    right: -protocol.decoOffset,
    top: -protocol.decoOffset,
    width: protocol.deco,
    height: protocol.deco,
    borderRadius: protocol.deco / 2,
  },
  square: {
    position: 'absolute',
    left: surface.inner.padding,
    top: surface.inner.padding,
    width: protocol.square,
    height: protocol.square,
    borderRadius: protocol.squareRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontFamily: fonts.display,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.bold,
  },
});