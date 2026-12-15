// apps/api/src/config/env.ts
// Valida e exporta todas as variáveis de ambiente.
// O servidor NÃO sobe se qualquer variável obrigatória estiver ausente.
// Importe SEMPRE daqui — nunca acesse process.env diretamente nos outros arquivos.

import 'dotenv/config';
import { z } from 'zod';

import {
  isPaymentsConfigured,
  parseRevenueCatAppIds,
  REVENUECAT_WEBHOOK_PATH_SECRET_PATTERN,
} from './revenuecat.config';

const AI_PROVIDER_VALUES = ['openai', 'anthropic', 'google'] as const;

const requiredString = (name: string) =>
  z.preprocess(
    value => (typeof value === 'string' ? value.trim() : value),
    z
      .string({
        required_error: `${name} é obrigatória`,
        invalid_type_error: `${name} deve ser uma string válida`,
      })
      .min(1, `${name} é obrigatória`)
  );

const providerEnum = (name: string) =>
  requiredString(name).pipe(
    z.enum(AI_PROVIDER_VALUES, {
      errorMap: () => ({
        message: `${name} deve ser openai, anthropic ou google`,
      }),
    })
  );

const requiredApiKey = (name: string) =>
  z.preprocess(
    value => (typeof value === 'string' ? value.trim() : value),
    z
      .string({
        required_error: `${name} é obrigatória`,
        invalid_type_error: `${name} deve ser uma string válida`,
      })
      .min(10, `${name} deve ter pelo menos 10 caracteres`)
  );

const optionalString = () =>
  z.preprocess(value => {
    if (typeof value !== 'string') {
      return value;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }, z.string().optional());

/**
 * Secret opcional com força mínima quando configurado: aceita ausente ou
 * string vazia (o recurso que ele protege fica desabilitado, por design —
 * ver `paymentsConfig.isConfigured`), mas rejeita no boot qualquer valor
 * não vazio abaixo do comprimento mínimo. Mesmo padrão de robustez dos
 * secrets JWT (`.min(32)`), aplicado condicionalmente.
 */
const optionalSecret = (name: string, minLength: number) =>
  z.preprocess(
    value => (typeof value === 'string' ? value.trim() : value),
    z
      .string()
      .min(minLength, `${name} deve ter pelo menos ${minLength} caracteres quando configurado`)
      .or(z.literal(''))
      .optional()
  );

/**
 * Flag booleana lida de uma variável de ambiente string ('true'/'false').
 * Qualquer valor diferente da string 'true' (incluindo ausente) resolve
 * para `defaultValue` — checagem POSITIVA, nunca negativa (ver
 * ENABLE_DEV_EMAIL_LOG: o gate anterior de log de OTP usava uma checagem
 * negativa de NODE_ENV que logava em qualquer ambiente mal configurado).
 */
const booleanFlag = (defaultValue: boolean) =>
  z.preprocess(
    value => (typeof value === 'string' ? value.trim().toLowerCase() === 'true' : value),
    z.boolean().default(defaultValue)
  );

const envSchema = z.object({
  // Servidor
  PORT: z
    .string()
    .default('3000')
    .transform(Number)
    .refine(n => n > 0 && n < 65536, 'PORT deve ser um número entre 1 e 65535'),
  NODE_ENV: z.enum(['development', 'staging', 'production']).default('development'),
  API_VERSION: z.string().min(1, 'API_VERSION é obrigatória'),
  // Habilita o log em texto claro de OTP/código de verificação no console
  // (ver services/email.service.ts). Checagem POSITIVA — default false.
  // NUNCA definir como 'true' em produção.
  ENABLE_DEV_EMAIL_LOG: booleanFlag(false),

  // SMTP (envio real de e-mail — Google Workspace). Opcionais: se algum
  // estiver ausente quando ENABLE_DEV_EMAIL_LOG=false, o EmailService
  // (ver services/email.service.ts) loga um erro e não envia, em vez de
  // impedir o boot do servidor — mesmo padrão do RevenueCat (ver
  // REVENUECAT_API_KEY) para integrações externas configuráveis depois.
  SMTP_HOST: optionalString(),
  SMTP_PORT: z.preprocess(
    value =>
      typeof value === 'string' && value.trim().length > 0 ? Number(value.trim()) : undefined,
    z.number().int().min(1).max(65535).optional()
  ),
  SMTP_USER: optionalString(),
  SMTP_PASS: optionalString(),
  // Remetente exibido (ex: "BLENDi Pulse <info@blendiblender.com>").
  EMAIL_FROM: optionalString(),

  // MongoDB
  MONGODB_URI: z
    .string()
    .min(1, 'MONGODB_URI é obrigatória')
    .refine(
      uri => uri.startsWith('mongodb://') || uri.startsWith('mongodb+srv://'),
      'MONGODB_URI deve começar com mongodb:// ou mongodb+srv://'
    ),

  // JWT
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET deve ter pelo menos 32 caracteres'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(32, 'JWT_REFRESH_SECRET deve ter pelo menos 32 caracteres'),
  JWT_RESET_SECRET: z
    .string()
    .min(32, 'JWT_RESET_SECRET deve ter pelo menos 32 caracteres'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),

  // CORS
  ALLOWED_ORIGINS: z.string().default('http://localhost:8081'),
  EXPO_ACCESS_TOKEN: requiredString('EXPO_ACCESS_TOKEN'),

  // Google OAuth 2.0
  // Obtenha em: console.cloud.google.com → Credenciais → OAuth 2.0 Client IDs
  GOOGLE_CLIENT_ID: z
    .string()
    .min(1, 'GOOGLE_CLIENT_ID é obrigatória — configure em console.cloud.google.com'),
  GOOGLE_CLIENT_SECRET: z
    .string()
    .min(1, 'GOOGLE_CLIENT_SECRET é obrigatória — configure em console.cloud.google.com'),
  // URI de redirecionamento cadastrado no Google Cloud Console.
  // Dev:  http://localhost:3000/auth/google/callback
  // Prod: https://api.blendipulse.com/auth/google/callback
  GOOGLE_REDIRECT_URI: z
    .string()
    .min(1, 'GOOGLE_REDIRECT_URI é obrigatória')
    .refine(
      uri => uri.startsWith('http://') || uri.startsWith('https://'),
      'GOOGLE_REDIRECT_URI deve ser uma URL válida'
    ),

  // Sign in with Apple
  // Obtenha em: developer.apple.com → Certificates, Identifiers & Profiles
  APPLE_TEAM_ID: requiredString('APPLE_TEAM_ID'),
  APPLE_KEY_ID: requiredString('APPLE_KEY_ID'),
  // Bundle id do app — também usado como client_id e audience nas chamadas
  // para a Apple (apple.service.ts).
  APPLE_CLIENT_ID: requiredString('APPLE_CLIENT_ID'),
  // Conteúdo do arquivo .p8 (Key privada) baixado do portal. Usado só para
  // assinar o client_secret ES256 (apple.service.ts) — nunca sai do backend.
  // Valida a FORMA do PEM (marcadores BEGIN/END PRIVATE KEY — real multilinha
  // entre aspas duplas, ou com "\n" escapado, ambos aceitos por
  // apple.service.ts), não só presença: sem isso, um placeholder tipo
  // "CHANGE_ME" sobe o servidor normalmente e só falha, silenciosamente, na
  // primeira tentativa de login (ver apple.service.ts, getApplePrivateKey).
  APPLE_PRIVATE_KEY: requiredString('APPLE_PRIVATE_KEY').pipe(
    z
      .string()
      .regex(
        /-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----/,
        'APPLE_PRIVATE_KEY deve ser o conteúdo PEM completo do arquivo .p8 (com os marcadores BEGIN/END PRIVATE KEY)'
      )
  ),

  // AI Provider
  AI_PROVIDER: providerEnum('AI_PROVIDER'),
  AI_MODEL: requiredString('AI_MODEL'),
  AI_API_KEY: requiredApiKey('AI_API_KEY'),
  // CP-B1: modelo reserva OPCIONAL (mesmo provider e chave de AI_MODEL; hoje
  // só usado com AI_PROVIDER=google). Sem valor padrão: ausente = nada muda.
  // Definido: depois de esgotar as tentativas no AI_MODEL por sobrecarga
  // (429/500/503), 1 tentativa nele (fromFallback: true). Não vale para a visão.
  AI_FALLBACK_MODEL: optionalString(),
  // CP-N0.4: teto diário GLOBAL de gasto com IA, em US$ por dia UTC (soma de
  // todas as contas e features). OPCIONAL e sem valor padrão: ausente ou vazio
  // = sem teto (decisão do Gabriel, 07/12 — o valor será definido com o custo
  // real medido). Definido: ao chegar no teto, as chamadas de IA falham como
  // "IA indisponível" (503, uso/scan devolvido) até a virada do dia UTC.
  // Ver services/aiUsage.service.ts.
  AI_DAILY_BUDGET_USD: z.preprocess(
    value => (typeof value === 'string' && value.trim().length > 0 ? Number(value.trim()) : undefined),
    z
      .number({ invalid_type_error: 'AI_DAILY_BUDGET_USD deve ser um número (US$ por dia)' })
      .finite('AI_DAILY_BUDGET_USD deve ser um número (US$ por dia)')
      .positive('AI_DAILY_BUDGET_USD deve ser maior que 0 (ou vazio para sem teto)')
      .optional()
  ),

  // Vision AI Provider
  VISION_PROVIDER: providerEnum('VISION_PROVIDER'),
  VISION_MODEL: requiredString('VISION_MODEL'),
  VISION_API_KEY: requiredApiKey('VISION_API_KEY'),

  // RevenueCat
  REVENUECAT_API_KEY: optionalString(),
  REVENUECAT_WEBHOOK_SECRET: optionalSecret('REVENUECAT_WEBHOOK_SECRET', 32),
  // Trecho aleatorio da URL do webhook (/webhooks/revenuecat/<valor>). OBRIGATORIA: sem ela
  // a API nao sobe, em vez de expor uma rota previsivel. Gerar com: openssl rand -hex 32
  REVENUECAT_WEBHOOK_PATH_SECRET: requiredString('REVENUECAT_WEBHOOK_PATH_SECRET').pipe(
    z
      .string()
      .regex(
        REVENUECAT_WEBHOOK_PATH_SECRET_PATTERN,
        'REVENUECAT_WEBHOOK_PATH_SECRET deve ter no mínimo 32 caracteres e conter apenas [A-Za-z0-9_-] (ex.: openssl rand -hex 32)'
      )
  ),
  // Lista de app_ids do RevenueCat aceitos no webhook, separados por virgula
  // (um por plataforma: iOS e Android sao apps distintos no RevenueCat).
  REVENUECAT_APP_IDS: optionalString(),
  // Legado (um unico app_id). Continua aceito e e somado a REVENUECAT_APP_IDS.
  REVENUECAT_APP_ID: optionalString(),

  // PostHog (analytics). Opcional: ausente, os eventos de servidor simplesmente nao sao enviados.
  POSTHOG_API_KEY: optionalString(),

  // CP-N0.1: sal do hash do usuário nos logs (userHash = SHA-256 de sal + userId).
  // Opcional: ausente, as linhas de log não identificam o usuário de forma
  // nenhuma. Gerar com: openssl rand -hex 32. Trocar o valor "desliga" a
  // ligação com hashes antigos (é o esperado).
  LOG_USER_HASH_SALT: optionalSecret('LOG_USER_HASH_SALT', 16),

  // CP-N2.3: quantos proxies há entre o cliente e a API (config/trustProxy.ts).
  // Opcional: ausente → 1 em production/staging (borda do Railway), 0 em
  // development. Só muda se entrar outro proxy na frente (ex.: Cloudflare → 2).
  TRUST_PROXY_HOPS: z.preprocess(
    value =>
      typeof value === 'string' && value.trim().length > 0 ? Number(value.trim()) : undefined,
    z.number().int().min(0).max(5).optional()
  ),
});

// Valida sincronamente — se falhar, lança erro e mata o processo
const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map(i => `  • ${i.path.join('.')}: ${i.message}`)
    .join('\n');

  console.error('❌  Variáveis de ambiente inválidas ou ausentes:\n');
  console.error(issues);
  console.error('\n👉  Verifique o arquivo .env.example e corrija o .env\n');
  process.exit(1);
}

export const env = parsed.data;

export const revenueCatAppIds: readonly string[] = parseRevenueCatAppIds(
  env.REVENUECAT_APP_IDS,
  env.REVENUECAT_APP_ID
);

export const paymentsConfig = {
  isConfigured: isPaymentsConfigured(
    env.REVENUECAT_API_KEY,
    env.REVENUECAT_WEBHOOK_SECRET,
    revenueCatAppIds
  ),
} as const;

// Tipos inferidos
export type Env = typeof env;
