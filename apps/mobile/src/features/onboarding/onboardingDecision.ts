// apps/mobile/src/features/onboarding/onboardingDecision.ts
// CP-N3.4 (decisão 10; riscos C1–C4) — Regra ÚNICA de "abre o onboarding ou o
// app?", usada pelo auth.store no login, no cadastro, no Google, na Apple e
// na restauração da sessão (antes de sair do splash).
//
// Quem manda é o servidor (`onboardingStatus` do usuário):
//   • completed → app (e a marca do aparelho vira "concluído", como cache);
//   • pending   → onboarding (conta nova que ainda não concluiu, em qualquer
//                 aparelho — antes só o aparelho do cadastro sabia, C1). EXCEÇÃO:
//                 a marca DESTE aparelho diz "concluído" → o usuário terminou
//                 aqui e o PATCH completingOnboarding se perdeu (rede caiu no
//                 fim, app fechado) → app + migração preguiçosa, como no
//                 unknown. Sem isso o usuário ficaria preso refazendo o fluxo;
////   • unknown   → conta antiga (o campo não existe no servidor): vale a marca
//                 do aparelho. Marca "concluído" → app + migração preguiçosa
//                 (PATCH completingOnboarding); marca "pendente" → onboarding;
//                 sem marca → app (nunca prende).
// Sem resposta (offline, GET /users/me falhou, API anterior ao campo): segue
// o cache do aparelho. Falta de resposta NUNCA manda para o onboarding (C2,
// C3) — só a marca "pendente" já gravada (ou a conta acabou de ser criada).

import type { OnboardingStatus } from '@blendi/shared';

/** Marca do aparelho, por conta (`onboarding_completed:<id>`). null = nenhuma. */
export type OnboardingDeviceMark = 'completed' | 'pending' | null;

export interface OnboardingDecisionInput {
  /** Status do servidor; undefined = a resposta não chegou ou não trouxe o campo. */
  serverStatus: OnboardingStatus | undefined;
  deviceMark: OnboardingDeviceMark;
  /** A conta acabou de ser criada nesta sessão (cadastro, ou Google/Apple com isNewUser). */
  isNewAccount?: boolean;
}

export interface OnboardingDecision {
  showOnboarding: boolean;
  /** Marca para gravar no aparelho (cache da resposta); null = não mexe. */
  markToStore: OnboardingDeviceMark;
  /** Conta antiga com marca "concluído": avisar o servidor (melhor esforço). */
  migrateCompletion: boolean;
}

export function decideOnboarding({ serverStatus, deviceMark, isNewAccount = false }: OnboardingDecisionInput): OnboardingDecision {
  switch (serverStatus) {
    case 'completed':
      return { showOnboarding: false, markToStore: 'completed', migrateCompletion: false };
    case 'pending':
      if (deviceMark === 'completed') return { showOnboarding: false, markToStore: null, migrateCompletion: true };
      return { showOnboarding: true, markToStore: 'pending', migrateCompletion: false };
    case 'unknown':
      if (deviceMark === 'completed') return { showOnboarding: false, markToStore: null, migrateCompletion: true };
      return { showOnboarding: deviceMark === 'pending', markToStore: null, migrateCompletion: false };
    default:
      if (isNewAccount) return { showOnboarding: true, markToStore: 'pending', migrateCompletion: false };
      return { showOnboarding: deviceMark === 'pending', markToStore: null, migrateCompletion: false };
  }
}
