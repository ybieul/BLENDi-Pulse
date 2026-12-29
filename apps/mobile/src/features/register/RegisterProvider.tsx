// CP-N2.2 — Dono do "+ Registrar": decide o que o botão faz e hospeda a folha.
//
// UMA folha (um Modal) para o Painel, o registro rápido e a água: trocar de
// passo dentro dela, em vez de fechar um Modal e abrir outro, evita o caso do
// iOS em que a segunda janela não aparece. O estado vive aqui dentro do
// AppFlow: sai da conta, some tudo.
//
// CP-N3.3 (Tarefa 6) — passos novos: Meus alimentos e Refeições salvas (dentro
// da folha); o estado vazio deles abre a tela do N3.2 na aba Diário.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard } from 'react-native';
import { useNavigation, type NavigationProp, type ParamListBase } from '@react-navigation/native';
import type { LocalDate, MealSlot } from '@blendi/shared';

import type { RootStackParamList } from '../../navigation/types';
import { useBlendStore } from '../../store/blend.store';
import { hasUnfinishedBlend } from '../../utils/blendTimer.utils';
import { createBlendSubmissionIds } from '../../utils/pendingBlends.utils';
import { generateClientRequestId } from '../../utils/clientRequestId.utils';
import { SHEET_CLOSE_MS } from '../../utils/sheetTiming';
import { openPaywall } from '../../utils/paywall.utils';
import { RegisterSheet, type RegisterDietScreen } from './RegisterSheet';
import { RegisterContext, type QuickLogTarget } from './registerContext';

/** Tempo da folha descendo: até lá ela ainda conta como na tela. */
export const REGISTER_SHEET_CLOSE_MS = SHEET_CLOSE_MS;

export type RegisterStep = 'menu' | 'quick' | 'userFood' | 'savedMeal' | 'water';

/** Uma abertura da folha: dia e ids fixados aqui e mantidos até fechar. */
export interface RegisterSession {
  id: string;
  /** Passo em que abriu ('quick' = veio do "+" de uma refeição, sem Painel). */
  initialStep: 'menu' | 'quick';
  localDate: LocalDate;
  mealSlot: MealSlot;
}

export function RegisterProvider({ children }: { children: ReactNode }) {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const [session, setSession] = useState<RegisterSession | null>(null);
  const [isSheetPresented, setIsSheetPresented] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const open = useCallback((initialStep: RegisterSession['initialStep'], target?: QuickLogTarget) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
    Keyboard.dismiss();
    // O mesmo dia e a mesma refeição da hora que o blend usa.
    const now = createBlendSubmissionIds();
    setSession({
      id: generateClientRequestId(),
      initialStep,
      localDate: target?.localDate ?? now.localDate,
      mealSlot: target?.mealSlot ?? now.mealSlot,
    });
    setIsSheetPresented(true);
  }, []);

  const close = useCallback(() => {
    setSession(null);
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      setIsSheetPresented(false);
    }, REGISTER_SHEET_CLOSE_MS);
  }, []);

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  const goToBlend = useCallback(() => {
    // O mesmo caminho das notificações: raiz → abas → Blend.
    navigation.navigate('AppFlow', { screen: 'Blend' });
  }, [navigation]);

  const openDietScreen = useCallback(
    (screen: RegisterDietScreen) => {
      // Por cima do Diário (initial: false): voltar leva ao Diário.
      navigation.navigate('AppFlow', { screen: 'Track', params: { screen, initial: false } });
    },
    [navigation],
  );

  const pressRegister = useCallback(() => {
    if (hasUnfinishedBlend(useBlendStore.getState())) {
      goToBlend();
      return;
    }
    open('menu');
  }, [goToBlend, open]);

  // CP-R1 — cadeado do "Copiar de outro dia": o mesmo gatilho do Diário.
  const openCopyPaywall = useCallback(
    () => openPaywall(navigation as unknown as NavigationProp<ParamListBase>, 'pro_feature'),
    [navigation],
  );

  const openQuickLog = useCallback((target: QuickLogTarget) => open('quick', target), [open]);

  const value = useMemo(
    () => ({ pressRegister, openQuickLog, isSheetPresented }),
    [isSheetPresented, openQuickLog, pressRegister],
  );

  return (
    <RegisterContext.Provider value={value}>
      {children}
      <RegisterSheet
        session={session}
        onClose={close}
        onSelectBlend={() => {
          close();
          goToBlend();
        }}
        onOpenDietScreen={openDietScreen}
        onOpenCopyPaywall={openCopyPaywall}
      />
    </RegisterContext.Provider>
  );
}
