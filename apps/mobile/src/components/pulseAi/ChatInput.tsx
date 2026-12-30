// Campo de mensagem do Pulse AI (fica no fim da tela, acima da barra de abas).
// CP-R2: visual do kit — campo nas cores de formulário do kit e o botão de
// enviar num quadrado em degradê (44 pt) quando há texto; vazio, o mesmo
// botão apagado com o ícone de voz (rótulo de antes). Lógica, posição com o
// teclado, exemplos que trocam e o aviso de limite são os de antes, com os
// valores em tokens.
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardEvent,
  type NativeSyntheticEvent,
  type TextInputSubmitEditingEventData,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation, type NavigationProp, type ParamListBase } from '@react-navigation/native';

import { PULSE_AI_MESSAGE_MAX, fontSizes, fontWeights, fonts, opacities, sizes, spacing, surface } from '@blendi/shared';
import type { UserGoal } from '@blendi/shared';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useAuthStore } from '../../store/auth.store';
import { useNetworkStore } from '../../store/network.store';
import { getRootNavigation } from '../../navigation/navigationAncestors';
import { AppIcon } from '../surface';

// ── Posição do campo (teste no build EAS 25-26/11) ─────────────────────────
// Antes: o campo era absoluto e somava BASE_TAB_BAR_HEIGHT (88) +
// insets.bottom ao padding — mas a tela da Pulse AI já termina ACIMA da barra
// de abas (a barra não é absoluta), então esse espaço era contado duas vezes
// e o campo ficava "flutuando" longe da barra. Agora o campo fica no fluxo do
// layout, no fim da tela (logo acima da barra de abas), com um respiro fixo.
// Com o teclado aberto, o padding é a SOBREPOSIÇÃO real entre o teclado e o
// fim da tela, medida na janela: cobre a barra de abas que some com o
// teclado (tabBarHideOnKeyboard), o iOS (teclado por cima) e o Android que
// já encolhe a janela (sobreposição zero) — sem constantes de altura.
const RESTING_BOTTOM_PADDING = spacing.md;
const CONTAINER_FADE_HEIGHT = spacing.xl;
const SEND_ICON_ANIMATION_DURATION = surface.motion.sendIconMs;
const SEND_ICON_SCALE_START = surface.motion.sendIconScaleStart;
const SEND_ICON_SCALE_END = 1;
const PLACEHOLDER_INTERVAL_MS = surface.motion.placeholderCycleMs;
const INPUT_DISABLED_OPACITY = surface.chat.inputDisabledOpacity;
const KEYBOARD_CLEARANCE = spacing.md;
const OFFLINE_INPUT_OPACITY = surface.chat.inputOfflineOpacity;
const RECONNECT_OPACITY_DURATION = surface.motion.fadeMs;
const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

type PulseAiGoalKey = 'muscle' | 'wellness' | 'energy' | 'recovery' | 'weightLoss';

export interface ChatInputBottomPaddingInput {
  /** Topo do teclado na tela (endCoordinates.screenY); null = teclado fechado. */
  keyboardScreenY: number | null;
  /** Altura do teclado (endCoordinates.height), usada só sem a medida da tela. */
  keyboardHeight: number;
  /** Fim da tela da Pulse AI na janela (y + altura do campo); null = ainda não medido. */
  screenBottomY: number | null;
}

/**
 * Padding inferior do campo. Teclado fechado: respiro fixo (a tela já
 * termina acima da barra de abas). Teclado aberto: o quanto o teclado cobre
 * a tela + o respiro — nunca a barra de abas somada de novo.
 */
export function getChatInputBottomPadding({
  keyboardScreenY,
  keyboardHeight,
  screenBottomY,
}: ChatInputBottomPaddingInput): number {
  if (keyboardScreenY === null) {
    return RESTING_BOTTOM_PADDING;
  }

  const overlap = screenBottomY === null
    ? keyboardHeight
    : Math.max(0, screenBottomY - keyboardScreenY);

  return Math.max(RESTING_BOTTOM_PADDING, overlap + KEYBOARD_CLEARANCE);
}

export interface ChatInputHandle {
  setText: (text: string) => void;
}

export interface ChatInputProps {
  onSend: (message: string) => void | Promise<void>;
  isLoading: boolean;
  usageRemaining: number | null;
}

const GOAL_I18N_KEYS: Record<UserGoal, PulseAiGoalKey> = {
  Muscle: 'muscle',
  Wellness: 'wellness',
  Energy: 'energy',
  Recovery: 'recovery',
  WeightLoss: 'weightLoss',
};

const INPUT_PLACEHOLDER_FIELDS = [
  'inputPlaceholder1',
  'inputPlaceholder2',
  'inputPlaceholder3',
] as const;

export const ChatInput = forwardRef<ChatInputHandle, ChatInputProps>(
  function ChatInput({ onSend, isLoading, usageRemaining }: ChatInputProps, ref) {
  const colors = useColors();
  const palette = colors.surface;

  // CP-D2: o campo vive dentro das abas do Pulse AI; o Upgrade é da pilha
  // raiz, achada subindo até o topo (sem contar níveis).
  const navigation = useNavigation<NavigationProp<ParamListBase>>();
  const { t } = useAppTranslation();
  const userGoal = useAuthStore((state) => state.user?.goal ?? 'Wellness');
  const isConnected = useNetworkStore((state) => state.isConnected);
  const goalKey = GOAL_I18N_KEYS[userGoal];

  const [message, setMessage] = useState('');
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [keyboardScreenY, setKeyboardScreenY] = useState<number | null>(null);
  const [screenBottomY, setScreenBottomY] = useState<number | null>(null);
  const containerRef = useRef<View>(null);
  const sendScale = useRef(new Animated.Value(SEND_ICON_SCALE_END)).current;
  const fieldOpacity = useRef(new Animated.Value(isConnected ? 1 : OFFLINE_INPUT_OPACITY)).current;
  const previousIsConnected = useRef(isConnected);

  useImperativeHandle(ref, () => ({ setText: setMessage }), []);

  const placeholders = useMemo(
    () =>
      INPUT_PLACEHOLDER_FIELDS.map((field) =>
        t(`pulseAi.goals.${goalKey}.${field}`),
      ),
    [goalKey, t],
  );

  const trimmedMessage = message.trim();
  const isLimitReached = usageRemaining === 0;
  const isOffline = !isConnected;
  const isFieldDisabled = isLoading || isLimitReached || isOffline;
  const canSend = trimmedMessage.length > 0 && !isFieldDisabled;
  const bottomPadding = getChatInputBottomPadding({ keyboardScreenY, keyboardHeight, screenBottomY });

  // Fim da tela na janela = y + altura deste container (o último item da
  // tela). Medido a cada mudança de layout: a barra de abas some/volta com o
  // teclado e a tela muda de altura junto.
  const measureScreenBottom = () => {
    containerRef.current?.measureInWindow((_x, y, _width, height) => {
      if (Number.isFinite(y) && Number.isFinite(height) && height > 0) {
        setScreenBottomY(y + height);
      }
    });
  };

  useEffect(() => {
    setPlaceholderIndex(0);

    const intervalId = setInterval(() => {
      setPlaceholderIndex((currentIndex) => (currentIndex + 1) % placeholders.length);
    }, PLACEHOLDER_INTERVAL_MS);

    return () => {
      clearInterval(intervalId);
    };
  }, [placeholders]);

  useEffect(() => {
    if (!trimmedMessage) {
      sendScale.setValue(SEND_ICON_SCALE_START);
      return;
    }

    sendScale.setValue(SEND_ICON_SCALE_START);
    Animated.timing(sendScale, {
      toValue: SEND_ICON_SCALE_END,
      duration: SEND_ICON_ANIMATION_DURATION,
      useNativeDriver: true,
    }).start();
  }, [sendScale, trimmedMessage]);

  useEffect(() => {
    fieldOpacity.stopAnimation();

    if (!isConnected) {
      fieldOpacity.setValue(OFFLINE_INPUT_OPACITY);
      previousIsConnected.current = false;
      return;
    }

    if (!previousIsConnected.current) {
      fieldOpacity.setValue(OFFLINE_INPUT_OPACITY);
      Animated.timing(fieldOpacity, {
        toValue: 1,
        duration: RECONNECT_OPACITY_DURATION,
        useNativeDriver: true,
      }).start();
    } else {
      fieldOpacity.setValue(1);
    }

    previousIsConnected.current = true;
  }, [fieldOpacity, isConnected]);

  useEffect(() => {
    const handleKeyboardShow = (event: KeyboardEvent) => {
      setKeyboardHeight(event.endCoordinates.height);
      setKeyboardScreenY(event.endCoordinates.screenY);
      measureScreenBottom();
    };

    const handleKeyboardHide = () => {
      setKeyboardHeight(0);
      setKeyboardScreenY(null);
    };

    if (Platform.OS === 'ios') {
      const showSubscription = Keyboard.addListener('keyboardWillShow', handleKeyboardShow);
      const changeFrameSubscription = Keyboard.addListener('keyboardWillChangeFrame', handleKeyboardShow);
      const hideSubscription = Keyboard.addListener('keyboardWillHide', handleKeyboardHide);

      return () => {
        showSubscription.remove();
        changeFrameSubscription.remove();
        hideSubscription.remove();
      };
    }

    const showSubscription = Keyboard.addListener('keyboardDidShow', handleKeyboardShow);
    const hideSubscription = Keyboard.addListener('keyboardDidHide', handleKeyboardHide);

    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  const handleSend = async () => {
    if (!canSend) {
      return;
    }

    const outgoingMessage = trimmedMessage;

    try {
      await Promise.resolve(onSend(outgoingMessage));
      setMessage('');
    } catch {
      // O componente apenas preserva a mensagem para retry local.
    }
  };

  const handleSubmitEditing = (
    _event: NativeSyntheticEvent<TextInputSubmitEditingEventData>,
  ) => {
    void handleSend();
  };

  // CP-N2.3: o botão só aparece com o limite diário do Pulse AI batido.
  const handleUpgradePress = () => {
    getRootNavigation(navigation)?.navigate('Upgrade', { trigger: 'quota_exhausted' });
  };

  const sendLabel = isOffline
    ? t('pulseAi.offlineMessage')
    : canSend
      ? t('pulseAi.sendMessage')
      : t('pulseAi.voicePlaceholder');

  return (
    <View
      ref={containerRef}
      onLayout={measureScreenBottom}
      style={[styles.container, { backgroundColor: colors.background.primary, paddingBottom: bottomPadding }]}
      testID="chat-input-container"
    >
      <LinearGradient
        colors={[colors.background.primaryTransparent, colors.background.primary]}
        style={styles.fadeGradient}
        pointerEvents="none"
      />

      <Animated.View style={[styles.row, { opacity: fieldOpacity }]}>
        <View style={[styles.field, { backgroundColor: palette.field, borderColor: palette.fieldBorder }]}>
          <TextInput
            editable={!isFieldDisabled}
            value={message}
            onChangeText={setMessage}
            onSubmitEditing={handleSubmitEditing}
            placeholder={isOffline ? t('pulseAi.offlineMessage') : placeholders[placeholderIndex]}
            placeholderTextColor={palette.textMuted}
            selectionColor={palette.accentText}
            returnKeyType="send"
            autoCapitalize="sentences"
            autoCorrect={true}
            maxLength={PULSE_AI_MESSAGE_MAX}
            style={[styles.input, { color: colors.text.primary }, isFieldDisabled && !isOffline && styles.inputDisabled]}
          />
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={sendLabel}
          accessibilityState={{ disabled: !canSend || isLoading, busy: isLoading }}
          disabled={!canSend || isLoading}
          onPress={() => { void handleSend(); }}
          style={({ pressed }) => [styles.sendShell, pressed && styles.pressed]}
          testID="chat-input-send"
        >
          {canSend || isLoading ? (
            <LinearGradient colors={palette.primary.colors} start={GRADIENT_START} end={GRADIENT_END} style={styles.send}>
              {isLoading ? (
                <ActivityIndicator size="small" color={palette.primaryText} />
              ) : (
                <Animated.View style={{ transform: [{ scale: sendScale }] }}>
                  <AppIcon name="send" size={sizes.iconMd} color={palette.primaryText} />
                </Animated.View>
              )}
            </LinearGradient>
          ) : (
            <View style={[styles.send, { backgroundColor: palette.inner }]}>
              <AppIcon name={isOffline ? 'offline' : 'mic'} size={sizes.iconMd} color={palette.textMuted} />
            </View>
          )}
        </Pressable>
      </Animated.View>

      {isLimitReached ? (
        <View style={styles.limitRow}>
          <Text style={[styles.limitText, { color: palette.tones.amber.fg }]}>{t('pulseAi.limitReached')}</Text>

          <Pressable accessibilityRole="button" onPress={handleUpgradePress} hitSlop={LINK_HIT_SLOP} testID="chat-input-upgrade">
            <Text style={[styles.upgradeText, { color: palette.accentText }]}>{t('pulseAi.upgradeButton')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
);

const LINK_HIT_SLOP = { top: spacing.lg, bottom: spacing.lg, left: spacing.md, right: spacing.md };

const styles = StyleSheet.create({
  container: { paddingTop: CONTAINER_FADE_HEIGHT, paddingHorizontal: surface.screen.paddingX },
  fadeGradient: { position: 'absolute', top: 0, left: 0, right: 0, height: CONTAINER_FADE_HEIGHT },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md },
  field: {
    flex: 1,
    minHeight: surface.chat.inputHeight,
    maxHeight: surface.chat.inputMaxHeight,
    justifyContent: 'center',
    borderRadius: surface.chat.inputRadius,
    borderWidth: sizes.hairline,
  },
  input: {
    minHeight: surface.chat.inputHeight,
    fontFamily: fonts.body,
    fontSize: fontSizes.md,
    fontWeight: fontWeights.regular,
    paddingHorizontal: spacing.xl,
  },
  inputDisabled: { opacity: INPUT_DISABLED_OPACITY },
  sendShell: { borderRadius: surface.chat.inputRadius, overflow: 'hidden' },
  pressed: { opacity: opacities.pressed },
  send: {
    width: surface.chat.inputHeight,
    height: surface.chat.inputHeight,
    borderRadius: surface.chat.inputRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  limitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  limitText: { flex: 1, fontFamily: fonts.body, fontSize: surface.type.caption, fontWeight: fontWeights.medium, lineHeight: surface.type.captionLineHeight },
  upgradeText: { fontFamily: fonts.body, fontSize: surface.type.caption, fontWeight: fontWeights.bold },
});
