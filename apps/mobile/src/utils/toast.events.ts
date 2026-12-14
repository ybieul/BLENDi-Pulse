import { Platform, ToastAndroid } from 'react-native';

const IOS_TOAST_DURATION_MS = 3200;

export interface ToastAction {
  label: string;
  onPress: () => void;
}

export interface ToastOptions {
  title?: string;
  message: string;
  duration?: number | null;
  action?: ToastAction;
  dismissOnPress?: boolean;
  forceCustom?: boolean;
  /** CP-N2.1 — chave para fechar este toast por código (ex.: "Desfazer" vencido). */
  key?: string;
}

export interface ToastPayload {
  id: number;
  /** CP-N2.1 — quem abriu o toast pode fechá-lo por esta chave (dismissToastByKey). */
  key?: string;
  title?: string;
  message: string;
  duration: number | null;
  action?: ToastAction;
  dismissOnPress?: boolean;
}

type ToastListener = (payload: ToastPayload) => void;
type ToastDismissListener = (key: string) => void;

const toastListeners = new Set<ToastListener>();
const dismissListeners = new Set<ToastDismissListener>();

let lastToastId = 0;
/** Ids crescentes: dois toasts no mesmo milissegundo não se confundem. */
function nextToastId(): number {
  lastToastId = Math.max(lastToastId + 1, Date.now());
  return lastToastId;
}

/** CP-N2.1 — Fecha o toast aberto com esta chave (se ainda for o da tela). */
export function dismissToastByKey(key: string): void {
  dismissListeners.forEach(listener => listener(key));
}

export function subscribeToToastDismissals(listener: ToastDismissListener): () => void {
  dismissListeners.add(listener);
  return () => {
    dismissListeners.delete(listener);
  };
}

function emitToast(payload: ToastPayload): void {
  toastListeners.forEach((listener) => {
    listener(payload);
  });
}

export function subscribeToToasts(listener: ToastListener): () => void {
  toastListeners.add(listener);

  return () => {
    toastListeners.delete(listener);
  };
}

function normalizeToastOptions(
  input: string | ToastOptions,
  duration?: number
): ToastOptions {
  if (typeof input === 'string') {
    return {
      message: input,
      duration,
    };
  }

  return input;
}

export function showToast(input: string | ToastOptions, duration = IOS_TOAST_DURATION_MS): void {
  const options = normalizeToastOptions(input, duration);
  const toastDuration = options.duration ?? IOS_TOAST_DURATION_MS;

  if (Platform.OS === 'android' && options.forceCustom !== true) {
    ToastAndroid.show(options.message, toastDuration >= 3500 ? ToastAndroid.LONG : ToastAndroid.SHORT);
    return;
  }

  emitToast({
    id: nextToastId(),
    key: options.key,
    title: options.title,
    message: options.message,
    duration: toastDuration,
    action: options.action,
    dismissOnPress: options.dismissOnPress,
  });
}

export function showPersistentToast(message: string, action: ToastAction): void {
  emitToast({
    id: nextToastId(),
    message,
    duration: null,
    action,
  });
}