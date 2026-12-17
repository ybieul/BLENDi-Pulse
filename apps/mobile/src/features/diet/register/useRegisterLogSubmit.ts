// apps/mobile/src/features/diet/register/useRegisterLogSubmit.ts
// CP-N3.3 (Tarefa 6) — Envio dos passos "Meus alimentos" e "Refeições salvas"
// do "+" (logUserFoodOrQueue / logSavedMealOrQueue — dietLogActions.ts):
//
// • Trava SÍNCRONA em ref: dois toques no mesmo instante ainda veem o estado
//   antigo; só o primeiro envia. Gravado (ou na fila), a trava fica presa: um
//   toque na folha descendo não reenvia. Só a falha destrava.
// • Enquanto envia, a folha fica OCUPADA (`onBusyChange`, chamado na hora):
//   Voltar, voltar do Android e "Escolher outro" não fazem nada — senão o
//   passo desmontaria, a trava sumiria e um novo toque registraria de novo
//   com outro clientRequestId (revisão M-1).
// • Deu certo → `onLogged(mensagem)`: quem decide é o RegisterSheet (fecha a
//   SUA folha e mostra o toast depois; se a folha já fechou ou outra abriu,
//   só o toast, na hora certa — revisão M-2). "Registrado" ou, na fila,
//   register.queued ("Salvo — será enviado…", o "Aguardando envio").
// • Falhou → a mensagem fica DENTRO da folha, com o formulário preenchido
//   (toast sairia atrás do Modal). Se o passo já desmontou (folha fechada),
//   vai para `onLateError` — o RegisterSheet mostra o toast quando não houver
//   folha na frente.
//   DietServiceError → t(translationKey), ou o MOTIVO do item sem conta
//   (diet.unresolved.<reason>); DietLogNotComputableError → o motivo que a
//   tela conhece (`notComputableText`).
// • Nada do que foi registrado vai para log ou PostHog (o evento meal_logged
//   { source } sai do dietLogActions).

import { useCallback, useEffect, useRef, useState } from 'react';
import { readDietFieldIssues } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import type { TranslationKey } from '../../../locales/i18n';
import { isDietServiceError } from '../api/dietServiceError';
import { DietLogNotComputableError, type DietLogOutcome } from '../marking/dietLogActions';
import { dietUnresolvedMessageKey } from '../model/dietDraftValidation';

/** O que o passo avisa à folha do "+" (RegisterSheet). */
export interface RegisterLogCallbacks {
  /** Registrado (ou na fila). */
  onLogged: (message: string) => void;
  /** Erro que chegou com o passo já desmontado. */
  onLateError: (message: string) => void;
  /** Começou (true) / terminou com erro (false) um envio. */
  onBusyChange: (busy: boolean) => void;
}

export interface RegisterLogSubmit {
  isSaving: boolean;
  message: string | null;
  clearMessage: () => void;
  /** Envia uma vez (toque duplo é ignorado). */
  submit: (send: () => Promise<DietLogOutcome<unknown>>, notComputableText: string) => void;
}

/** Chave da mensagem de erro (sem dado do registro). */
export function registerLogErrorKey(error: unknown): TranslationKey {
  if (isDietServiceError(error)) {
    const reason = readDietFieldIssues(error.errors).find(issue => issue.reason !== undefined)?.reason;
    if (reason !== undefined) return dietUnresolvedMessageKey(reason) as TranslationKey;
    return error.translationKey;
  }
  return 'dietMark.errors.generic';
}

export function useRegisterLogSubmit({ onLogged, onLateError, onBusyChange }: RegisterLogCallbacks): RegisterLogSubmit {
  const { t } = useAppTranslation();
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const lockRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const submit = useCallback(
    (send: () => Promise<DietLogOutcome<unknown>>, notComputableText: string) => {
      if (lockRef.current) return;
      lockRef.current = true;
      onBusyChange(true);
      setIsSaving(true);
      setMessage(null);
      void send()
        .then(outcome => {
          onLogged(t(outcome.status === 'queued' ? 'register.queued' : 'register.saved'));
        })
        .catch((error: unknown) => {
          const text = error instanceof DietLogNotComputableError ? notComputableText : t(registerLogErrorKey(error));
          lockRef.current = false;
          onBusyChange(false);
          if (mountedRef.current) {
            setMessage(text);
            setIsSaving(false);
          } else {
            onLateError(text);
          }
        });
    },
    [onBusyChange, onLateError, onLogged, t],
  );

  const clearMessage = useCallback(() => setMessage(null), []);
  return { isSaving, message, clearMessage, submit };
}
