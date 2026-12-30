// Mensagem do chat do Pulse AI: balão da pessoa, card da receita (com a
// prévia bloqueada) ou aviso de erro.
//
// CP-R2: peças do kit. A pessoa no balão em degradê (UserBubble, com a
// hora); a IA com o avatar ao lado (AiMessage) e o card da receita; o erro
// num aviso vermelho do kit ao lado do avatar. A entrada (sobe e aparece)
// é a de antes, com os valores em surface.motion.
import { useEffect, useRef } from 'react';
import { Animated } from 'react-native';
import { surface } from '@blendi/shared';
import type { PulseAiRecipe, PulseAiRecipePreview } from '@blendi/shared';

import { useDateFormat } from '../../hooks/useDateFormat';
import { AiMessage, InlineNotice, UserBubble } from '../surface';
import { LockedRecipeCard, RecipeCard } from './RecipeCard';

const NOOP = () => {};

type MessageTimestamp = Date | number | string;

interface BaseChatMessageProps {
  timestamp?: MessageTimestamp;
}

interface UserChatMessageProps extends BaseChatMessageProps {
  role: 'user';
  content: string;
}

interface AssistantChatMessageProps extends BaseChatMessageProps {
  role: 'assistant';
  content: PulseAiRecipe;
  isFavorited?: boolean;
  favoriteId?: string;
  onStartBlend?: () => void;
  isFromCache?: boolean;
  /** CP-B6: botão "Quero com X" da sugestão de alergia. */
  onAllergySuggestionPress?: (recipe: PulseAiRecipe) => void;
  isError?: never;
  locked?: never;
}

// CP-1.1.4a: prévia bloqueada — só nome e macros; toque abre os planos.
interface AssistantLockedChatMessageProps extends BaseChatMessageProps {
  role: 'assistant';
  content: PulseAiRecipePreview;
  locked: true;
  expired?: boolean;
  onLockedPress: () => void;
  isError?: never;
}

interface AssistantErrorChatMessageProps extends BaseChatMessageProps {
  role: 'assistant';
  content: string;
  isError: true;
  locked?: never;
}

export type ChatMessageProps =
  | UserChatMessageProps
  | AssistantChatMessageProps
  | AssistantLockedChatMessageProps
  | AssistantErrorChatMessageProps;

export function ChatMessage(props: ChatMessageProps) {
  const { formatTime } = useDateFormat();
  const entryOpacity = useRef(new Animated.Value(0)).current;
  const entryTranslateY = useRef(new Animated.Value(surface.motion.chatEntryDistance)).current;
  const timestamp = props.timestamp ?? new Date();

  useEffect(() => {
    const animation = Animated.parallel([
      Animated.timing(entryOpacity, { toValue: 1, duration: surface.motion.chatEntryMs, useNativeDriver: true }),
      Animated.timing(entryTranslateY, { toValue: 0, duration: surface.motion.chatEntryMs, useNativeDriver: true }),
    ]);

    animation.start();

    return () => {
      entryOpacity.stopAnimation();
      entryTranslateY.stopAnimation();
    };
  }, [entryOpacity, entryTranslateY]);

  const entry = { opacity: entryOpacity, transform: [{ translateY: entryTranslateY }] };

  if (props.role === 'user') {
    return (
      <Animated.View style={entry}>
        <UserBubble text={props.content} meta={formatTime(timestamp)} />
      </Animated.View>
    );
  }

  return (
    <Animated.View style={entry}>
      <AiMessage>
        {props.isError ? (
          <InlineNotice tone="danger" icon="warning" text={props.content} accessibilityRole="alert" />
        ) : props.locked ? (
          <LockedRecipeCard preview={props.content} expired={props.expired} onPress={props.onLockedPress} />
        ) : (
          <RecipeCard
            recipe={props.content}
            isFavorited={props.isFavorited ?? false}
            favoriteId={props.favoriteId}
            onStartBlend={props.onStartBlend ?? NOOP}
            isFromCache={props.isFromCache}
            onAllergySuggestionPress={props.onAllergySuggestionPress}
          />
        )}
      </AiMessage>
    </Animated.View>
  );
}
