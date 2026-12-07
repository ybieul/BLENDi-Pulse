// apps/api/src/utils/entitlement.utils.ts
// CP-N0.4 — Pro ou grátis: decidido SÓ aqui.
//
// Hoje a fonte é o campo User.isPro, gravado pelo webhook do RevenueCat e
// pela verificação de compra (únicos lugares que ESCREVEM o campo). Todo o
// resto do servidor LÊ o plano por getEntitlement — o teste
// entitlement.utils.test.ts falha se alguém voltar a ler `.isPro` direto.
//
// Futuro (sem implementar): `source` (loja, cortesia, teste grátis) e
// `expiresAt` (Pro que vence sem depender do webhook). Quando entrarem,
// acrescente os campos em ENTITLEMENT_PROJECTION — toda consulta que busca o
// plano no banco usa essa projeção — e mude só esta função.
//
// Atenção: alguns filtros atômicos de cota ainda filtram `isPro: false` no
// próprio banco (pulseAi/pantryScanner controllers). Eles são o mesmo teste
// de plano escrito como consulta; se a regra daqui mudar, eles também mudam.

/** Campos do usuário que decidem o plano — use em todo .select() que alimenta getEntitlement. */
export const ENTITLEMENT_PROJECTION = { isPro: 1 } as const;

export interface EntitlementSource {
  isPro?: boolean | null;
}

export interface Entitlement {
  isPro: boolean;
  // Futuro: source?: 'store' | 'promo' | 'trial'; expiresAt?: Date | null;
}

/** Plano da conta. Conta ausente ou sem o campo = grátis. */
export function getEntitlement(user: EntitlementSource | null | undefined): Entitlement {
  return { isPro: user?.isPro === true };
}

export const PRO_REQUIRED_CODE = 'plan/pro-required';
