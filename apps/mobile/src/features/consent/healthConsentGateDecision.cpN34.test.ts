// CP-N3.4 (decisão 8; C3, C10) — Portão do consentimento decidido uma vez
// por sessão: a rede só conta no momento da decisão.
import {
  INITIAL_HEALTH_CONSENT_GATE_STATE,
  nextHealthConsentGateState,
  type HealthConsentGateInput,
  type HealthConsentGateState,
} from './healthConsentGateDecision';

const READY: HealthConsentGateInput = {
  userId: 'user-A',
  isAppBranchReady: true,
  needsHealthConsent: true,
  isNetworkKnown: true,
  isOnline: true,
};

function run(inputs: HealthConsentGateInput[]): HealthConsentGateState {
  return inputs.reduce(nextHealthConsentGateState, INITIAL_HEALTH_CONSENT_GATE_STATE);
}

describe('nextHealthConsentGateState', () => {
  it('precisa + rede confirmada → tela', () => {
    expect(run([READY]).branch).toBe('gate');
  });

  it.each([
    ['sem rede', { isOnline: false }],
    ['rede ainda não confirmada', { isNetworkKnown: false }],
    ['já respondeu', { needsHealthConsent: false }],
  ])('%s → app', (_label, patch) => {
    expect(run([{ ...READY, ...patch }]).branch).toBe('app');
  });

  it('antes de o ramo do app estar pronto (splash, onboarding) não decide', () => {
    expect(run([{ ...READY, isAppBranchReady: false }]).branch).toBe('undecided');
  });

  it('decidiu app: a rede voltando não muda (próxima abertura)', () => {
    expect(run([{ ...READY, isOnline: false }, READY]).branch).toBe('app');
  });

  it('decidiu tela: a rede caindo não muda; respondeu → app e não volta', () => {
    const offline = { ...READY, isOnline: false };
    expect(run([READY, offline]).branch).toBe('gate');
    expect(run([READY, { ...READY, needsHealthConsent: false }, READY]).branch).toBe('app');
  });

  it('outra conta decide de novo', () => {
    const state = run([{ ...READY, isOnline: false }, { ...READY, userId: 'user-B' }]);
    expect(state).toEqual({ userId: 'user-B', branch: 'gate' });
  });

  it('sem mudança devolve o mesmo objeto (o RootNavigator não re-renderiza à toa)', () => {
    const state = run([READY]);
    expect(nextHealthConsentGateState(state, { ...READY, isOnline: false })).toBe(state);
  });
});
