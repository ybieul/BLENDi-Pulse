// apps/mobile/src/hooks/useToday.ts
// CP-N2.1 — "Hoje" do app, que VIRA SOZINHO: o LocalDate de hoje no fuso do
// APARELHO (todayLocalDate do shared — o mesmo critério com que o app carimba
// o dia de cada registro: blend, água, comida).
//
// Antes, cada tela calculava a janela de datas uma vez num useMemo que só
// dependia do fuso: com o app aberto na virada da meia-noite (ou voltando do
// segundo plano no dia seguinte), a tela continuava pedindo o dia de ontem.
//
// Como vira:
//   • um timer até a próxima meia-noite LOCAL (startOfLocalDayUtc do dia
//     seguinte — certo em dias de 23 h e 25 h), refeito a cada virada;
//   • ao voltar ao primeiro plano (AppState 'active') o dia é relido e o
//     timer refeito (o fuso pode ter mudado numa viagem);
//   • no segundo plano o timer é DESLIGADO (nada roda escondido);
//   • um relógio só para o app inteiro (useSyncExternalStore): várias telas
//     usando o hook não criam vários timers. Sem ninguém usando, para tudo.
//
// Quem põe a data na chave do React Query (['nutritionDay', hoje],
// ['blendHistory', hoje, 7]...) ganha a busca nova de graça na virada.

import { useSyncExternalStore } from 'react';
import { AppState, type AppStateStatus, type NativeEventSubscription } from 'react-native';
import { addDays, startOfLocalDayUtc, todayLocalDate, type LocalDate } from '@blendi/shared';

/** Folga depois da meia-noite: o timer nunca acorda um instante antes da virada. */
export const MIDNIGHT_MARGIN_MS = 1_000;
/** Piso do timer (evita laço apertado se o relógio do aparelho pular). */
const MIN_TIMER_MS = 1_000;

let timeZoneOverrideForTests: string | null = null;

/** Fuso IANA do aparelho; ilegível → 'UTC' (nunca lança). */
export function readDeviceTimeZone(): string {
  if (timeZoneOverrideForTests !== null) return timeZoneOverrideForTests;
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' && zone.length > 0 ? zone : 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Hoje no fuso do aparelho (fuso inválido → UTC). */
export function readDeviceToday(now: Date = new Date(), timeZone: string = readDeviceTimeZone()): LocalDate {
  try {
    return todayLocalDate(timeZone, now);
  } catch {
    return todayLocalDate('UTC', now);
  }
}

/** Milissegundos de `now` até a próxima meia-noite local de `timeZone` (+ folga). */
export function msUntilNextLocalMidnight(now: Date, timeZone: string): number {
  let zone = timeZone;
  let today: LocalDate;
  try {
    today = todayLocalDate(zone, now);
  } catch {
    zone = 'UTC';
    today = todayLocalDate(zone, now);
  }
  const next = startOfLocalDayUtc(addDays(today, 1), zone).getTime();
  return Math.max(MIN_TIMER_MS, next - now.getTime() + MIDNIGHT_MARGIN_MS);
}

// ─── Relógio único (store externo) ───────────────────────────────────────────

let current: LocalDate | null = null;
const listeners = new Set<() => void>();
let midnightTimer: ReturnType<typeof setTimeout> | null = null;
let appStateSubscription: NativeEventSubscription | null = null;

function emitIfChanged(): void {
  const next = readDeviceToday(new Date(), readDeviceTimeZone());
  if (next === current) return;
  current = next;
  listeners.forEach(listener => listener());
}

function clearMidnightTimer(): void {
  if (midnightTimer !== null) {
    clearTimeout(midnightTimer);
    midnightTimer = null;
  }
}

function scheduleMidnight(): void {
  clearMidnightTimer();
  midnightTimer = setTimeout(() => {
    midnightTimer = null;
    emitIfChanged();
    scheduleMidnight();
  }, msUntilNextLocalMidnight(new Date(), readDeviceTimeZone()));
}

function handleAppState(state: AppStateStatus): void {
  if (state === 'active') {
    emitIfChanged();
    scheduleMidnight();
  } else if (state === 'background') {
    // Nada roda em segundo plano: a volta ao app relê o dia.
    clearMidnightTimer();
  }
}

function start(): void {
  appStateSubscription = AppState.addEventListener('change', handleAppState);
  emitIfChanged();
  if (AppState.currentState !== 'background') scheduleMidnight();
}

function stop(): void {
  clearMidnightTimer();
  appStateSubscription?.remove();
  appStateSubscription = null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stop();
  };
}

function getSnapshot(): LocalDate {
  if (current === null) current = readDeviceToday(new Date(), readDeviceTimeZone());
  return current;
}

/** Hoje (LocalDate, fuso do aparelho), atualizado na meia-noite e na volta ao app. */
export function useToday(): LocalDate {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Só para testes: fixa o fuso do "aparelho" (null = o real). */
export function setDeviceTimeZoneForTests(timeZone: string | null): void {
  timeZoneOverrideForTests = timeZone;
}

/** Só para testes: zera o relógio entre casos. */
export function resetTodayClockForTests(): void {
  stop();
  listeners.clear();
  current = null;
}
