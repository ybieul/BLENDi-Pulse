# CP-N0.1 — Monitoramento: logs reforçados na API (Railway) e erros do app no PostHog

**Data:** 07/12/2026 · **Base:** commit `04c44ff` (CP-D2a) · **Sem commit** (como pedido)

**Entrega:** toda requisição e todo erro da API viram uma linha JSON no Railway,
com `requestId` e um `event` de nome fixo. O app envia ao PostHog (Error
tracking) as exceções, os travamentos de render e as falhas de API, storage,
câmera, notificações e compra, com o mesmo `requestId` da API quando o erro vem
dela. Nos dois lados, um redator único (`@blendi/shared`) tira dado pessoal e de
saúde antes de qualquer coisa sair. Não entrou biblioteca nova nem conta nova.

---

## 1. Verificação

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, api, mobile) | ✅ 3/3 |
| `pnpm lint` (shared, api, mobile) | ✅ 3/3, 0 avisos |
| Suíte do shared | ✅ 40/40 |
| Suíte da API | ✅ 1665/1665 |
| Suíte do mobile | ✅ 94 suítes, 1344/1344 |

Testes novos: `shared/utils/logRedaction.test.ts`, `api/utils/logger.test.ts`,
`api/middlewares/requestLogger.test.ts` (servidor Express real),
`mobile/services/apiMonitoring.test.ts`, `mobile/store/auth.store.refreshLoop.test.ts`,
além de casos novos em `errorHandler.test.ts`, `logSafety.utils.test.ts` e
`analytics.service.test.ts`. Seis testes antigos, que liam o log pelo
`console.warn`/`info` no formato antigo (rótulo + objeto), agora leem a linha
JSON pelo helper `logCaptureTestUtils.ts`. As asserções continuam as mesmas.

---

## 2. API (Railway)

### 2.1 requestId (`middlewares/requestContext.ts`)

- É o **primeiro** middleware, antes de helmet, CORS e webhook. Até o 403 do
  CORS e o 413 do parser saem com id.
- Gera `crypto.randomUUID()`. Se o cliente mandar `X-Request-Id`, o valor só é
  aceito com 1 a 64 caracteres `[A-Za-z0-9-]`; qualquer outra coisa é ignorada.
  O id volta no cabeçalho `X-Request-Id` da resposta.
- **Por que AsyncLocalStorage:** é nativo do Node, então não entra biblioteca.
  Ele acompanha a requisição por todo `await`, timer e callback de promise.
  Assim, services que ficam fundo na pilha (aiProvider, prompt builders, utils
  de receita) logam com o id sem nenhuma assinatura mudar. Passar `req` por
  parâmetro exigiria mexer em dezenas de funções que nem conhecem o Express.
  Testei no Express 5 do projeto: o contexto sobrevive ao `express.json()` (com
  corpo de 100 KB) e aos handlers async.
- Os jobs agendados também ganham um id por execução, mais o nome do job
  (`utils/scheduledJob.utils.ts`).

### 2.2 Logger (`utils/logger.ts`)

- `logger.debug/info/warn/error(event, msg, campos?)`.
- Em **produção e staging** escreve uma linha JSON por evento
  (`timestamp, level, event, msg, requestId, job?, userHash?` + campos). Em
  **development** escreve texto legível com cor. `debug` só aparece em
  development.
- A mensagem passa por `redactForLog`. Os campos passam pelo redator único: um
  campo de nome sensível vira `"[redacted]"`, e e-mail, token, base64 e query
  dentro de strings são mascarados. Há tetos de tamanho: msg 500, campo 1000,
  stack 4000. Um campo chamado `userId` **nunca** sai: vira `userHash`.
- O módulo não importa `config/env` (o parse do env encerra o processo e
  derrubaria os testes). O `index.ts` chama `configureLogger()` no boot.
- O logger nunca lança.

### 2.3 Linha por requisição (`middlewares/requestLogger.ts`)

Agora roda em todos os ambientes, logo depois do requestId. Antes ficava no
passo 7 e só existia em development. Grava método, **rota no padrão**
(`/blend-logs/:id`), status, `durationMs`, `requestId`, o `code` de erro nosso
(quando a resposta é de erro) e `userHash`. **Nunca** grava corpo, query,
cabeçalhos, IP ou user-agent.

- `/ping` e `/health` saem em nível `debug`, que fica fora do log de produção.
- Uma resposta 5xx sai em `warn`. O resto sai em `info`.
- Se o cliente desistir antes da resposta (por exemplo, timeout do app numa
  chamada de IA), a linha sai com `"aborted": true`.
- Rota inexistente (404): só ficam segmentos curtos em minúsculas e o resto
  vira `:x`. Exemplo: `(unmatched) /webhooks/revenuecat/:x`.
- **Rota com segredo:** o caminho do webhook do RevenueCat *é* o
  `REVENUECAT_WEBHOOK_PATH_SECRET`. Na rota no padrão, qualquer segmento fixo
  com 24 ou mais caracteres vira `:secret`.
- `rememberRouteBase` (no `index.ts`) guarda a base de cada router. Sem isso, o
  Express 5 já perdeu o `req.baseUrl` quando o handler passa um erro adiante, e
  a rota sairia `/:id` em vez de `/blend-logs/:id`. Vi isso em teste.
- **Erro de negócio (4xx):** o `code` vai na própria linha da requisição
  (`sendErrorResponse` e `errorHandler` gravam em `res.locals.errorCode`). Não
  há linha a mais nem mensagem livre.

### 2.4 Eventos (campo `event`)

| event | nível | quando |
|---|---|---|
| `http/request` | info/warn(5xx)/debug(health) | toda requisição |
| `http/error` | error | erro não tratado no `errorHandler` |
| `process/startup` · `process/shutdown` | info | boot, SIGTERM/SIGINT |
| `process/unhandled-rejection` · `process/uncaught-exception` | error | handlers do processo |
| `config/warning` | warn | pagamentos não configurados |
| `db/connection` | info/warn/error | conexão, queda e reconexão do Mongo |
| `job/registered` · `job/failed` · `job/item-failed` | info/error | cron (com `job` e id da execução) |
| `ai/request` · `ai/vision-request` | info | chamada ao provedor (modelo, tempo) |
| `ai/provider-retry` · `ai/provider-failure` | warn/error | sobrecarga, nova tentativa, falha do provedor |
| `ai/recipe-retry` · `ai/recipe-retry-failed` | info/warn/error | novas tentativas de receita (limite do blender, macros, restrições, pedido) |
| `ai/request-check` | info/warn | pedido não atendido, aviso descartado, confirmação de alergia/idade |
| `pantry/request` · `pantry/recipe-parse` | info/warn/error | leitura e geração do Pantry |
| `background/task-failed` | error | missão, XP, limpeza de prévia órfã, rollback |
| `data/inconsistency` | warn/error | prévia bloqueada inválida, conversa expirada |
| `email/not-configured` · `email/send-failed` | warn/error | e-mail |
| `auth/provider-failure` | error | Sign in with Apple |
| `payments/webhook` | info/warn/error | webhook do RevenueCat |
| `analytics/capture-failed` · `tutorial/invalid-content` | warn/error | — |
| `ai/usage-unattributed` · `ai/usage-write-failed` · `ai/price-missing` | warn | CP-N0.4: chamada de IA sem feature, falha ao gravar o custo, modelo sem preço |
| `ai/budget-warning` · `ai/budget-exceeded` · `ai/budget-read-failed` | warn/error | CP-N0.4: teto diário global (80%, bloqueio, falha ao ler o gasto) |
| `analytics/event-dropped` | warn | CP-N0.4: evento/propriedade fora do catálogo descartado no servidor |

A lista mora em `LOG_EVENTS` (`utils/logger.ts`). O tipo do TypeScript e um teste
(`logSafety.utils.test.ts`) barram evento fora dela.

> Mudança de nome em busca existente: os avisos do CP-B7 tinham um campo
> `event: 'requested_item_unmet'` (e `requested_target_unmet`,
> `capacity_notice_discarded`). Como `event` agora é o campo do logger, esse
> valor passou para **`check`**. Busca nova: `@check:requested_item_unmet`.

### 2.5 Migração dos `console.*`

Migrei 130 chamadas `console.error/warn/info` (e o `console.log` dos jobs e do
banco) em 21 arquivos. Cada uma continua registrando **o mesmo conteúdo** de
antes, sem dado novo. Só mudou o prefixo `console.x(` → `logger.x('evento', `.
Ficaram em `console`:

- `config/env.ts`: as mensagens de variável ausente, que saem antes do logger
  existir.
- `email.service.ts`: o `console.log` do modo `ENABLE_DEV_EMAIL_LOG`. É
  intencional (mostra o código OTP no terminal local) e só liga com a flag.

O guarda do CP-L1 (`logSafety.utils.test.ts`) agora também varre os
`logger.*`. Ele exige que erro e aviso da API saiam só pelo logger e que todo
evento esteja em `LOG_EVENTS`. As regras antigas continuam valendo: nada de
userId, e-mail, sub ou token, e nada do objeto de erro bruto.

### 2.6 Exemplos (gerados pelo logger real com dados falsos)

```json
{"timestamp":"2026-12-07T16:29:19.737Z","level":"info","event":"http/request","msg":"GET /blend-logs/:id 200","requestId":"3f2b8c1e-1d2a-4b5c-9e8f-0a1b2c3d4e5f","userHash":"6db35fe300a62358","method":"GET","route":"/blend-logs/:id","status":200,"durationMs":41.7}
{"timestamp":"2026-12-07T16:29:19.738Z","level":"error","event":"http/error","msg":"unhandled error","requestId":"3f2b8c1e-1d2a-4b5c-9e8f-0a1b2c3d4e5f","stack":"MongoServerError: E11000 duplicate key error dup key: { email: \"[email]\" }\n    at /app/dist/controllers/favorite.controller.js:120:11","method":"POST","route":"/favorites","statusCode":500,"errorName":"MongoServerError","errorCode":11000,"errorMessage":"E11000 duplicate key error dup key: { email: \"[email]\" }"}
{"timestamp":"2026-12-07T16:29:19.738Z","level":"warn","event":"http/request","msg":"POST /favorites 500","requestId":"3f2b8c1e-1d2a-4b5c-9e8f-0a1b2c3d4e5f","userHash":"6db35fe300a62358","method":"POST","route":"/favorites","status":500,"durationMs":88.2,"code":"unexpected-error"}
```

### 2.7 Como buscar no Railway

No serviço da API → **Logs** (o Railway lê o JSON e filtra por atributo com `@`):

- Uma requisição inteira: `@requestId:3f2b8c1e-1d2a-4b5c-9e8f-0a1b2c3d4e5f`. O
  id vem do cabeçalho `X-Request-Id` ou do campo `requestId` do erro no PostHog.
- Por evento: `@event:"http/error"`, `@event:"job/failed"`,
  `@event:"ai/provider-failure"`.
- Por nível: `@level:error`. Por rota: `@route:"/pulse-ai/chat"`. Por código:
  `@code:"ai/unavailable"`. Por usuário (com sal): `@userHash:6db35fe300a62358`.
- Se um filtro com `/` não casar, ponha o valor entre aspas, ou busque o próprio
  id como texto livre: o id aparece na linha.

### 2.8 Variável nova: `LOG_USER_HASH_SALT`

- **Opcional.** Sem ela, nenhuma linha identifica o usuário. Com ela,
  `userHash = SHA-256(sal + ":" + userId)`, com 16 caracteres hex.
- Mínimo de 16 caracteres; o boot recusa um valor menor. Para gerar:
  `openssl rand -hex 32`.
- **Onde configurar:** Railway → serviço da API → **Variables**. É só do
  backend: não vai no EAS nem no app. Também está documentada em
  `apps/api/.env.example`. Trocar o valor quebra a ligação com os hashes
  antigos, e isso é o esperado.

### 2.9 Volume de log

- **Requisição comum:** 1 linha de cerca de 260 a 300 bytes. Health checks não
  contam (debug).
- **Pulse AI / Pantry:** mais 2 a 8 linhas de `ai/*`/`pantry/*` (que já existiam
  antes, como texto), de 200 a 400 bytes cada.
- **Erro 500:** mais 1 linha de até cerca de 5 KB (o stack tem teto de 4000
  caracteres).
- **Ordem de grandeza:** 10 mil requisições por dia × 300 B ≈ 3 MB/dia, mais as
  chamadas de IA. Isso fica muito abaixo do limite de vazão do Railway (centenas
  de linhas por segundo por réplica). O que pesa é a retenção do plano, então
  confira no painel. Se precisar cortar, o primeiro candidato é rebaixar
  `ai/recipe-retry` (info) para debug.

---

## 3. App (PostHog)

### 3.1 Inicialização (`services/analytics.service.ts`)

Opções conferidas no código da **4.85.1** (`posthog-rn.d.ts`,
`error-tracking/index.ts` e `@posthog/core` `types.d.ts`):

```ts
new PostHog(apiKey, {
  captureAppLifecycleEvents: true,          // como antes (padrão do SDK)
  enableSessionReplay: false,               // explícito
  errorTracking: { autocapture: { uncaughtExceptions: true, unhandledRejections: true, console: false } },
  before_send: redactAnalyticsEvent,        // filtro de privacidade em TODO evento
});
```

- Toque e tela automáticos só existem via `<PostHogProvider autocapture>`, que o
  app não usa. Continuam desligados.
- Confirmei no SDK que o `before_send` também roda no caminho de **exceção
  fatal**: o evento fatal é montado com o mesmo before_send antes de ir para o
  nativo.
- **Sem chave** (`getPostHogApiKey()` vazio): nada é criado nem enviado, a fila
  de erros pendentes é descartada e nada quebra. Os testes provam isso.

### 3.2 `captureAppError(error, context)`

- Contexto de **lista fechada**: `area` (`render | api | storage | ai | camera |
  notifications | purchases | auth`), `operation`, `requestId`, `method`,
  `route`, `status`, `durationMs`, `code`, `componentStack`. O app acrescenta
  `screen` (tela atual), `appVersion` e `platform`. Campo fora da lista é
  descartado.
- O erro enviado é uma **cópia limpa**: só nome, mensagem e stack, já
  mascarados. O `config`/`response`/`cause` do axios nunca chega ao SDK.
- **Contra rajada:** o mesmo erro sai no máximo uma vez por minuto, com teto de
  50 por sessão, porque o plano do PostHog conta exceções.
- Erros de antes do PostHog subir (por exemplo, a chave do MMKV no boot) esperam
  numa fila de até 10 e saem na inicialização.
- Os pontos do app chamam `reportAppError` (`services/errorReporting.ts`), que
  envolve `captureAppError` num try/catch. Assim, nem um módulo de analytics
  quebrado nem um mock de teste mudam o fluxo de quem chama.
- As áreas `notifications`, `purchases` e `auth` entraram além das 5 do prompt,
  porque esses pontos foram pedidos e não cabiam nas outras.

### 3.3 Pontos que passaram a registrar erro

| Ponto | Arquivo | area / operation |
|---|---|---|
| Crash de render (mantém `console.error` e a tela de erro) | `components/ui/ErrorBoundary.tsx` | `render` / `error-boundary` (+ `componentStack`) |
| 5xx, timeout e falha de rede de qualquer chamada (4xx não) | `services/apiMonitoring.ts`, instalado em `config/api.ts` | `api` / `http-5xx`·`timeout`·`network` |
| Leitura, gravação e exclusão no MMKV (erro relançado igual) | `config/storage.ts` | `storage` / `mmkv-read|write|delete:<namespace>` |
| MMKV indisponível (fallback em memória) | `config/storage.ts` | `storage` / `mmkv-open:<ns>` |
| **MMKV aberto sem criptografia** | `config/storage.ts` | `storage` / `mmkv-unencrypted:<ns>` |
| Falha ao criar ou ler a chave de criptografia do MMKV | `config/storage.ts` | `storage` / `mmkv-encryption-key` |
| Cache do React Query corrompido (o RQ já descartava; segue igual) | `config/queryClient.ts` | `storage` / `query-cache-restore` |
| SecureStore do token de sessão (ler, gravar, apagar) | `store/auth.store.ts` | `storage` / `securestore-*-session` |
| Refresh com falha transitória — rede, timeout, 5xx, 429, SecureStore (recusa do token não). *CP-N0.1a: não desloga mais* | `store/auth.store.ts` | `auth` / `refresh-transient:restore`·`:interceptor`·`:recovery` |
| Canal de notificação do Android | `App.tsx` | `notifications` / `android-channel` |
| Registro do push token | `App.tsx` | `notifications` / `push-token-register` |
| Carregar planos, comprar, restaurar (sem cancelamento, pendente ou offline) | `services/purchase.service.ts` | `purchases` / `load-plans`·`purchase`·`restore` |
| **Pagou na loja e a ativação no backend falhou** (sempre registrado) | `services/purchase.service.ts` | `purchases` / `purchase-verify-after-store` |
| `logIn`/`logOut` do RevenueCat | `services/purchase.service.ts` | `purchases` / `revenuecat-identify`·`-logout` |
| Tirar foto (câmera ou compressão) | `screens/PantryScannerScreen.tsx` | `camera` / `take-photo` |
| Abrir a galeria | `screens/PantryScannerScreen.tsx` | `camera` / `open-gallery` |
| Erro de runtime da câmera (só o código, sem mensagem) | `components/pantryScanner/PantryCamera.tsx` | `camera` / `runtime-error` |
| Módulo nativo da câmera ausente (só fora de `__DEV__`) | `components/pantryScanner/visionCamera.loader.ts` | `camera` / `native-module-missing` |

Toda requisição do app agora leva um `X-Request-Id` próprio, novo a cada
tentativa. A API aceita esse id e o devolve. Assim, até um timeout (em que não
chega resposta) tem um id para procurar no Railway.

---

## 4. Filtro de privacidade (o redator único)

`packages/shared/src/utils/logRedaction.ts`, usado pela API (`redactForLog` e
logger) e pelo app (`captureAppError` e `before_send`):

- **Texto (mensagem e stack):** mascara e-mail, JWT, `Bearer …`, token de push
  da Expo, credencial em URI, data URI e blocos longos de base64/hex,
  `?query=…` e `password=/token=/api_key=` soltos. Caminhos de arquivo do stack
  são preservados: corrigi um falso positivo do padrão de base64 que engolia o
  caminho.
- **Campos (por nome, sem diferenciar maiúsculas, `_` ou `-`):** conta (email,
  name, firstName, phone, password, otp, *token, authorization, cookie,
  secret…), HTTP (headers, body, request, response, config, query), saúde
  (allergies, allergens, diet, dietaryPreferences, goal(s), weight, height,
  birthDate, age, gender, bodyFat…), Pulse AI (message(s), content, prompt,
  transcript…), imagem (image, imageBase64, photo, avatar) e alimentação
  futura (food(s), foodName, meal(s), ingredient(s), recipe(s), recipeTitle,
  notes). O valor vira `"[redacted]"` e o nome fica, para você saber que existia.
- **No PostHog:** o `$exception_list` tem tipo e mensagem mascarados, e cada
  frame perde `vars`, `pre_context`, `post_context` e `context_line`. O campo
  `token` (chave do projeto) é preservado, porque sem ele a ingestão recusa o
  evento. Se o filtro de uma `$exception` falhar, o evento é **descartado**.
- **Limite honesto:** uma palavra de dieta ou saúde dentro de **texto livre**,
  num campo de nome neutro, não é detectável sem falso positivo. A defesa é não
  logar texto do usuário. O guarda do CP-L1 e a lista fechada de contexto do app
  garantem isso no código.

---

## 5. Problemas relacionados encontrados (análise pedida)

### 5.1 Corrigidos neste CP

1. **Loop infinito de `/auth/refresh` no app** ⚠️ *muda o que o usuário vê.*
   Quando o refresh token é recusado (expirou em 30 dias, logout em outro
   aparelho, **troca de senha**, conta desativada), o 401 do próprio
   `POST /auth/refresh` entrava no interceptor de 401 e pedia outro refresh com
   o mesmo token, sem fim. A rota não tem rate limit. Um teste confirmou: sem a
   correção, 25 chamadas até a trava do teste; com ela, 1. Efeitos antes da
   correção: o `restoreSession` nunca terminava (o app ficava carregando) e o
   aparelho martelava a API, o que encheria o log que este CP cria. A correção é
   uma guarda de uma linha (o 401 do refresh vai direto para quem chamou, que
   limpa a sessão, como o comentário do código já dizia). Teste permanente:
   `auth.store.refreshLoop.test.ts`. **Revise se concorda.**
2. **`errorHandler` tratava qualquer erro com `code` como "de negócio".**
   MongoServerError (`code: 11000`), erros do Node (`ECONNRESET`), do jose e do
   axios também têm `code`. Resultado: a mensagem crua (no 11000, com o valor da
   chave duplicada, por exemplo e-mail) ia **na resposta** em produção, e nada
   ia para o log. Agora só conta o formato nosso `domínio/erro`. Os únicos dois
   erros deliberados que chegam ao handler (CORS e timezone) já seguem esse
   formato. O app recebia código desconhecido antes e recebe
   `unexpected-error` agora; nos dois casos mostra a mensagem genérica.
3. **O `errorHandler` logava `req.path`.** Num erro dentro do webhook do
   RevenueCat, isso gravaria **o segredo da URL** no log. Agora grava a rota no
   padrão, com o segredo mascarado.
4. **`noOverlap` dos cron jobs nunca funcionou.** O callback fazia
   `void job().catch()` e devolvia `undefined` na hora, e o node-cron 4.2.1 só
   bloqueia enquanto a promise devolvida está pendente (conferi no `runner.js`).
   Agora o callback devolve a promise (`runScheduledJob`), que nunca rejeita.
5. **Log do webhook com `userId` cru** (`console.info`, fora do guarda do CP-L1).
   Agora sai como `userHash`.
6. **Falhas silenciosas que deixam dado em risco ou derrubam a sessão** agora
   aparecem no PostHog: MMKV sem criptografia, SecureStore do token, e compra
   paga sem ativação.
7. **Erros encerrados antes das rotas** (403 de CORS, 413 e 400 do parser, 401
   do webhook) não tinham linha de log nem em development. Agora têm.

### 5.2 Não corrigidos: precisam da sua decisão

1. ✅ **Resolvido no CP-N0.1a** (`cp-n0-1a-logs-sem-dieta-sessao-offline.md`):
   os logs gravam só `{ restrictionCount, kinds, fields }` e `ageKnown`,
   com teste-guarda. Texto original:
   **Conflito entre dois requisitos deste prompt.** "Migre mantendo o que cada
   um registra hoje" conflita com "nenhum dado de saúde no Railway". Logs que
   já existiam, como `ai/recipe-retry` / `ai/request-check` do Pulse AI e do
   Pantry, gravam `violations: [{ restriction: 'vegan', term: 'milk', … }]`
   (alergia já era omitida) e `alcoholAge: 'under-age'`. Isso revela dieta e
   faixa de idade. Com `LOG_USER_HASH_SALT` ligado, esses dados ficam ligados a
   um `userHash` pela mesma `requestId`. Mantive como estava, seguindo a regra
   de não mudar o conteúdo. **Sugestão:** reduzir a contagens e campos
   (`{ restrictionCount, field }`) antes de ligar o sal, ou num CP próprio.
2. **Stack do app minificado.** Sem enviar os source maps do bundle Hermes ao
   PostHog, os stacks de produção chegam ilegíveis. Para isso, é preciso o
   plugin/CLI do PostHog no build do EAS. Não mexi em `eas.json`, conforme
   pedido. É o próximo passo para o Error tracking ser útil de verdade.
3. **Crash nativo (Java/ObjC) não é capturado.** Isso exige o
   `@posthog/react-native-plugin`, que é biblioteca nova e está fora do escopo.
   Hoje só os erros de JS são capturados.
4. ✅ **Resolvido no CP-N0.1a:** só desloga com o token recusado pelo
   servidor; rede, timeout, 5xx e 429 deixam a sessão pendente e o refresh
   tenta de novo (um por vez). Registro agora em `auth`/`refresh-transient:*`.
   Texto original:
   **Falha de rede no refresh desloga o usuário.** O comportamento é o mesmo de
   antes. Agora fica medido (`auth`/`*-then-logout`, `status` vazio ou 5xx). Se
   o número for relevante, vale tratar rede e 5xx no refresh sem deslogar.
5. **Refresh sem detecção de reuso (segurança, fora do tema).** A rotação não
   invalida o refresh token anterior: um token vazado vale até 30 dias ou até a
   próxima troca de `tokenVersion`. Isso é só um registro, não muda nada aqui.
6. **Build web:** se um dia houver cliente web, ler o `X-Request-Id` da
   resposta exige `Access-Control-Expose-Headers`. O app nativo não precisa.

---

## 6. Checklist do aparelho e do PostHog (só em development)

> Nunca force erro em produção. Para o teste ao vivo use a **API local + Atlas
> `test`** (a URL padrão do app é a de produção).

1. **PostHog → Settings → Error tracking:** confirme que *Exception autocapture*
   está **ligado** no projeto. O SDK obedece a configuração remota; se estiver
   desligado lá, o autocapture vira no-op.
2. Rode o app em development com `EXPO_PUBLIC_POSTHOG_API_KEY` preenchida e
   `EXPO_PUBLIC_API_URL` apontando para a API local.
3. **Erro de JS:** cole localmente, **sem commitar**, em qualquer `onPress`:
   `if (__DEV__) throw new Error('CP-N0.1 teste pessoa@exemplo.com')`. Em
   **PostHog → Error tracking**, a issue deve aparecer com a mensagem
   `CP-N0.1 teste [email]`, `area`/`screen`/`platform`/`appVersion`, e **sem**
   e-mail, token ou corpo.
4. **Crash de render:** a mesma linha dentro do JSX de uma tela mostra a tela de
   erro do ErrorBoundary e uma issue com `area: render` e `componentStack`.
5. **Erro de API cruzado com o log:** na API local, faça uma rota de teste lançar
   um erro (também sem commitar) e chame pelo app. No PostHog, copie o
   `requestId` do evento. No terminal da API (ou no Railway de staging), busque
   esse id: devem aparecer as linhas `http/error` e `http/request` com o mesmo
   valor.
6. **Timeout/rede:** pare a API local e use o app. Aparece `area: api`,
   `operation: network`, com o `requestId` que o app enviou.
7. Desfaça as linhas de teste (`git diff` limpo, exceto este CP).

---

## 7. Arquivos

**Novos:** `packages/shared/src/utils/logRedaction.ts` (+ teste),
`apps/api/src/utils/logger.ts` (+ teste), `apps/api/src/middlewares/requestContext.ts`,
`apps/api/src/middlewares/requestLogger.test.ts`, `apps/api/src/utils/scheduledJob.utils.ts`,
`apps/api/src/utils/logCaptureTestUtils.ts`, `apps/mobile/src/services/apiMonitoring.ts`
(+ teste), `apps/mobile/src/services/errorReporting.ts`,
`apps/mobile/src/store/auth.store.refreshLoop.test.ts`.

**Alterados:** API: `index.ts`, `config/env.ts`, `config/database.ts`,
`middlewares/requestLogger.ts`, `middlewares/errorHandler.ts`, `utils/error.utils.ts`,
`utils/logSafety.utils.ts`, `types/express.d.ts`, `jobs/notifications.jobs.ts`,
mais as migrações de log em 13 controllers, services e utils, e `.env.example`.
App: `App.tsx`, `config/api.ts`, `config/storage.ts`, `config/queryClient.ts`,
`services/analytics.service.ts`, `services/purchase.service.ts`, `store/auth.store.ts`,
`components/ui/ErrorBoundary.tsx`, `screens/PantryScannerScreen.tsx`,
`components/pantryScanner/PantryCamera.tsx`, `components/pantryScanner/visionCamera.loader.ts`.
Shared: `index.ts`.

Sem biblioteca nova, sem mudança em `eas.json` ou nas variáveis do EAS, sem
build e sem commit.
