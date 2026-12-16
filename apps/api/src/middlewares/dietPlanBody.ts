// apps/api/src/middlewares/dietPlanBody.ts
// CP-N3.1 — Limite de corpo PRÓPRIO do /diet-plan. A dieta máxima (decisão 7:
// DIET_MEALS_MAX refeições × DIET_OPTIONS_PER_MEAL_MAX opções ×
// DIET_ITEMS_PER_OPTION_MAX itens, textos no teto) passa de 250 KB e não
// cabe no limite padrão de 50 kb; o teto é DIET_PLAN_BODY_MAX_BYTES (shared).
// Mesmo mecanismo das rotas de imagem (index.ts): UM parser escolhido por
// req.path. Acima do teto → 413 'request/payload-too-large' (errorHandler).

import { DIET_PLAN_BODY_MAX_BYTES } from '@blendi/shared';
import express, { type RequestHandler } from 'express';

/** Caminhos (req.path no app) que usam o parser da dieta. */
export const DIET_PLAN_JSON_PAYLOAD_PATHS: ReadonlySet<string> = new Set(['/diet-plan']);

export const dietPlanJsonParser: RequestHandler = express.json({ limit: DIET_PLAN_BODY_MAX_BYTES });
