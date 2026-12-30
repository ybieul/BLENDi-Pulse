// CP-N2.2 — A folha do "+ Registrar": Painel → Registro rápido | Água | Blend.
//
// CP-N3.3 (Tarefa 6) — + Refeição da dieta, Meus alimentos e Refeições salvas.
// • Refeição da dieta: fecha a folha e SÓ DEPOIS marca pelo useDietMealMarker
//   (o mesmo do card "Hoje": toast "Registrado · Desfazer", paywall, fila).
// • Meus alimentos / Refeições salvas: passos DENTRO da folha
//   (features/diet/register/); registrado → fecha e o toast sai depois.
// M11: toast, Alert, paywall e navegação só depois de a folha descer
// (useRunAfterSheetClose: onDismiss no iOS, senão SHEET_CLOSE_MS). As ações
// ficam numa FILA (várias podem esperar a mesma descida).
// Revisão do "+":
// • M-1 — enviando (passo "ocupado"), Voltar e o voltar do Android não fazem
//   nada: o passo não desmonta e a trava do envio não se perde.
// • M-2 — a resposta pertence à SESSÃO que enviou: se essa folha ainda está
//   aberta, ela fecha e o toast sai depois; se já fechou, só o toast (depois
//   da descida); se OUTRA folha abriu, nada fecha e o toast espera essa nova
//   folha sair da tela (nunca atrás do Modal). Vale para o erro tardio também.
// Medidas pelos tokens do tema (o teste-guarda da dieta cobre este arquivo).
// CP-R1 — redesign: alça, título grande e fundo da folha do kit (sheet/dim).
// "Copiar de outro dia" (Painel): grátis → fecha e abre o paywall
// 'pro_feature' (o mesmo do cadeado do Diário, nada vai à API); Pro → fecha e,
// depois da descida, abre o MESMO CopyDayPickerSheet do Diário (dias da
// janela de registro, sem o dia da folha) e copia o dia escolhido PARA o dia
// da folha pelo mesmo useCopyLogs (POST /food-logs/copy; toast e
// meal_logged {source:'copy'} de sempre, com entry 'register'). Nenhum evento novo.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  fonts,
  fontWeights,
  layoutFractions,
  opacities,
  sizes,
  spacing,
  surface,
  surfaceShadows,
  type LocalDate,
} from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useToday } from '../../hooks/useToday';
import { showToast, type ToastTone } from '../../utils/toast.events';
import { CopyDayPickerSheet } from '../../components/diary/CopyDayPickerSheet';
import { AppIcon } from '../../components/surface/icons';
import { useCopyLogs } from '../copy/useCopyLogs';
import { useRunAfterSheetClose } from '../diet/components/DietSheet';
import type { DietDayMealView } from '../diet/marking/dietDayView';
import { useDietMealMarker } from '../diet/marking/useDietMealMarker';
import { SavedMealLogStep } from '../diet/register/SavedMealLogStep';
import type { RegisterLogCallbacks } from '../diet/register/useRegisterLogSubmit';
import { UserFoodLogStep } from '../diet/register/UserFoodLogStep';
import { useTutorialBlockingSurface } from '../tutorial/useTutorialBlockingSurface';
import { QuickLogForm } from './QuickLogForm';
import { RegisterMenu } from './RegisterMenu';
import type { RegisterSession, RegisterStep } from './RegisterProvider';
import { WaterForm } from './WaterForm';

/** Telas da dieta que a folha pode abrir (estado vazio dos passos). */
export type RegisterDietScreen = 'UserFoods' | 'SavedMeals';

export interface RegisterSheetProps {
  /** null = fechada. */
  session: RegisterSession | null;
  onClose: () => void;
  onSelectBlend: () => void;
  /** Abre Meus alimentos / Refeições salvas (já com a folha fechada). */
  onOpenDietScreen: (screen: RegisterDietScreen) => void;
  /** CP-R1 — paywall do copiar (gatilho 'pro_feature', como no Diário). */
  onOpenCopyPaywall?: () => void;
}

const noop = () => undefined;

export function RegisterSheet({
  session: openSession,
  onClose,
  onSelectBlend,
  onOpenDietScreen,
  onOpenCopyPaywall = noop,
}: RegisterSheetProps) {
  const visible = openSession !== null;
  // Descendo, a folha continua com o conteúdo (senão some antes do fundo).
  const lastSession = useRef(openSession);
  if (openSession) lastSession.current = openSession;
  const session = openSession ?? lastSession.current;
  useTutorialBlockingSurface(visible);
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  // O passo pertence à abertura: uma folha nova nunca pisca o passo da anterior.
  const [chosen, setChosen] = useState<{ sessionId: string; step: RegisterStep } | null>(null);
  const initialStep = session?.initialStep ?? 'menu';
  const step = session && chosen?.sessionId === session.id ? chosen.step : initialStep;
  const setStep = (next: RegisterStep) => {
    if (session) setChosen({ sessionId: session.id, step: next });
  };
  const afterClose = useRunAfterSheetClose();
  const marker = useDietMealMarker();
  // CP-R1 — "Copiar de outro dia": o dia que RECEBE a cópia (o da folha).
  const { copy, isPro } = useCopyLogs(onOpenCopyPaywall, 'register');
  const [copyTarget, setCopyTarget] = useState<LocalDate | null>(null);
  const today = useToday();
  // "Voltar" de um passo com sub-passos (ex.: da quantidade para a busca).
  const backHandler = useRef<(() => boolean) | null>(null);
  const setBackHandler = useCallback((handler: (() => boolean) | null) => {
    backHandler.current = handler;
  }, []);

  // Ações que esperam a folha descer (toast, marcar, navegar), em ordem.
  const afterCloseQueue = useRef<Array<() => void>>([]);
  const flushAfterClose = useCallback(() => {
    const actions = afterCloseQueue.current;
    afterCloseQueue.current = [];
    actions.forEach(action => action());
  }, []);
  const runAfterClose = useCallback(
    (action: () => void) => {
      afterCloseQueue.current.push(action);
      afterClose.run(flushAfterClose);
    },
    [afterClose, flushAfterClose]
  );
  // Fechou com algo esperando (toast de uma sessão anterior): sai depois da descida.
  useEffect(() => {
    if (!visible && afterCloseQueue.current.length > 0) afterClose.run(flushAfterClose);
  }, [afterClose, flushAfterClose, visible]);

  // Sessão aberta AGORA (lida fora do render pelas respostas que chegam depois).
  const openSessionId = useRef<string | null>(openSession?.id ?? null);
  openSessionId.current = openSession?.id ?? null;

  // M-1: passo enviando (por sessão: uma folha nova nunca nasce ocupada).
  const busyRef = useRef<string | null>(null);
  const [busySessionId, setBusySessionId] = useState<string | null>(null);
  const busy = session !== null && busySessionId === session.id;

  // Uma saída por abertura: dois toques na mesma linha (antes de a folha
  // re-renderizar) não enfileiram a ação duas vezes.
  const finishedSessionId = useRef<string | null>(null);
  /** Fecha a folha; `action` (toast, marcar, navegar) roda depois de ela descer. */
  const finish = (action?: () => void) => {
    if (session && finishedSessionId.current === session.id) return;
    finishedSessionId.current = session?.id ?? null;
    onClose();
    if (action) runAfterClose(action);
  };

  /** Toast de uma sessão: nunca atrás de uma folha aberta. */
  const toastFor = useCallback(
    (message: string, tone?: ToastTone) => {
      const toast = () => showToast({ message, forceCustom: true, tone });
      if (openSessionId.current === null) runAfterClose(toast);
      // Outra folha na frente: espera ela fechar (o efeito acima agenda).
      else afterCloseQueue.current.push(toast);
    },
    [runAfterClose]
  );

  /** O que um passo de envio avisa, preso à sessão que enviou (M-2). */
  const logCallbacksFor = (sessionId: string): RegisterLogCallbacks => ({
    onBusyChange: next => {
      busyRef.current = next ? sessionId : null;
      setBusySessionId(next ? sessionId : null);
    },
    onLogged: message => {
      if (openSessionId.current === sessionId) {
        onClose();
        runAfterClose(() => showToast({ message, forceCustom: true }));
        return;
      }
      toastFor(message);
    },
    // CP-R9 (ajustes): a falha que chega depois de a folha fechar é erro.
    onLateError: message => toastFor(message, 'error'),
  });

  // Aberta pelo "+" de uma refeição não há Painel atrás: só fechar.
  const canGoBack = step !== 'menu' && initialStep === 'menu';
  const isBusyNow = () => session !== null && busyRef.current === session.id;
  const goBack = () => {
    if (isBusyNow()) return;
    if (backHandler.current?.()) return;
    setStep('menu');
  };
  const titles: Record<RegisterStep, string> = {
    menu: t('register.title'),
    quick: t('register.quick.title'),
    userFood: t('userFoods.title'),
    savedMeal: t('savedMeals.title'),
    water: t('register.water.title'),
  };
  const title = titles[step];

  const palette = colors.surface;
  const styles = StyleSheet.create({
    root: { flex: 1, justifyContent: 'flex-end' },
    backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: palette.dim },
    sheet: {
      maxHeight: layoutFractions.sheetMaxHeight,
      borderTopLeftRadius: surface.register.sheetRadius,
      borderTopRightRadius: surface.register.sheetRadius,
      backgroundColor: palette.sheet,
      borderWidth: sizes.hairline,
      borderColor: palette.sheetBorder,
      ...surfaceShadows.sheet,
    },
    handle: {
      alignSelf: 'center',
      width: surface.register.handleWidth,
      height: surface.register.handleHeight,
      marginTop: spacing.md,
      borderRadius: surface.register.handleHeight / 2,
      backgroundColor: palette.divider,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingTop: spacing.lg,
      paddingHorizontal: surface.screen.paddingX,
    },
    headerButton: {
      width: sizes.touchTarget,
      height: sizes.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    disabled: { opacity: opacities.disabled },
    title: {
      flex: 1,
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: surface.type.sheetTitle,
      lineHeight: surface.type.sheetTitleLineHeight,
      letterSpacing: surface.type.sheetTitleLetterSpacing,
      fontWeight: fontWeights.extrabold,
    },
    content: {
      paddingHorizontal: surface.screen.paddingX,
      paddingTop: spacing.lg,
      paddingBottom: insets.bottom + spacing['3xl'],
    },
  });

  return (
    <>
      <Modal
        transparent
        visible={visible}
        animationType="slide"
        onRequestClose={() => {
          if (!canGoBack) onClose();
          else goBack();
        }}
        onDismiss={afterClose.onDismiss}
        statusBarTranslucent
      >
        <KeyboardAvoidingView
          style={styles.root}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            style={styles.backdrop}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('register.close')}
            testID="register-backdrop"
          />
          {session ? (
            <View style={styles.sheet} testID="register-sheet" accessibilityViewIsModal>
              <View style={styles.handle} />
              <View style={styles.header}>
                {canGoBack ? (
                  <Pressable
                    testID="register-back"
                    accessibilityRole="button"
                    accessibilityLabel={t('register.back')}
                    accessibilityState={{ disabled: busy }}
                    disabled={busy}
                    onPress={goBack}
                    style={[styles.headerButton, busy && styles.disabled]}
                  >
                    <AppIcon name="back" size={sizes.iconLg} color={colors.text.primary} />
                  </Pressable>
                ) : null}
                <Text style={styles.title} accessibilityRole="header">
                  {title}
                </Text>
                <Pressable
                  testID="register-close"
                  accessibilityRole="button"
                  accessibilityLabel={t('register.close')}
                  onPress={onClose}
                  style={styles.headerButton}
                >
                  <AppIcon name="close" size={sizes.iconLg} color={colors.text.primary} />
                </Pressable>
              </View>
              <ScrollView
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled"
              >
                {step === 'menu' ? (
                  <RegisterMenu
                    localDate={session.localDate}
                    copyLocked={!isPro}
                    onSelectCopy={() => {
                      const toDate = session.localDate;
                      finish(isPro ? () => setCopyTarget(toDate) : onOpenCopyPaywall);
                    }}
                    onSelectDietMeal={(view: DietDayMealView) => {
                      const localDate = session.localDate;
                      finish(() => marker.tap(view, localDate));
                    }}
                    onSelectQuick={() => setStep('quick')}
                    onSelectUserFood={() => setStep('userFood')}
                    onSelectSavedMeal={() => setStep('savedMeal')}
                    onSelectWater={() => setStep('water')}
                    onSelectBlend={onSelectBlend}
                  />
                ) : null}
                {step === 'userFood' ? (
                  <UserFoodLogStep
                    key={session.id}
                    localDate={session.localDate}
                    initialMealSlot={session.mealSlot}
                    callbacks={logCallbacksFor(session.id)}
                    onOpenUserFoods={() => finish(() => onOpenDietScreen('UserFoods'))}
                    onBackHandler={setBackHandler}
                  />
                ) : null}
                {step === 'savedMeal' ? (
                  <SavedMealLogStep
                    key={session.id}
                    localDate={session.localDate}
                    initialMealSlot={session.mealSlot}
                    callbacks={logCallbacksFor(session.id)}
                    onOpenSavedMeals={() => finish(() => onOpenDietScreen('SavedMeals'))}
                    onBackHandler={setBackHandler}
                  />
                ) : null}
                {step === 'quick' ? (
                  <QuickLogForm
                    key={session.id}
                    clientRequestId={session.id}
                    localDate={session.localDate}
                    initialMealSlot={session.mealSlot}
                    onDone={onClose}
                  />
                ) : null}
                {step === 'water' ? (
                  <WaterForm key={session.id} localDate={session.localDate} onDone={onClose} />
                ) : null}
              </ScrollView>
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </Modal>
      {/* CP-R1 — fora do Modal da folha: só monta depois de ela descer. */}
      {copyTarget !== null ? (
        <CopyDayPickerSheet
          visible
          today={today}
          fromDate={copyTarget ?? today}
          title={t('copy.pickSourceTitle')}
          onPick={fromDate => {
            const toDate = copyTarget;
            setCopyTarget(null);
            if (toDate) void copy({ fromDate, toDate });
          }}
          onClose={() => setCopyTarget(null)}
        />
      ) : null}
    </>
  );
}
