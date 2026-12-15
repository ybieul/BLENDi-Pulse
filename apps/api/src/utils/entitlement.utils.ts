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
// CP-N0.4a: o mesmo teste de plano escrito como CONSULTA também mora aqui —
// FREE_PLAN_QUERY_FILTER e PRO_PLAN_QUERY_FILTER, usados nos filtros
// atômicos de cota (Pulse AI, Pantry) e no job do relatório semanal.
//
// REGRA: qualquer mudança na regra do plano (expiresAt, teste grátis,
// carência) muda JUNTOS getEntitlement, ENTITLEMENT_PROJECTION e os dois
// filtros. O teste entitlement.utils.test.ts confere que filtro e
// getEntitlement concordam e barra `isPro: false/true/{` escrito à mão em
// consulta fora daqui.

import { PLAN_PRO_REQUIRED_CODE } from '@blendi/shared';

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

// CP-N2.3: o valor mora no shared (o app trata o 403 pelo mesmo código).
export const PRO_REQUIRED_CODE = PLAN_PRO_REQUIRED_CODE;

// ─── CP-N0.4a: o plano como filtro de consulta ───────────────────────────────
//
// Forma: objetos congelados, espalhados no filtro (`{ _id, ...FREE_PLAN_QUERY_FILTER, ... }`),
// em vez de função. Hoje a regra não depende de nada (nem do relógio), então
// o filtro final fica idêntico ao que estava escrito à mão, na mesma posição.
// Se a regra um dia precisar do `now` (expiresAt), isto vira função e o
// TypeScript aponta TODOS os pontos de uso — é o efeito desejado.
//
// Espalhar exige que o filtro não tenha operador no topo ($or/$and/...): um
// `$or` daqui sobrescreveria o `$or` do filtro de quem usa (ex.: a prévia do
// Pantry). O teste confere; uma regra futura com `$or` precisa passar a ser
// combinada com `$and` nos pontos de uso.
//
// Campo ausente: `{ isPro: false }` NÃO casa com documento sem o campo, mas
// getEntitlement trata esse documento como grátis. Mantido como estava (o
// schema grava `isPro: false` por padrão na criação) — ver o relatório do
// CP-N0.4a.

/** Contas do plano grátis, como filtro de consulta. */
export const FREE_PLAN_QUERY_FILTER: Readonly<{ isPro: false }> = Object.freeze({ isPro: false as const });

/** Contas Pro, como filtro de consulta (= getEntitlement(doc).isPro === true). */
export const PRO_PLAN_QUERY_FILTER: Readonly<{ isPro: true }> = Object.freeze({ isPro: true as const });
