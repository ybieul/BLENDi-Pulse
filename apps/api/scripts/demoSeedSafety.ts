// apps/api/scripts/demoSeedSafety.ts
// CP-N4.0 — Importado PRIMEIRO pelo seed-demo-data.ts (antes de qualquer
// módulo da API), para o processo do seed:
//   • ler o .env (dotenv) — nenhum valor é impresso;
//   • ficar SEM PostHog: a chave vira texto vazio antes de config/env.ts
//     ler (o dotenv de lá não sobrescreve variável já definida; o env trata
//     vazio como ausente; o analytics.service não cria o cliente e nenhum
//     evento sai);
//   • ficar SEM rede fora do banco: fetch bloqueado — o push de "subiu de
//     nível" (xp.service) falha calado no próprio catch do serviço e
//     nenhuma notificação chega ao aparelho. O driver do Mongo não usa fetch.
import 'dotenv/config';

process.env.POSTHOG_API_KEY = '';

globalThis.fetch = (async () => {
  throw new Error('Rede bloqueada no seed de demonstração.');
}) as typeof fetch;
