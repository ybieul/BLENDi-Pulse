# CP-N0.1a — Logs sem dieta e idade, e sessão que não cai sem internet

**Data:** 07/12/2026 · **Base:** CP-N0.1, ainda sem commit · **Sem commit**, como pedido

**Entrega**
- **Logs da API:** os logs da IA (Pulse AI e Pantry) não gravam mais nome de dieta, termo de alimento, faixa de idade nem o líquido escolhido. Um teste-guarda impede a volta.
- **Sessão no app:** o app só desloga quando o servidor recusa o token. Sem internet, com timeout, 5xx ou 429, a sessão continua e o refresh tenta de novo, sempre um de cada vez.

---

## 1. Verificação

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, api, mobile) | ✅ 3/3 |
| `pnpm lint` (shared, api, mobile) | ✅ 3/3, 0 avisos |
| Suíte do shared | ✅ 40/40 |
| Suíte da API | ✅ 1667/1667 (+2) |
| Suíte do mobile | ✅ 96 suítes, 1382/1382 (+38) |

Testes novos:
- `mobile/src/store/auth.store.sessionOffline.test.ts`: 32 casos;
- `mobile/src/hooks/useSessionRecovery.test.tsx`: 6 casos;
- 2 guardas em `api/src/utils/logSafety.utils.test.ts`.

Testes ajustados:
- `recipeRestrictions.utils.test.ts`: a lista de violações agora é conferida em `result.violations` e o resumo na forma nova;
- `auth.store.refreshLoop.test.ts`: o caso "5xx desloga como antes" virou "5xx não desloga". A regra mudou de propósito.

---

## 2. Tarefa 1 — Logs sem dieta e sem idade

### 2.1 Forma do resumo de violações

`summarizeRestrictionViolations()` (`utils/recipeRestrictions.utils.ts`) passa a devolver:

```ts
{ restrictionCount: number,                                   // quantas violações (com repetição)
  kinds: Array<'diet' | 'allergy' | 'blender' | 'alcohol'>,  // grupos, sem repetição, ordem fixa
  fields: RecipeRestrictionField[] }                          // onde: ingredient, step, title...
```

Por que essa forma:
- **`diet`** junta `vegan`, `dairy_free`, `nut_free` e `no_added_sugar`. Saber qual delas foi violada revela a dieta, e para depurar basta saber que foi uma regra de dieta.
- **`alcohol`** junta `no_alcohol` e `alcohol_limit`. Separados, os dois indicariam a faixa de idade: `alcohol_limit` só existe para maior de idade que pediu álcool.
- **`blender`** é a regra `lite_no_ice`. Não é dado de saúde, mas sai sem termo, como as demais.
- **`allergy`** já saía sem termo nem alérgeno (CP-B6) e continua igual.
- **`fields` e a contagem** mantêm o log útil. Dá para ver se o problema está no ingrediente, no passo ou no título, e se o retry reduziu as violações.
- **Ordem fixa e sem repetição:** linhas com o mesmo problema ficam iguais, o que facilita agrupar no Railway.

Exemplo, antes e depois:

```json
antes:  "violations":[{"restriction":"vegan","term":"milk","field":"ingredient"},{"restriction":"lite_no_ice","term":"ice","field":"ingredient"}]
depois: "violations":{"restrictionCount":2,"kinds":["diet","blender"],"fields":["ingredient"]}
```

### 2.2 Todos os logs alterados

| Log (event · mensagem) | Arquivo | Antes | Depois |
|---|---|---|---|
| `ai/recipe-retry` · recipe restriction violated, retrying | `pulseAi.controller.ts`, `pantryScanner.controller.ts` | `violations[]` com restrição e termo | resumo da §2.1 |
| `ai/recipe-retry` · recipe restriction still violated after retry | idem | idem | idem |
| `ai/recipe-retry` · cached recipe violates restrictions… | `pulseAi.controller.ts` | idem (ou `[]`) | resumo (contagem 0 quando não há violação) |
| `ai/request-check` · alcohol request resolved | `pulseAi.controller.ts` | `alcoholAge: 'of-age'\|'under-age'\|'unknown'` | `ageKnown: boolean` |
| `pantry/request` · generate request | `pantryScanner.controller.ts` | `alcoholAge` e `liquid: 'water'\|'milk'\|'plant_milk'\|'none'` | `ageKnown` e `liquid: 'unset'\|'none'\|'chosen'` |
| `ai/recipe-retry` · drink defining ingredient missing / still missing | `pulseAi.controller.ts` | `missing: [{ drink: 'caipirinha', missing: ['lime'] }]` | `{ drinkCount, missingCount }` |

Os dois últimos vieram da varredura pedida, além dos três já conhecidos:
- **`liquid`:** `plant_milk` contra `milk` é um ingrediente escolhido pelo usuário e sugere dieta vegana ou intolerância à lactose.
- **Drink:** o nome do drink e os ingredientes vêm do pedido do usuário ("ingrediente pedido").

**A lógica de decisão não mudou em nenhum ponto.** O álcool, as restrições e o retry continuam usando `alcoholAge`, as violações completas e o líquido escolhido. Só mudou o que vai para o log.

### 2.3 Revisados e mantidos

| Campo | Onde | Por que fica |
|---|---|---|
| `nutrients` (ex.: `protein`) | `ai/recipe-retry` · requested target unmet; `ai/request-check` · requested target unmet | Nome de nutriente de uma lista fixa, sem valor. Não é dieta, alimento nem idade, e é o que permite ajustar o prompt das metas. |
| `blendiModel` | retries do liquidificador | Modelo do aparelho, não é dado pessoal. |
| `discrepancy` | retry de macros | Números da receita gerada, sem dado do usuário. |
| `alcoholDecision`, `alcoholRequested`, `decision`, `aiFlag` | pedidos de álcool | Dizem se *este pedido* menciona álcool, não a idade de quem pediu. |
| contagens (`selected`, `added`, `missing`, `count`…) | Pantry e checagens | Só números. |
| `issuePath`, `reason`, `responseLength` | falhas de parse | Estrutura da resposta da IA, sem texto. |

Nenhum log da API grava goal, peso, altura, data de nascimento, alergia nem texto do usuário. A varredura passou por todas as chamadas `logger.*` de `apps/api/src`.

### 2.4 Teste-guarda (`logSafety.utils.test.ts`)

- **Varredura do código:** falha se qualquer `logger.*` ou `console.error/warn` receber como campo `restriction`, `term`, `alcoholAge`, `allergen`, `allergies`, `dietaryPreferences`, `diet`, `goal`, `weight`, `height`, `birthDate` ou `age`.
- Também falha se receber como valor `x.alcoholAge`, `x.dietaryPreferences`, `x.allergies`, `x.goal`, `x.weight`, `x.height` ou `x.birthDate`.
- Também falha se receber os textos `'vegan'`, `'dairy_free'`, `'nut_free'`, `'no_added_sugar'`, `'of-age'` ou `'under-age'`.
- Conferi que o guarda pega o código antigo (`alcoholAge: currentUser.alcoholAge`, `{ restriction, term }`) e aceita o novo (`ageKnown: currentUser.alcoholAge !== 'unknown'`).
- **Execução real:** o resumo é chamado com todas as restrições (as 4 dietas, Lite, os dois tipos de álcool e alergia), com termos e alérgeno. O resultado não pode conter nenhum nome de dieta, faixa de idade, termo ou alérgeno.

---

## 3. Tarefa 2 — Sessão que não cai por rede ou 5xx

### 3.1 A regra: `classifyRefreshFailure(error)` (`store/auth.store.ts`)

| Falha do `POST /auth/refresh` | Resultado |
|---|---|
| 401, 403 | **recusado:** desloga, como antes |
| Nenhum refresh token guardado | **recusado** (no boot: continua deslogado, sem chamar a API) |
| Outros 4xx (400, 404, 409, 422…) | **recusado** |
| Sem resposta (sem internet, DNS, timeout, cancelada) | **transitório:** não desloga |
| 5xx | **transitório** |
| 429 | **transitório** (o limite passa sozinho) |
| Falha ao **ler** o SecureStore | **transitório** |
| Erro inesperado que não é resposta do servidor | **transitório** |

- **Outros 4xx contam como recusa** porque o servidor recebeu e leu o pedido e disse não. Repetir o mesmo token daria a mesma resposta para sempre, e o usuário ficaria preso numa sessão que nunca volta, sem caminho para o login. Hoje a API só devolve 400 (corpo inválido) ou 401 nessa rota.
- **Erro inesperado conta como transitório** para que um bug do app não derrube a sessão de ninguém.

Antes, a leitura do SecureStore que falhava devolvia `null`, igual a "não há sessão", e o usuário era deslogado. Agora ela é distinguida e conta como transitória.

### 3.2 Boot (`restoreSession`) com falha transitória

- A sessão fica **pendente**: `isAuthenticated: true`, `accessToken: null` e o novo `isSessionPending: true`. Nada é apagado do aparelho e o login não abre.
- `isAuthenticated` deixa de ser derivado só do `accessToken`. Agora vale *token presente **ou** sessão pendente*, e o comentário 5 do arquivo foi atualizado.
- **Perfil:** o hook `useSessionRecovery` copia para o `auth.store` o perfil do cache persistido do React Query (`userProfile`, a mesma resposta de `GET /users/me` que a Home e o Me usam). Ele espera o cache terminar de restaurar, se for o caso. Assim, Pantry, tutorial, unidades e fuso, que leem o usuário do store, mostram o que já conheciam.
- **Sem perfil em cache:** o app abre a Home (AppFlow), não o login. As telas mostram os estados de erro e vazio que já têm para falta de rede, e o `OfflineBanner` que já existe avisa que não há conexão. Escolhi isso porque já é o comportamento de quem perde a conexão com o app aberto. **Não foi preciso texto novo**, então `en.json` e `pt-BR.json` não mudaram.
- **Onboarding pendente:** o `isNewUser` vem do MMKV, como antes. Quem não terminou o onboarding continua no onboarding.
- **Adiados até o refresh dar certo:** a identificação no RevenueCat e no PostHog e o `GET /users/me`. Eles rodam assim que a sessão volta (`hydrateRestoredSession`).

### 3.3 Novas tentativas

| Gatilho | Onde | Regra |
|---|---|---|
| Próxima chamada à API (o 401 sem token cai no interceptor) | `auth.store` | Tenta se o backoff já passou. Se não passou, devolve na hora o último erro de rede ou servidor, sem chamar `/auth/refresh`. |
| App volta ao primeiro plano (AppState) | `useSessionRecovery` | Tenta na hora se passaram pelo menos 2 s desde a última tentativa. |
| A rede volta (NetInfo, via `network.store`) | `useSessionRecovery` | Mesma regra: na hora, com 2 s de intervalo mínimo. |
| Timer | `auth.store` | Backoff de **2 s → 5 s → 15 s → 30 s → 60 s** (fica em 60 s). Não tenta sem rede: com o aparelho offline, quem dispara é a volta da rede. |

- Na pior das hipóteses, com a API fora e o aparelho online, sai **1 refresh por minuto** por aparelho.
- O backoff zera no login, no logout e no primeiro refresh que dá certo.
- Quando a sessão volta, o hook refaz as queries ativas (`invalidateQueries`), e os dados que falharam sem rede se atualizam sozinhos.

### 3.4 Interceptor de 401 e single-flight

- **Um refresh por vez** (`refreshSession`): todo refresh passa por uma única promise. Boot, interceptor e novas tentativas que chegam durante um refresh esperam o **mesmo** resultado.
- Os 401 simultâneos são refeitos com o token novo, ou recebem o mesmo erro.
- **Logout único:** quando o token é recusado, o logout e o `onSessionExpired` acontecem uma vez só, por mais 401 que estejam esperando.
- Uma requisição que leva 401 com um token já substituído por outro refresh é só refeita com o token atual, sem pedir outro refresh.
- **Falha transitória:** quem chamou recebe o **erro do refresh** (rede, timeout ou 5xx), e a tela mostra o erro de rede de sempre. Não há logout nem `onSessionExpired`, e a sessão fica pendente.
- **Mantido:**
  - o 401 do próprio `/auth/refresh` não dispara outro refresh (guarda do CP-N0.1);
  - cada requisição tenta o refresh uma vez só (`_isRetry`);
  - logout manual e exclusão de conta não mudaram;
  - o PostHog registra só as falhas transitórias (`auth` / `refresh-transient:restore|interceptor|recovery`), agora com uma cópia do erro só com nome, mensagem e stack. O erro do axios carrega o corpo da requisição, que é o próprio refresh token. O `captureAppError` já reduzia o erro antes, e isto é uma segunda proteção.

### 3.5 Problemas relacionados encontrados e corrigidos

1. **Recursão de logout que já existia.** Com o refresh recusado, o `logout()` fazia `POST /auth/logout` com o access token **vencido** (só pula a chamada sem token). O 401 dessa chamada entrava no interceptor, que pedia outro refresh. Esse refresh era recusado e chamava `logout()` de novo, sem fim: era o caminho de quem tinha a sessão revogada com o app aberto. Com o single-flight, isso viraria um deadlock, porque o refresh esperaria a si mesmo. Agora o access token sai da memória **antes** do logout quando o token é recusado. Não há o que revogar, porque o servidor já recusou o refresh token. O logout manual, com token válido, continua revogando a sessão no servidor.
2. **Push token e fuso numa sessão pendente** (`App.tsx`). Os dois efeitos rodavam quando `isAuthenticated` virava `true`. Numa sessão pendente, rodariam sem token, falhariam e não repetiriam quando a sessão voltasse, porque `isAuthenticated` não muda. Agora esperam o access token (`hasAccessToken`).
3. **Timer aberto nos testes:** o `auth.store.refreshLoop.test.ts` agora zera a recuperação, e o Jest encerra sem handle aberto.

### 3.6 O que fica aberto

- **Sessão revogada em outro aparelho e este offline:** o usuário continua vendo os dados do cache até a rede voltar. Aí o refresh leva 401 e o app desloga. Os dados já estavam no aparelho, então não há exposição nova.
- **Detecção de reuso de refresh token:** continua para o CP de segurança, como pedido. O single-flight já deixa o app pronto: com um refresh por vez, a rotação não tem mais corrida dentro do app.
- **Duas instâncias do app** (raro, ex.: extensão): cada uma tem o seu single-flight. A detecção de reuso precisa considerar isso.

---

## 4. Checklist do aparelho (build de development)

> Use **API local + Atlas `test`**. A URL padrão do app é a de produção.

1. **Modo avião com sessão salva:** entre no app, navegue pela Home e pelo Me (o cache fica salvo), feche o app, ligue o modo avião e abra de novo.
   **Esperado:** abre na Home, **não** no login, com nome, metas e dados do cache, e o banner "sem conexão". Tocar em algo que precisa da API mostra o erro de rede de sempre.
2. **A rede volta:** desligue o modo avião com o app aberto.
   **Esperado:** em poucos segundos o refresh acontece, sem tela de login, e os dados se atualizam. No terminal da API aparece **um** `POST /auth/refresh 200` (busque `@event:"http/request"` com a rota `/auth/refresh`).
3. **Primeiro plano:** com a API local parada (simula 5xx ou rede), abra o app, mande-o para o fundo, suba a API e volte ao app.
   **Esperado:** o refresh acontece ao voltar e o app segue logado.
4. **Sem martelar:** com a API parada e o aparelho online, deixe o app aberto 2 minutos.
   **Esperado:** no log da API, ao subir de novo, no máximo cerca de 1 tentativa por minuto depois das primeiras (2 s, 5 s, 15 s, 30 s).
5. **Token recusado (desloga normalmente):** troque a senha da conta de teste (por outro aparelho ou pelo fluxo de redefinição) ou, em development, incremente o `tokenVersion` do usuário no Atlas `test`. Com o access token vencido (espere 15 min ou reabra o app), use o app.
   **Esperado:** **um** `POST /auth/refresh 401`, um logout e a tela de login, sem loop.
6. **Vários 401 ao mesmo tempo:** abra a Home com o access token vencido (várias queries juntas).
   **Esperado:** **um** `POST /auth/refresh` no log, seguido das requisições refeitas com 200.

---

## 5. Arquivos

- **API:** `utils/recipeRestrictions.utils.ts`, `controllers/pulseAi.controller.ts`, `controllers/pantryScanner.controller.ts`, `utils/logSafety.utils.test.ts`, `utils/recipeRestrictions.utils.test.ts`.
- **Mobile:**
  - `src/store/auth.store.ts`;
  - `src/hooks/useSessionRecovery.ts` (novo);
  - `App.tsx`;
  - testes: `src/store/auth.store.sessionOffline.test.ts` (novo), `src/hooks/useSessionRecovery.test.tsx` (novo), `src/store/auth.store.refreshLoop.test.ts`.
- **Docs:** `docs/fixes/cp-n0-1-monitoramento-logs-posthog.md`, com a seção 5.2, itens 1 e 4, marcada como resolvida e a operação do PostHog renomeada na tabela 3.3.

Não houve mudança na API de `/auth/refresh`, nas regras da IA, na decisão de álcool, nas restrições, nos limites, nos pagamentos nem nos textos. Nenhuma biblioteca nova, nenhuma mudança em `eas.json` nem nas variáveis do EAS, nenhum build e nenhum commit.
