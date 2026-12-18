// apps/mobile/src/features/onboarding/postOnboardingIntent.ts
// CP-N3.4 — "Cadastrar minha dieta agora" do fim do onboarding.
//
// A tela final do onboarding não enxerga as rotas do app (o AppFlow só monta
// quando o RootNavigator troca de ramo). Ela deixa aqui uma intenção, da
// conta, e a Home a consome na primeira vez que monta (abre Minha dieta por
// cima do Diário). Só memória: fechar o app no meio esquece — a pessoa abre
// a Minha dieta pelo Diário. Sai no logout/exclusão (clearAccountDeviceData).

export type PostOnboardingIntent = 'dietPlan';

let pending: { userId: string | null; intent: PostOnboardingIntent } | null = null;

export function setPostOnboardingIntent(userId: string | null, intent: PostOnboardingIntent): void {
  pending = { userId, intent };
}

/** Devolve e apaga a intenção da conta `userId` (de outra conta: só apaga). */
export function takePostOnboardingIntent(userId: string | null): PostOnboardingIntent | null {
  const current = pending;
  pending = null;
  if (!current || current.userId !== userId) return null;
  return current.intent;
}

export function clearPostOnboardingIntent(): void {
  pending = null;
}
