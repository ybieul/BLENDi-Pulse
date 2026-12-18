// apps/mobile/src/features/targets/api/targets.service.ts
// CP-N3.4 — Metas (decisão 1): rotas próprias, separadas do PATCH /users/me.
//   GET  /users/me/targets             modo, base da dieta, metas manuais, prévias e aviso único
//   PUT  /users/me/targets             { mode, basis?, manual?, confirmFloor? } → o mesmo estado
//   POST /users/me/targets/notice/ack  { code } — o aviso único foi visto
//
// Contrato = schemas do shared (schemas/targets.ts). Resposta fora do formato
// no GET é erro (a tela mostra "não deu para carregar" e fica no modo app);
// no PUT, o servidor JÁ gravou — devolve null e quem chama relê o GET.
// Erros: DietServiceError (o mesmo erro "rico" da dieta: guarda status,
// código e `data` — o 409 do piso traz { floorKcal, calories }). Nada de meta,
// peso ou idade em log, Sentry ou PostHog: a mensagem é só a técnica.

import {
  ackTargetNoticeSchema,
  putTargetsSchema,
  targetsStateResponseSchema,
  type PutTargetsInput,
  type TargetNoticeCode,
  type TargetsStateResponse,
} from '@blendi/shared';

import { api } from '../../../config/api';
import { DietServiceError, toDietServiceError } from '../../diet/api/dietServiceError';

interface ApiEnvelope<T> {
  success: true;
  data: T;
}

/** Resposta 2xx fora do contrato (API mais velha ou quebrada). */
function contractError(): DietServiceError {
  return new DietServiceError(
    'Unexpected targets response.',
    'errors.network_internal_server_error',
    undefined,
    undefined,
    undefined,
    [],
    false,
    true,
  );
}

/** GET /users/me/targets — o estado das metas (validado pelo schema do shared). */
export async function getTargetsState(): Promise<TargetsStateResponse> {
  let body: unknown;
  try {
    const response = await api.get<ApiEnvelope<unknown>>('/users/me/targets');
    body = response.data?.data;
  } catch (error) {
    throw toDietServiceError(error);
  }
  const parsed = targetsStateResponseSchema.safeParse(body);
  if (!parsed.success) throw contractError();
  return parsed.data.targets;
}

/**
 * PUT /users/me/targets — troca o modo/base/metas manuais. O corpo passa pelo
 * schema do shared antes de sair (erro local = bug da tela, nunca vai à rede).
 * Devolve o estado novo, ou null se o 2xx veio fora do formato.
 */
export async function putTargets(input: PutTargetsInput): Promise<TargetsStateResponse | null> {
  const body = putTargetsSchema.safeParse(input);
  if (!body.success) throw contractError();
  try {
    const response = await api.put<ApiEnvelope<unknown>>('/users/me/targets', body.data);
    const parsed = targetsStateResponseSchema.safeParse(response.data?.data);
    return parsed.success ? parsed.data.targets : null;
  } catch (error) {
    throw toDietServiceError(error);
  }
}

/** POST /users/me/targets/notice/ack — o aviso único foi mostrado. */
export async function ackTargetNotice(code: TargetNoticeCode): Promise<void> {
  try {
    await api.post('/users/me/targets/notice/ack', ackTargetNoticeSchema.parse({ code }));
  } catch (error) {
    throw toDietServiceError(error);
  }
}
