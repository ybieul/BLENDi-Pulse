# CP-N0.3a — Streak que zera por engano, cache limpo em todo logout, cota de IA que não zera e XP perdido no horário de verão

**Data:** 07/12/2026 · **Base:** CP-N0.3, ainda sem commit · **Sem commit**, como pedido

**Entrega**
- **Streak:** parou de zerar por engano perto da meia-noite. Blend de anteontem não conta mais como dia seguido.
- **XP e missão:** usam o dia local certo também no dia de troca de horário de verão. Nos dias comuns a chave é a mesma de antes.
- **Cota diária de IA:** zera em conta antiga sem data de reset gravada. O ciclo mensal do Pantry tinha o mesmo defeito e também foi corrigido.
- **Logout:** qualquer logout ("Sair", forçado por token recusado ou exclusão) apaga do aparelho o cache e os dados da conta. Os blends offline ainda não enviados ficam guardados no nome da conta e só voltam para ela.
- **`STREAK_GRACE_HOUR`:** comentário com a regra exata.

Nenhum limite, valor de XP, texto, fluxo de IA ou pagamento mudou. Nenhum log novo.

---

## 1. Verificação

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, api, mobile) | ✅ 3/3 |
| `pnpm lint` (shared, api, mobile) | ✅ 3/3, 0 avisos |
| Suíte do shared | ✅ 74/74 |
| Suíte da API | ✅ 1715/1715 (+41) |
| Suíte do mobile | ✅ 98 suítes, 1392/1392 (+5) |

Testes novos:
- `api/src/controllers/blendLog.streak.cpN03a.test.ts`: 21 casos.
- `api/src/services/dayKey.cpN03a.test.ts`: 9 casos.
- `api/src/controllers/pulseAi.dailyReset.cpN03a.test.ts`: 7 casos.
- `api/src/controllers/pantryScanner.scanCycle.cpN03a.test.ts`: 4 casos.
- `mobile/src/store/auth.store.logoutCleanup.cpN03a.test.ts`: 5 casos.

Também conferi que os testes pegam os erros. Voltei temporariamente o código antigo de cada correção e rodei os testes, depois restaurei:
- **Streak antigo:** reprova 10 dos 14 casos de dia seguinte.
- **Perfil do Pulse AI com `?? new Date()`:** reprova os casos de campo ausente e nulo.
- **`logout()` sem a limpeza central:** reprova os casos de logout forçado, de devolução da fila e do "Sair".

---

## 2. Tarefa 1 — Streak (A1)

`blendLog.controller.ts`:
- **`isPreviousDayInTimezone`**, mesma assinatura: `diffDays(toLocalDateKey(prev, tz), toLocalDateKey(cur, tz)) === 1`.
- **"Mesmo dia"** (antes a linha 272): `isSameLocalDayInTimezone`, que compara `toLocalDateKey(a) === toLocalDateKey(b)`. A semântica é a mesma: um teste comparou com `isSameDayInTimezone` em 3000 pares de instantes em 5 fusos e os resultados bateram.
- **Resto da regra:** igual. O mesmo dia faz `$max` com piso 1, o dia seguinte faz `$inc` e um buraco volta para 1. Proteção e tolerância ficam para o CP-N1.4.

`toLocalDateKey` é um invólucro novo e fino no `timezone.utils.ts` da API. Ele valida o fuso com o erro da API (400 `timezone/invalid`) e chama o `toLocalDate` do shared. Sem ele, um fuso corrompido no banco viraria 500, porque o `errorHandler` não conhece o `InvalidTimeZoneError` do shared. Para o mesmo fim existe `todayLocalDateKey(tz, now)`, que chama o `todayLocalDate` do shared.

| Caso testado | Antes | Agora |
|---|---|---|
| SP: ontem 22:00 → hoje 00:30 | zerava | seguido |
| SP: ontem 23:59 → hoje 02:59 | zerava | seguido |
| SP: anteontem 23:00 → hoje 00:30 | contava como seguido | **não** seguido |
| Auckland: ontem 10:00 → hoje 11:30 | zerava | seguido |
| NY dia de 25 h (31/out 23:30 → 1/nov 23:30; 1/nov 00:10 → 2/nov 00:05) | 1 dos 2 errado | seguido |
| NY dia de 23 h (7→8/mar e 8→9/mar perto da meia-noite) | 1 dos 2 errado | seguido |
| Mesmo dia (SP 00:10 → 23:50) | não soma | não soma (`$max`, piso 1) |

## 3. Tarefa 2 — Chave do XP e data da missão (A2)

- **`xp.service.ts` `formatLocalDateKey(tz, now = new Date())`:** agora é `todayLocalDateKey(tz, now)`. Antes vinha de `getMidnightUTC`. A função foi exportada para teste.
- **`missionProgress.service.ts` `formatMissionDate(tz, now = new Date())`:** mesma troca. Ela já estava certa; mudou para as duas usarem a mesma fonte.
- **Produção:** o relógio atual continua sendo usado (`now` tem valor padrão). Os chamadores não mudaram.
- **Saída:** igual a antes, `'YYYY-MM-DD'`.

Testes:
- **Auckland, 27/09/2026 (início do horário de verão)**, às 00:30, 10:00 e 23:59: a chave é `2026-09-27`. A chave antiga dava `2026-09-26`, e o teste registra isso.
- **Auckland, 05/04/2026 (fim do horário de verão)**, às 00:30, na 02:30 repetida e às 23:30: a chave é `2026-04-05`.
- **SP e NY em dias comuns:** a chave é igual à do algoritmo antigo, conferida a cada 7 minutos durante 3 dias.

## 4. Tarefa 3 — Cota diária de IA (A4) e outros `*ResetDate`

**O mecanismo era outro, com o mesmo efeito.** O relatório do N0.3 atribuiu o problema ao Intl, que formata `undefined` como "agora". Na verdade, o perfil (`findPulseAiUserProfile`) já trocava o campo ausente por `new Date()`. A data sempre parecia "hoje", o reset nunca rodava e, como o reset é o único lugar que grava a data, o campo nunca aparecia. Resultado: a cota de mensagens e a prévia diária nunca zeravam.

Correção em `pulseAi.controller.ts`:
- **Perfil:** o campo ausente fica ausente (`aiUsageResetDate?: Date`).
- **`isAiUsageFromToday(date, now, tz)`:** ausente ou nulo dá `false`; senão compara os dias com `toLocalDateKey`.
- **`resetDailyAiUsageIfNeeded(user, now = new Date())`:** a trava otimista continua. O filtro usa `aiUsageResetDate: user.aiUsageResetDate ?? null`; no MongoDB, `null` casa com o campo ausente ou nulo. Isso cobre um caso a mais que o `$exists: false` do Pantry diário, que não pega o campo gravado como `null`. Zera `dailyAiUsage` e `dailyAiPreviewUsage` e grava a data, como antes.

Pontos conferidos:

| Campo | Situação | Ação |
|---|---|---|
| `aiUsageResetDate` (mensagens e prévia do Pulse AI) | o problema acima | ✅ corrigido |
| `pantryReadDayResetDate` (leituras diárias do Pantry Pro) | já tratava o ausente (`$exists: false`) | mantido |
| **`scanResetDate`** (ciclo mensal do Pantry grátis) | **mesmo problema.** O perfil trocava o ausente por `new Date()`; o reset filtrava por essa data inventada, não casava com nada no banco e o grátis ficava preso em 3 scans para sempre | ✅ corrigido (abaixo) |
| `getPantryScanStatus` (`GET /users/me`) | ausente dá `null` (o app não mostra o saldo) | mantido: só exibe; o primeiro scan grava a data |

Correção do Pantry:
- O perfil ganha a marca interna `scanResetDateMissing`. `scanResetDate` continua como `Date`, porque uma dúzia de pontos só o exibe.
- `resetScanCycleIfNeeded(user, now)` trata o ausente como ciclo vencido. Ele zera `scanCount`, a prévia do ciclo e as leituras do ciclo, e grava o vencimento em **`now + 1 mês`**, a mesma regra do cadastro Google/Apple (`addMonths(new Date(), 1)`). O filtro é `scanResetDate: null`.
- Pro continua sem reset.

Testes:
- **Pulse AI**, ponta a ponta pelo `GET /pulse-ai/usage` com um "banco" em memória que segue a regra do `null`: campo ausente zera e grava a data; depois do reset a contagem volta a valer sem novo reset; campo nulo zera; mesmo dia mantém; outro dia zera com a trava pela data antiga.
- **Pantry:** campo ausente zera e grava o ciclo com vencimento em +1 mês; ciclo em dia não mexe; ciclo vencido avança mês a mês como antes; Pro sem data não mexe.

## 5. Tarefa 4 — Logout limpa tudo (A6)

**Ponto único:** `auth.store.ts`, usado por `logout()` e `deleteAccount()`.

Ordem no `logout()`:
1. Chama a API de logout, se houver token.
2. Apaga o refresh token.
3. Chama `setUser(null)`.
4. Tira a sessão: `accessToken` nulo e `isAuthenticated` falso.
5. Chama `clearAccountDeviceData(userId)`.
6. Chama `clearAccountQueryCache()`: `cancelQueries()`, depois `queryClient.clear()` (queries e mutations), depois `queryPersister.removeClient()`.
7. Encerra RevenueCat e analytics.

A limpeza vem depois de tirar a sessão, então nenhuma busca nova sai com o token antigo, e as que estavam em andamento são canceladas antes de apagar. O login seguinte não é afetado: o teste faz o login real da conta B logo depois.

A gravação do cache no aparelho tem atraso de 1 s (throttle). Depois do `clear()`, a última gravação pendente já é a do cache vazio, então nada da conta A é gravado de volta.

O `MeScreen` deixou de chamar `queryClient.clear()` e de apagar a marca de onboarding (as duas coisas estavam duplicadas). A tela continua igual: "Sair" chama `logout()` e a exclusão mostra o mesmo aviso.

### O que é limpo e o que fica

| Dado no aparelho | Onde | No logout | Por quê |
|---|---|---|---|
| Cache do React Query em memória (queries e mutations) | `config/queryClient` | 🧹 limpo | dados da conta |
| Cache do React Query guardado (`blendi_query_cache`) | MMKV `blendi-pulse` | 🧹 removido | dados da conta; as chaves não têm `userId` |
| Marca de onboarding pendente | MMKV `blendi-pulse`, **por conta** (`onboarding_completed:<id>`, CP-N0.3b) | 📦 **fica** para a própria conta retomar; a exclusão apaga | ver seção 10. Antes era global: ficando, a conta B entrava no onboarding da A; apagada, a A perdia o onboarding pendente |
| Conta da sessão (`session_user_id`, CP-N0.3b) | MMKV `blendi-pulse` | 🧹 removida | só vale enquanto a sessão existe |
| Foto de perfil (`profile_photo_<id>`) | MMKV `blendi-pulse` | 🧹 removida | foto da conta; é refeita do servidor |
| Última prévia do Pantry | MMKV, por conta | 🧹 removida | já era limpa (CP-1.1.4b) |
| Listas de compras com edição não enviada | cache do React Query + marca no MMKV | 📦 **guardadas no nome da conta** (`shopping_lists_pending:<id>`, CP-N0.3b); voltam ao cache, marcadas como pendentes, quando a mesma conta entra; a exclusão descarta | ver seção 10 |
| Blend ativo, último blend, timer em andamento | zustand persistido (`blend.store`) | 🧹 zerados (`resetForSignOut`) | receitas da conta |
| Protocolo pendente do Pulse AI, onboarding em andamento | stores em memória | 🧹 zerados | dados da conta na sessão |
| Total de XP (gamificação) | store em memória | 🧹 zerado | já era zerado pelo `setUser(null)` |
| **Fila offline de blends** | MMKV `blendi-pulse` | 📦 **guardada no nome da conta** (`pending_blend_logs:<id>`); volta quando a mesma conta entra | antes seria enviada **como a conta B**. Apagar perderia blends da A num logout forçado. Na exclusão, é descartada. Sem `userId` conhecido, é descartada (não tem dono) |
| Progresso do tutorial | MMKV, por conta | fica (a exclusão apaga) | decisão do CP-C2a: retomar no próximo login; é lido só para a mesma conta |
| Roteiro do tutorial em cache | MMKV | fica | conteúdo do app, não da conta |
| Duração do timer | `blend.store` | fica | preferência do aparelho |
| Tema, idioma | MMKV próprios | ficam | do aparelho (testado) |
| Chave de criptografia do MMKV | SecureStore | fica | do aparelho |

Corrida tratada: um envio da fila em andamento quando o logout acontece (`reconnectSync.utils.ts`). Agora o envio para se a conta logada mudar no meio e não devolve item à fila principal, senão o item iria pela conta seguinte. Sem conta logada, ele não tenta enviar.

Testes, com armazenamento em memória por namespace, `queryClient` e persister reais:
- **Logout forçado real e login real de B:** a conta A tem cache, fila, marcas, foto e blend ativo, e o refresh devolve 401 no restore. Depois do logout forçado, nada da A sobra em memória nem no aparelho. A conta B entra pelo login real, não cai no onboarding, não recebe a fila da A e o cache continua sem nada da A.
- **Volta da fila:** a fila da A volta quando a própria A entra de novo.
- **"Sair":** limpa igual.
- **Exclusão:** limpa igual e descarta a fila; a A entrando de novo não recebe nada.
- **Dados do aparelho:** tema e idioma ficam.

## 6. Tarefa 5 — `STREAK_GRACE_HOUR`

O comentário em `planLimits.ts` agora tem o texto da sua decisão de 04/12, palavra por palavra, com a nota de que a regra é implementada no CP-N1.4. O valor (12) e o teste não mudaram.

## 7. Checklist do aparelho

- [ ] Fazer um blend antes da meia-noite e outro depois (até 02:59, fuso de SP). O streak sobe 1 e não volta para 1.
- [ ] No dia seguinte sem blend no dia anterior, fazer um blend. O streak volta para 1, como antes.
- [ ] Conta A com dados na Home e Track → **Sair** → entrar com a conta B. Nada da A aparece em Home, Track, Me, favoritos nem listas de compras.
- [ ] Repetir o item anterior, mas desligar a internet logo depois do login de B e fechar e abrir o app. Nada da A aparece; telas vazias ou da B.
- [ ] Conta A com um blend feito offline (fila pendente) → Sair → B entra online. O blend da A **não** aparece no histórico da B. A entra de novo → o blend da A é enviado (no próximo reconectar ou abertura do app).
- [ ] Logout forçado: revogar a sessão da conta A (por exemplo, trocar a senha em outro aparelho) e abrir o app. Ele cai no login. Entrar com B: nada da A.
- [ ] Excluir uma conta de teste e entrar com outra: nada da conta excluída.
- [ ] (N0.3b) Criar conta A e sair no meio do onboarding → entrar com B (vai direto para a Home) → sair → entrar com A. A volta para o onboarding.
- [ ] (N0.3b) Com a conta A, desligar a internet, marcar itens numa lista de compras ("salvo no aparelho") → religar a internet só depois de sair → entrar com B. A lista da A não aparece. Sair → entrar com A. A edição está lá e chega ao servidor (conferir em outro aparelho ou depois de reinstalar).

## 8. Pontos de atenção

- **Envio duplicado possível, mas raro:** se o envio de um blend der certo no mesmo instante em que o logout acontece, o item fica na fila guardada e pode ser enviado de novo quando a A voltar.
- Resolvidos no CP-N0.3b (seção 10): a espera para enviar o que foi guardado, as edições de lista de compras perdidas e o onboarding pendente perdido.

## 9. Arquivos

API:
- `utils/timezone.utils.ts`: `toLocalDateKey` e `todayLocalDateKey`.
- `controllers/blendLog.controller.ts`: streak.
- `services/xp.service.ts`, `services/missionProgress.service.ts`: chave do dia.
- `controllers/pulseAi.controller.ts`: cota diária.
- `controllers/pantryScanner.controller.ts`: ciclo mensal.
- 4 testes novos.

Mobile:
- `store/auth.store.ts`: limpeza central e devolução da fila no `setUser`.
- `store/blend.store.ts`: `resetForSignOut`.
- `utils/pendingBlends.utils.ts`: guardar, devolver e descartar por conta.
- `utils/reconnectSync.utils.ts`: corrida do logout.
- `utils/profilePhotoCache.utils.ts` (novo; `ProfilePhoto.tsx` reexporta dele).
- `screens/MeScreen.tsx`: limpezas duplicadas removidas.
- 1 teste novo.

Shared:
- `planLimits.ts`: comentário do `STREAK_GRACE_HOUR`.

Docs:
- `cp-n0-3-base-datas-limites-cache.md`: A1, A4 e A6 marcados como resolvidos; A2 como resolvido em parte.

CP-N0.3b (mobile):
- `store/auth.store.ts`: marca de onboarding por conta, conta da sessão, migração da marca antiga e listas guardadas e devolvidas.
- `utils/shoppingListSync.utils.ts`: guardar, devolver e descartar listas por conta.
- `hooks/useNetworkStatus.ts`: checagem de pendências por conta.
- `store/auth.store.logoutCleanup.cpN03a.test.ts`: +9 casos.

Não mexi em `eas.json` nem nas variáveis do EAS. Não rodei `eas build`. Não commitei.

---

## 10. CP-N0.3b — Onboarding pendente e edições de lista de compras não se perdem mais

Pedido depois do N0.3a: corrigir os dois pontos que ficaram na seção 8.

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, api, mobile) | ✅ 3/3 |
| `pnpm lint` (shared, api, mobile) | ✅ 3/3, 0 avisos |
| Suíte do shared | ✅ 74/74 |
| Suíte da API | ✅ 1715/1715 |
| Suíte do mobile | ✅ 98 suítes, 1401/1401 (+9) |

Conferi que os testes pegam os problemas: com a marca global e sem a devolução das listas, 5 dos casos novos falham.

### 10.1 Onboarding pendente por conta

- **A marca passou a ser por conta:** `onboarding_completed:<id>`. O logout não apaga mais; só a exclusão apaga. Quem sai no meio do onboarding volta para ele ao entrar de novo, e outra conta não herda a marca.
- **A restauração de sessão decide antes de o perfil chegar** (offline, ele pode nem chegar). Para isso, `setUser` guarda a conta da sessão (`session_user_id`), e o logout a apaga.
- **Login, Google/Apple e cadastro** usam o id que vem na própria resposta do servidor.
- **Migração da marca antiga (global):**
  - Num aparelho com sessão, ela vale para a conta da sessão e é copiada para a chave dela no primeiro `setUser`.
  - Sem sessão guardada (sobra de um logout de versão anterior), ela é descartada na abertura do app, para não levar a próxima conta ao onboarding.
- **Testes:**
  - B entra sem onboarding; a A volta e retoma, inclusive depois do "Sair".
  - Concluir o onboarding grava a marca da conta.
  - A exclusão apaga a marca.
  - A marca antiga com sessão migra para a conta da sessão; sem sessão, é descartada.
  - Com sessão pendente, o onboarding é decidido antes de o perfil chegar.

### 10.2 Edições de lista de compras guardadas por conta

- **Por que sumiam:** a edição offline mora no cache do React Query (`shoppingListDetail`), e o logout apaga o cache.
- **No logout, antes de apagar o cache:** as listas marcadas como pendentes são guardadas em `shopping_lists_pending:<id>`, e as marcas são limpas. A conta seguinte não vê nem envia nada.
- **No login da mesma conta (`setUser`):** as listas voltam ao cache e são marcadas como pendentes. Entram como dado "fresco", então nenhuma busca nova sobrescreve a edição antes do envio (por até 5 min, o `staleTime`).
- **Exclusão:** descarta as listas guardadas.
- **Envio na hora:** o `useNetworkStatus` checava pendências uma vez por processo e agora checa **uma vez por conta logada**. Ao entrar de novo, a fila de blends e as listas devolvidas são enviadas logo, sem esperar o próximo reconectar. Sem conta logada ele não checa, porque o envio sairia sem sessão.
- **Testes:**
  - A lista some no logout, B não a recebe, e a A a recebe de volta marcada como pendente e "fresca".
  - De ponta a ponta: com a A de volta, a sincronização faz o `PUT` da lista com o token da A e limpa a marca.
  - A exclusão descarta as listas.

