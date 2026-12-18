// apps/mobile/src/features/consent/healthConsentGateDecision.ts
// CP-N3.4 (decisão 8; C3, C10) — "Mostra a tela única do consentimento ou o
// app?", decidido UMA vez por sessão (por conta, por abertura do app).
//
// Antes o ramo seguia a rede o tempo todo (needsHealthConsent && isOnline):
//   • na abertura offline a tela piscava — o network.store começa "online"
//     até o NetInfo responder;
//   • com o AppFlow já montado, a rede voltando trocava o ramo e desmontava
//     o app inteiro (pilhas, telas abertas, rascunhos).
//
// Agora:
//   • a decisão só é tomada quando o ramo do app seria mostrado (sessão
//     restaurada, conta logada, fora do onboarding) — antes disso fica
//     "indecisa" e nada muda;
//   • precisa do consentimento + rede CONFIRMADA pelo NetInfo → tela; em
//     qualquer outro caso (sem rede, rede ainda não confirmada, sessão sem
//     token, já respondeu) → app;
//   • decidiu "app" → fica "app" até o fim da sessão (se a rede voltar
//     depois, a tela aparece na próxima abertura) — o AppFlow nunca é
//     desmontado por causa da rede;
//   • decidiu "tela" → fica na tela até o usuário responder (a rede caindo
//     não tira a tela; ela mesma trata o erro de envio). Respondeu → "app".
//   • trocou de conta (ou saiu) → decide de novo.

export type HealthConsentGateBranch = 'undecided' | 'gate' | 'app';

export interface HealthConsentGateState {
  /** Conta a que a decisão pertence; null = sem conta. */
  userId: string | null;
  branch: HealthConsentGateBranch;
}

export interface HealthConsentGateInput {
  userId: string | null;
  /** O ramo do app seria mostrado agora (logado, sessão restaurada, fora do onboarding). */
  isAppBranchReady: boolean;
  /** Conta sem resposta ao consentimento e com a sessão de pé (token). */
  needsHealthConsent: boolean;
  /** O NetInfo já respondeu nesta abertura (o estado inicial do store é só um palpite). */
  isNetworkKnown: boolean;
  isOnline: boolean;
}

export const INITIAL_HEALTH_CONSENT_GATE_STATE: HealthConsentGateState = { userId: null, branch: 'undecided' };

export function nextHealthConsentGateState(
  previous: HealthConsentGateState,
  input: HealthConsentGateInput
): HealthConsentGateState {
  // Outra conta (ou saiu): a decisão anterior não vale para ela.
  const current: HealthConsentGateState = previous.userId === input.userId
    ? previous
    : { userId: input.userId, branch: 'undecided' };

  if (current.branch === 'app') return current;
  if (current.branch === 'gate') {
    // Respondeu (ou a sessão perdeu o token): libera o app de vez.
    return input.needsHealthConsent ? current : { ...current, branch: 'app' };
  }
  if (!input.isAppBranchReady) return current;

  const showGate = input.needsHealthConsent && input.isNetworkKnown && input.isOnline;
  return { ...current, branch: showGate ? 'gate' : 'app' };
}
