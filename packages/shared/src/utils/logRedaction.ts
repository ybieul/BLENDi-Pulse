// packages/shared/src/utils/logRedaction.ts
// CP-N0.1 — Redator único do que sai para log e monitoramento.
//
// Usado pela API (logger do Railway, via utils/logSafety.utils.ts) e pelo app
// (erros enviados ao PostHog, inclusive pelo before_send). Regra: o que sai
// nunca leva dado da conta (e-mail, nome, tokens), dado de saúde (alergias,
// dieta, metas, peso, altura, nascimento, alimentos e refeições), conversa do
// Pulse AI, corpo/cabeçalho/query de requisição nem imagem em base64.
//
// Duas camadas:
//   • redactSensitiveText: mascara padrões dentro de um texto livre
//     (mensagem e stack de erro).
//   • redactSensitiveFields: percorre um objeto e troca o VALOR de qualquer
//     campo com nome sensível por '[redacted]' (o nome do campo fica, para
//     saber que ele existia), além de passar toda string pelo redator de texto.
//
// Melhor esforço por definição: nenhuma das funções lança.

export const REDACTED = '[redacted]';

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// JWT (eyJ...).
const JWT_PATTERN = /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g;
// Cabeçalho Authorization copiado para uma mensagem.
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const EXPO_PUSH_TOKEN_PATTERN = /Expo(nent)?PushToken\[[^\]]+\]/g;
// Usuário e senha em URI de conexão (mongodb+srv://user:pass@host).
const URI_CREDENTIALS_PATTERN = /\/\/[^/\s:@]+:[^@\s/]+@/g;
// Imagem embutida (data URI) e blocos longos de base64/hex/tokens opacos.
const DATA_URI_PATTERN = /data:[\w.+-]+\/[\w.+-]+;base64,[A-Za-z0-9+/=_-]*/g;
const LONG_BLOB_PATTERN = /[A-Za-z0-9+/_=-]{64,}/g;
// Caminho de arquivo (stack trace) também casa com o padrão acima, porque
// base64 usa "/". Caminho tem segmentos curtos; base64 real raramente tem.
const MAX_PATH_SEGMENT_LENGTH = 40;

function redactLongBlob(match: string): string {
  const segments = match.split('/');
  const looksLikePath = segments.length > 2 && segments.every(segment => segment.length <= MAX_PATH_SEGMENT_LENGTH);
  return looksLikePath ? match : '[blob]';
}
// Query string (com pelo menos um "chave=valor"): pode levar e-mail, token, filtros.
const QUERY_STRING_PATTERN = /\?[^\s"'#?]*=[^\s"'#]*/g;
// "password=...", "token: ...", "api_key=..." soltos numa mensagem.
const SECRET_ASSIGNMENT_PATTERN = /\b(password|passwd|secret|token|api[_-]?key|authorization)(\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s,;&]+)/gi;

export interface RedactTextOptions {
  /** Corta o texto já mascarado neste tamanho (padrão: sem corte). */
  maxLength?: number;
}

/** Mascara e-mail, tokens, credenciais, base64 e query string num texto que vai para log. */
export function redactSensitiveText(text: string, options: RedactTextOptions = {}): string {
  try {
    const redacted = String(text)
      .replace(URI_CREDENTIALS_PATTERN, '//[credentials]@')
      .replace(DATA_URI_PATTERN, '[base64]')
      .replace(EMAIL_PATTERN, '[email]')
      .replace(JWT_PATTERN, '[token]')
      .replace(BEARER_PATTERN, 'Bearer [token]')
      .replace(EXPO_PUSH_TOKEN_PATTERN, '[push-token]')
      .replace(SECRET_ASSIGNMENT_PATTERN, (_match, key: string, separator: string) => `${key}${separator}${REDACTED}`)
      .replace(QUERY_STRING_PATTERN, '?[query]')
      .replace(LONG_BLOB_PATTERN, redactLongBlob);

    const { maxLength } = options;
    if (maxLength !== undefined && maxLength > 0 && redacted.length > maxLength) {
      return `${redacted.slice(0, maxLength)}…[truncated]`;
    }
    return redacted;
  } catch {
    return REDACTED;
  }
}

// Nomes de campo comparados sem maiúsculas, "_" ou "-" (allergies, dietary_preferences…).
const SENSITIVE_FIELD_NAMES = new Set([
  // Conta e credenciais
  'email', 'emails', 'name', 'firstname', 'lastname', 'fullname', 'username', 'displayname',
  'phone', 'phonenumber', 'address', 'ip', 'ipaddress', 'useragent',
  'password', 'newpassword', 'currentpassword', 'otp', 'otpcode', 'verificationcode', 'resetcode',
  'token', 'accesstoken', 'refreshtoken', 'idtoken', 'identitytoken', 'authorizationcode', 'pushtoken',
  'authorization', 'cookie', 'setcookie', 'apikey', 'secret',
  // Requisição/resposta HTTP
  'headers', 'body', 'requestbody', 'responsebody', 'request', 'response', 'config', 'query', 'querystring',
  // Saúde e perfil
  'allergies', 'allergy', 'allergens', 'allergen', 'diet', 'diets', 'dietarypreferences', 'dietarypreference',
  'goal', 'goals', 'weight', 'height', 'birthdate', 'dateofbirth', 'dob', 'age', 'gender', 'sex',
  'bodyfat', 'targetweight', 'weightlossgoal',
  // Conversa do Pulse AI
  'message', 'messages', 'content', 'prompt', 'systemprompt', 'usermessage', 'prefilledmessage', 'transcript',
  // Imagens
  'image', 'imagebase64', 'base64', 'photo', 'profilephoto', 'picture', 'avatar',
  // Alimentação (contador de calorias: dado de saúde)
  'food', 'foods', 'foodname', 'foodnames', 'meal', 'meals', 'mealname', 'ingredient', 'ingredients',
  'recipe', 'recipes', 'recipetitle', 'recipename', 'notes',
  // CP-N0.4 — valores nutricionais (contador de calorias). Não entra
  // `nutrient`: o log do requestCheck usa esse campo com o NOME do nutriente
  // ('protein'), não com o valor.
  'calorie', 'calories', 'kcal', 'protein', 'proteins', 'carb', 'carbs', 'carbohydrate', 'carbohydrates',
  'fat', 'fats', 'fiber', 'fibre', 'sugar', 'sugars', 'sodium', 'macro', 'macros', 'nutrition', 'nutrients',
  'portion', 'portions', 'serving', 'servings',
  // CP-N1.1 — registro de refeição (FoodLog) e meta do dia (DailyTarget).
  'foodlog', 'foodlogs', 'fooditem', 'fooditems', 'totals', 'quantity', 'quantities', 'resolvedgrams', 'resolvedml',
  'dailytarget', 'dailytargets', 'dailycalorietarget', 'dailyproteintarget', 'dailycarbtarget', 'dailyfattarget',
  'dailyhydrationtarget',
  // CP-N3.4 (C12) — corpo, consentimento, onboarding e metas. Escritos já
  // NORMALIZADOS (minúsculas, sem "_"/"-"): a comparação usa
  // normalizeFieldName, então biologicalSex, biological_sex e
  // biological-sex casam com 'biologicalsex'.
  'biologicalsex', 'activitylevel', 'weightgoal', 'weighthistory', 'imc', 'hasrealbodyprofile',
  'alcoholageconfirmed', 'healthdataconsent', 'planfollowing', 'onboardingcompletedat', 'manualtargets',
  'floorconfirmedfor', 'floorconfirmedat', 'isminor', 'minor', 'birthdatesetat', 'caloriefloor',
  'maintenancekcal',
]);
const SENSITIVE_FIELD_SUFFIXES = ['token', 'password', 'secret', 'email', 'base64', 'apikey'];

function normalizeFieldName(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Campo cujo valor nunca sai para log/monitoramento. */
export function isSensitiveFieldName(key: string): boolean {
  const normalized = normalizeFieldName(key);
  return SENSITIVE_FIELD_NAMES.has(normalized) || SENSITIVE_FIELD_SUFFIXES.some(suffix => normalized.endsWith(suffix));
}

export interface RedactFieldsOptions extends RedactTextOptions {
  /** Campos que passam mesmo com nome sensível (ex.: `token` do PostHog). */
  allowKeys?: readonly string[];
  /** Profundidade máxima percorrida (padrão 5); abaixo disso vira '[depth]'. */
  maxDepth?: number;
  /** Itens máximos de cada lista (padrão 20). */
  maxArrayItems?: number;
}

function redactValue(value: unknown, options: RedactFieldsOptions, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactSensitiveText(value, options);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value !== 'object') return undefined; // função, símbolo
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof Error) {
    return { name: value.name, message: redactSensitiveText(value.message, options) };
  }
  if (seen.has(value)) return '[circular]';
  if (depth >= (options.maxDepth ?? 5)) return '[depth]';
  seen.add(value);

  if (Array.isArray(value)) {
    const limit = options.maxArrayItems ?? 20;
    const items = value.slice(0, limit).map(item => redactValue(item, options, depth + 1, seen));
    return value.length > limit ? [...items, `[+${value.length - limit}]`] : items;
  }

  const output: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveFieldName(key) && !options.allowKeys?.includes(key)) {
      output[key] = REDACTED;
      continue;
    }
    const redacted = redactValue(child, options, depth + 1, seen);
    if (redacted !== undefined) output[key] = redacted;
  }
  return output;
}

/**
 * Cópia do valor pronta para log: campos sensíveis viram '[redacted]', strings
 * passam por redactSensitiveText, profundidade e listas limitadas. Não muda o
 * valor original.
 */
export function redactSensitiveFields<T>(value: T, options: RedactFieldsOptions = {}): T {
  try {
    return redactValue(value, options, 0, new WeakSet()) as T;
  } catch {
    return REDACTED as T;
  }
}
