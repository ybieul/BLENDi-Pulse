// apps/api/src/index.ts
// Ponto de entrada do servidor BLENDi Pulse API.
// Ordem de inicialização:
//   1. Validar variáveis de ambiente (aborta se inválidas)
//   2. Conectar ao MongoDB Atlas (aborta se falhar)
//   3. Registrar middlewares globais
//   4. Registrar rotas
//   5. Registrar handler de erros (SEMPRE por último)
//   6. Começar a escutar requisições

import type { Server } from 'node:http';
import { env, paymentsConfig } from './config/env';
import { resolveTrustProxyHops } from './config/trustProxy';
import { connectDatabase } from './config/database';
import express, { type IRouter } from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import compression from 'compression';
import helmet from 'helmet';
import { requestContext } from './middlewares/requestContext';
import { rememberRouteBase, requestLogger } from './middlewares/requestLogger';
import { authenticatedLimiter } from './middlewares/rateLimiter';
import { errorHandler } from './middlewares/errorHandler';
import { rejectDeeplyNestedBody, sanitizeRequest } from './middlewares/requestSanitization';
import { pingRouter } from './routes/ping';
import { authRouter } from './routes/auth';
import { usersRouter } from './routes/users';
import { blendLogsRouter } from './routes/blendLogs';
import { hydrationLogsRouter } from './routes/hydrationLogs';
import { favoritesRouter } from './routes/favorites';
import { pantryScannerRouter } from './routes/pantryScanner';
import { pulseAiRouter } from './routes/pulseAi';
import { conversationsRouter } from './routes/conversations';
import { supplementLogsRouter } from './routes/supplementLogs';
import { supplementStackRouter } from './routes/supplementStack';
import { dailyMissionsRouter } from './routes/dailyMissions';
import { shoppingListRouter } from './routes/shoppingList';
import { weeklyReportsRouter } from './routes/weeklyReports';
import { purchasesRouter } from './routes/purchases';
import { tutorialRouter } from './routes/tutorial';
import { nutritionRouter } from './routes/nutrition';
import { foodLogsRouter } from './routes/foodLogs';
import { userFoodsRouter } from './routes/userFoods';
import { savedMealsRouter } from './routes/savedMeals';
import { dietPlanRouter } from './routes/dietPlan';
import { DIET_PLAN_JSON_PAYLOAD_PATHS, dietPlanJsonParser } from './middlewares/dietPlanBody';
import { webhooksRouter } from './routes/webhooks';
import { sendErrorResponse, type ApiError } from './utils/error.utils';
import { initializeNotificationJobs } from './jobs/notifications.jobs';
import { initializeNutritionJobs } from './jobs/nutrition.jobs';
import { describeErrorForLog } from './utils/logSafety.utils';
import { configureLogger, logger } from './utils/logger';

// CP-N0.1: JSON de uma linha em produção/staging (Railway), texto legível em
// development; debug (ex.: /ping e /health) só em development.
configureLogger({
  format: env.NODE_ENV === 'development' ? 'pretty' : 'json',
  minLevel: env.NODE_ENV === 'development' ? 'debug' : 'info',
  userHashSalt: env.LOG_USER_HASH_SALT || undefined,
});

const app = express();
// CP-N2.3: IP do cliente atrás da borda do Railway (motivo e número de saltos
// em config/trustProxy.ts). Antes de qualquer middleware que leia req.ip.
app.set('trust proxy', resolveTrustProxyHops(env.NODE_ENV, env.TRUST_PROXY_HOPS));
const configuredOrigins = new Set(env.ALLOWED_ORIGINS.split(',').map(o => o.trim()).filter(Boolean));

function isAllowedOrigin(origin?: string): boolean {
  if (!origin) {
    return true;
  }

  if (configuredOrigins.has(origin)) {
    return true;
  }

  return env.NODE_ENV === 'development' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

/**
 * Constrói o erro padronizado para origem de CORS não permitida.
 * Carrega `statusCode`/`code` no formato que `errorHandler.ts` já sabe
 * repassar como resposta HTTP 403 — sem precisar de mapeamento adicional.
 */
function buildCorsOriginNotAllowedError(origin?: string): ApiError {
  const error = new Error(`CORS blocked for origin: ${origin ?? 'unknown'}`) as ApiError;
  error.statusCode = 403;
  error.code = 'cors/origin-not-allowed';
  return error;
}

// Rotas que legitimamente recebem payloads grandes (imagens em base64) —
// todo o resto usa o limite padrão pequeno. Ver uso na cadeia de
// middlewares abaixo.
const LARGE_JSON_PAYLOAD_PATHS = new Set(['/users/profile-photo', '/pantry-scanner/read']);
const defaultJsonParser = express.json({ limit: '50kb' });
const largeJsonParser = express.json({ limit: '4mb' });

// ─── Middlewares globais (ordem importa) ─────────────────────────────────────

// 0. CP-N0.1: requestId (X-Request-Id) + contexto de log — antes de tudo, para
// que até o erro de CORS e o webhook saiam com o id. E o log da requisição
// logo em seguida: assim ele vê também as respostas que o CORS, o webhook e
// o parser de JSON encerram antes das rotas (antes ficava no passo 7 e só
// existia em development).
app.use(requestContext);
app.use(requestLogger);

// 1. Helmet — headers de segurança HTTP (HSTS, X-Content-Type-Options,
// X-Frame-Options, remove X-Powered-By, etc.). Defaults do pacote são
// adequados aqui: a API serve exclusivamente JSON para o app mobile, sem
// rotas HTML, então não há CSP/frame-options que precisem de ajuste.
app.use(helmet());

// 2. CORS — aceita origens configuradas e localhost/127.0.0.1 em desenvolvimento
app.use(
  cors({
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) {
        callback(null, true);
        return;
      }

      callback(buildCorsOriginNotAllowedError(origin));
    },
    credentials: true,
  })
);

// 3. Compressão gzip das respostas — precisa vir antes de qualquer middleware
// de rota para interceptar corretamente o corpo enviado por res.send/res.json.
app.use(compression());

// Webhooks do RevenueCat: autenticados pelo header Authorization (ver
// utils/revenueCatWebhookAuth.ts); o controller le o corpo bruto (Buffer) e faz o parse do JSON.
app.use('/webhooks', rememberRouteBase, express.raw({ type: 'application/json', limit: '1mb' }), webhooksRouter);

// 4. Parsing de JSON — 50 KB por padrão (defesa em profundidade contra
// abuso de banda/memória em rotas que não precisam de payload grande, ex:
// /auth/login); 4 MB só nas duas rotas que legitimamente recebem imagens
// em base64. Escolha dinâmica por req.path com uma única instância de
// parser por requisição — dois express.json() empilhados via app.use()
// com prefixo de rota consumiriam o corpo da requisição duas vezes.
// CP-N3.1: PUT /diet-plan tem limite próprio (DIET_PLAN_BODY_MAX_BYTES, ver
// middlewares/dietPlanBody.ts) — a dieta máxima não cabe nos 50 KB.
app.use((req, res, next) => {
  // CP-N3.1: o roteador do Express não diferencia maiúsculas e aceita barra
  // final (/Diet-Plan/ chega ao controller) — a escolha do parser usa o
  // caminho normalizado do mesmo jeito.
  const dietPath = req.path.toLowerCase().replace(/\/+$/, '');
  const parser = LARGE_JSON_PAYLOAD_PATHS.has(req.path)
    ? largeJsonParser
    : DIET_PLAN_JSON_PAYLOAD_PATHS.has(dietPath)
      ? dietPlanJsonParser
      : defaultJsonParser;
  parser(req, res, next);
});

// 5. Parsing de URL encoded
app.use(express.urlencoded({ extended: true, limit: '4mb' }));

// 6. Corpo aninhado demais → 400, e só então a sanitização contra injeção de
// operadores MongoDB em body/params/headers/query (a sanitização é recursiva;
// a checagem de profundidade, não). Os dois vêm depois do parsing do body e
// valem para todas as rotas abaixo, inclusive as do parser de 4 MB. Detalhes
// e motivos em middlewares/requestSanitization.ts.
app.use(rejectDeeplyNestedBody);
app.use(sanitizeRequest);

// 7. (CP-N0.1: o logger de requisições subiu para o passo 0.)

// 8. Rate limiting global para requisições autenticadas (120/min por usuário).
// /auth/*, /webhooks/* e /ping já têm seus próprios limites (ou não
// precisam de nenhum) e são excluídos via a opção `skip` do limitador —
// ver apps/api/src/middlewares/rateLimiter.ts.
app.use(authenticatedLimiter);

// ─── Rotas ────────────────────────────────────────────────────────────────────

// CP-N0.1: rememberRouteBase guarda a base de cada router para a linha de log
// sair com a rota no padrão ('/blend-logs/:id') mesmo quando o handler passa
// um erro adiante — ver middlewares/requestLogger.ts.
const ROUTERS: ReadonlyArray<readonly [string, IRouter]> = [
  ['/', pingRouter],
  ['/auth', authRouter],
  ['/users', usersRouter],
  ['/blend-logs', blendLogsRouter],
  ['/hydration-logs', hydrationLogsRouter],
  ['/supplement-stack', supplementStackRouter],
  ['/supplement-logs', supplementLogsRouter],
  ['/favorites', favoritesRouter],
  ['/pantry-scanner', pantryScannerRouter],
  ['/pulse-ai', pulseAiRouter],
  ['/conversations', conversationsRouter],
  ['/daily-missions', dailyMissionsRouter],
  ['/shopping-lists', shoppingListRouter],
  ['/weekly-reports', weeklyReportsRouter],
  ['/purchases', purchasesRouter],
  ['/tutorial', tutorialRouter],
  // CP-N1.1 — contador de calorias (rate limit: authenticatedLimiter acima).
  ['/nutrition', nutritionRouter],
  ['/food-logs', foodLogsRouter],
  // CP-N3.1 — Minha dieta: Meus alimentos, refeições salvas e dieta com versões.
  ['/user-foods', userFoodsRouter],
  ['/saved-meals', savedMealsRouter],
  ['/diet-plan', dietPlanRouter],
];

for (const [path, router] of ROUTERS) {
  app.use(path, rememberRouteBase, router);
}
// Próximas rotas serão registradas aqui conforme os checkpoints avançam:
// app.use('/api/v1/recipes', recipesRouter);

// ─── 404 — rota não encontrada ────────────────────────────────────────────────

app.use((_req, res) => {
  sendErrorResponse(res, {
    statusCode: 404,
    code: 'resource/not-found',
    message: 'Route not found.',
  });
});

// ─── Handler global de erros (DEVE ser o último middleware) ───────────────────

app.use(errorHandler);

// ─── Handlers globais de processo ──────────────────────────────────────────────
// Sem eles, o comportamento padrão do Node para os três eventos abaixo é
// encerrar o processo imediatamente (unhandledRejection e uncaughtException)
// ou deixar o Railway matar o processo sem gracidade (SIGTERM, disparado a
// cada deploy) — nos três casos, interrompendo requisições em andamento.

// Teto de espera pelo shutdown gracioso (server.close + mongoose.connection.close)
// antes de forçar o encerramento do processo — evita travar indefinidamente se
// alguma requisição em voo nunca terminar.
const PROCESS_SHUTDOWN_FORCE_EXIT_MS = 5_000;

function setupProcessHandlers(server: Server): void {
  // unhandledRejection: só loga e continua. Diferente de uncaughtException,
  // não indica necessariamente estado corrompido do processo — em produção,
  // priorizar disponibilidade (o Railway já reinicia o processo se ele
  // efetivamente crashar por outro motivo).
  process.on('unhandledRejection', (reason, _promise) => {
    // CP-L1: nome/código/mensagem e stack com e-mail e token mascarados,
    // nunca o objeto bruto (pode carregar dado da conta). CP-N0.1: pelo
    // logger — se a promise nasceu dentro de uma requisição, sai com o requestId.
    logger.error('process/unhandled-rejection', 'Unhandled promise rejection', {
      ...describeErrorForLog(reason, { includeMessage: true }),
      stack: reason instanceof Error ? reason.stack : undefined,
    });
  });

  // uncaughtException: o processo está em estado potencialmente corrompido —
  // encerra o mais rápido possível, mas de forma estruturada (para de aceitar
  // conexões novas, fecha a conexão com o Mongo, então sai).
  process.on('uncaughtException', (err, origin) => {
    logger.error('process/uncaught-exception', 'Uncaught exception — shutting down', {
      ...describeErrorForLog(err, { includeMessage: true }),
      stack: err.stack,
      origin,
    });

    const forceExitTimeout = setTimeout(() => {
      process.exit(1);
    }, PROCESS_SHUTDOWN_FORCE_EXIT_MS);

    server.close(() => {
      void mongoose.connection.close().finally(() => {
        clearTimeout(forceExitTimeout);
        process.exit(1);
      });
    });
  });

  // SIGTERM (Railway em todo deploy/restart) e SIGINT (Ctrl+C local): shutdown
  // gracioso idêntico — para de aceitar conexões novas, dá tempo das
  // requisições em andamento terminarem, fecha o Mongo, então sai com 0.
  function gracefulShutdown(signal: string): void {
    logger.info('process/shutdown', 'Graceful shutdown started', { signal });

    const forceExitTimeout = setTimeout(() => {
      process.exit(0);
    }, PROCESS_SHUTDOWN_FORCE_EXIT_MS);

    server.close(() => {
      void mongoose.connection.close().finally(() => {
        clearTimeout(forceExitTimeout);
        process.exit(0);
      });
    });
  }

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

// ─── Boot ─────────────────────────────────────────────────────────────────────

async function bootstrap(): Promise<void> {
  // Aguarda banco antes de aceitar requisições
  await connectDatabase();
  initializeNotificationJobs();
  // CP-N1.2 — conciliação diária blend → diário.
  initializeNutritionJobs();

  const server = app.listen(env.PORT, () => {
    logger.info('process/startup', 'BLENDi Pulse API listening', {
      environment: env.NODE_ENV,
      version: env.API_VERSION,
      port: env.PORT,
      userHashEnabled: Boolean(env.LOG_USER_HASH_SALT),
    });

    if (!paymentsConfig.isConfigured) {
      logger.warn(
        'config/warning',
        'Payments not configured — subscription features unavailable until the RevenueCat keys are set.'
      );
    }
  });

  setupProcessHandlers(server);
}

void bootstrap();
