// CP-N1.2 — Id de envio (clientRequestId) dos registros que o app grava no
// servidor: UUID v4 em minúsculas. O mesmo id num reenvio (timeout, fila
// offline) faz o servidor devolver o registro já gravado em vez de duplicar.
//
// O generateRequestId de services/apiMonitoring.ts NÃO serve: é
// 'app-<tempo>-<aleatório>' (id de rastreio de requisição, não UUID). Aqui,
// 16 bytes do gerador seguro do expo-crypto (já dependência do app, também em
// config/storage.ts e pkce.utils.ts) com os bits de versão/variante da RFC 4122.

import * as Crypto from 'expo-crypto';

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Formata 16 bytes como UUID v4 (ajusta versão e variante). */
export function formatUuidV4(bytes: Uint8Array): string {
  if (bytes.length !== 16) {
    throw new RangeError('formatUuidV4: expected 16 bytes');
  }
  const b = Uint8Array.from(bytes);
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(b, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function generateClientRequestId(): string {
  return formatUuidV4(Crypto.getRandomBytes(16));
}

export function isClientRequestId(value: unknown): value is string {
  return typeof value === 'string' && UUID_V4_PATTERN.test(value.toLowerCase());
}
