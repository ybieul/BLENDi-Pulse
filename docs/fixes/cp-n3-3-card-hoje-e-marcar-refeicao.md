# CP-N3.3 — Card "Hoje" e marcar refeição com 1 toque (¼ ½ ¾, comi diferente, pulei), planejado no Diário, Meus alimentos e refeições salvas no "+", marcar offline (sem nada hardcoded)

Data: 17/12/2026 · Base: `fbd5cbd` (CP-N3.2) · Status: implementado, não commitado.
Shared + API (só aditivo: rotas novas, campos opcionais, códigos novos, com 3 mudanças intencionais documentadas) + app (card "Hoje", folha de marcação, "Comi algo diferente", Diário, "+", fila). Nenhuma biblioteca nova. Nenhum nome de alimento ou refeição, valor nutricional ou id em log, Sentry ou PostHog. `package.json`, lockfile e `eas.json` sem mudança.

---

## 0. Decisões tomadas durante o CP

### Decisões do Gabriel (17/12), além das 9 do prompt

| # | Ponto | Decisão |
|---|---|---|
| G1 | Cópia e "Igual a ontem?" de uma refeição marcada | A cópia **vira marcação** (`source: 'diet_plan'`) quando a refeição existe na versão da dieta do dia de **destino**, ainda não está marcada lá e é a 1ª do lote para aquela refeição. Grava `dietPlanId`, `dietPlanVersion` e `dietPlanRevision` do destino, mais `dietMealId`/`dietOptionId`, e mantém status e porção do original. Se a **opção** não existe no destino, ou em qualquer outro caso, vira cópia comum (`source: 'copy'`) **sem** `dietMealId`/`dietOptionId`, nem no registro nem nos itens. Colisão do índice nunca derruba o lote. |
| G2 | Opção marcável no grátis | A de **menor rótulo existente** na refeição: A, senão B, senão C. Mesma função pura no shared (`freeMarkableOption`) para API e app. Outra opção no grátis → 403. |
| G3 | Desfazer depois de uma **substituição** | **Volta ao estado anterior**: reenvia a marcação anterior (opção, porção, status e, no "Comi diferente", os itens) com `clientRequestId` novo. Desfazer da 1ª marcação do dia → DELETE (ou tira da fila). |
| G4 | "Comi algo diferente" | **Pode misturar** itens de alimento e itens "total" avulsos na mesma marcação. |

### Contradições encontradas no código

| Contradição | Como foi resolvida |
|---|---|
| O prompt dizia "desmarcar = DELETE /food-logs/:id (já existe)", mas o DELETE recusava `diet_plan` (`DELETABLE_SOURCES` = manual, copy, blend → 409). | **T1:** o DELETE passa a aceitar `diet_plan`, `user_food` e `saved_meal` (204). O PATCH continua recusando essas origens com 409 `foodLog/not-editable`: mudar = marcar de novo pela rota de marcação. |
| "Pulei" sem valores, mas o FoodLog exige ≥ 1 item e totais. Não existia um "Pulei" para copiar. | **T2:** grava **1 item zerado com o nome da refeição** (`buildSkippedDietMealLogItems`). Não soma nos anéis e conta para o streak (regras que já existiam para `skipped`). |
| O `diaryUndo` só desfazia exclusão. Não servia para desfazer uma marcação nem uma substituição. | Desfazer próprio no marcador (`useDietMealMarker`): espera o POST no ar; 1ª marcação → DELETE pelo id ou tira da fila; substituição → G3. Usa o mesmo `UNDO_WINDOW_MS` (5 s) e o evento `log_undone`. |
| A D10 do N3.2 (buscar o alimento para o rótulo da porção) também alimentava os **totais ao vivo** do rascunho. | **T7:** sai só a busca para o rótulo (agora vem `servingLabel` na resposta). `useUserFoodsByIds` continua para os totais ao vivo e o cache. |
| O prompt pedia o FoodPicker do N3.2 no "+", mas ele é tela da TrackStack, fora da folha do "+" (folha sobre tela sobre folha). | **T5:** Meus alimentos e Refeições salvas são **passos dentro da folha** do `RegisterSheet` (`RegisterStep`), reaproveitando `useUserFoodSearch` e `UserFoodRow`. A busca lista só ativos, como no N3.2. |
| `dietMealId`/`dietOptionId` existiam só **nos itens**. Não dava para ter índice único nem achar "a marcação daquela refeição". | **T3:** `dietMealId`, `dietOptionId`, `portionFraction` e `dietPlanRevision` passam a existir **no registro** (opcionais, gravados só pelo servidor). Índice único parcial `diet_mark_unique`. No caminho manual, o servidor descarta os ids mandados nos itens. |

### Decisões técnicas dos agentes (mudam comportamento ou interpretam o prompt)

| Ponto | Decisão |
|---|---|
| Idempotência × substituição | O `clientRequestId` do registro fica o da 1ª marcação. Os das substituições vão para `markRequestIds` (últimos `DIET_MARK_REQUEST_IDS_MAX` = 20). Detalhes na seção 3. |
| Ordem da fila | `clientMarkedAt` (instante do toque, sempre mandado pelo app): um toque mais velho que o gravado volta 200 `unchanged`, sem aplicar. |
| Erro de não-Pro na marcação | **T9:** 403 `plan/pro-required` com `data { feature: 'diet_option' }` (sem `limit`). O app abre o paywall `pro_feature` (regra B6 do N3.2). |
| Eventos | **T8:** `meal_marked { option, on_time }` e `meal_skipped` saem **do app** (ele sabe a hora do toque mesmo offline), uma vez por ação, nunca no reenvio da fila. `planned` saiu do catálogo. |
| Refeição sem horário | `on_time` = true se marcada no próprio dia. `mealSlot`: hora local do toque no fuso da conta; a substituição mantém o slot da 1ª marcação. |
| "Comi algo diferente" | **T6:** é uma **tela** da TrackStack (`DietDeviation`, `initial: false`), não folha sobre folha. Estado local num reducer (`model/deviationDraft.ts`), sem o `dietDraftStore`. Ao sair, volta para a Home quando veio do card. |
| Offline × dieta ativa | Marcar offline só quando a dieta **ativa** guardada cobre o dia (`localDate ≥ activeFrom` e `activeTo` nulo). Fora disso: "Precisa de internet para isso." |
| Desmarcar o que já está no servidor, sem rede | "Precisa de internet". Não existe fila de DELETE (risco na seção 12). |
| Substituição na fila | **Sem lápide**: a nova marcação tira a pendente da mesma refeição/dia e entra no lugar. Online com pendente da mesma refeição, a nova também vai pela fila (para manter a ordem). |
| Arquivado no registro | Alimento arquivado **pode** ser registrado: é dado da pessoa; arquivar só tira das listas. |
| Ponto de entrada do desarquivar | "Restaurar" no aviso "Alimento arquivado" do `DietItemsEditor` (dieta e refeição salva). Justificativa na seção 1. |
| "Agora não" do convite | Sem prazo (seção 7). |
| Ícones do `RegisterMenu` | 22/18 viraram `iconLg`/`iconMd` (24/20). Mudança visual pequena, para não ter número solto. |

## 1. Rotas e contratos (API)

Todas exigem autenticação. Schemas de entrada e resposta em `packages/shared/src/schemas/dietMarking.ts`; os testes de contrato validam as respostas com eles. Detalhes em `docs/api/endpoints.md`, inclusive a seção nova "Intentional behavior changes (CP-N3.3)".

### Rotas novas

| Rota | Corpo / query | Sucesso | Erros próprios |
|---|---|---|---|
| `POST /diet-plan/meals/:mealId/log` | `markDietMealSchema`: `localDate`, `status?` (`eaten` padrão, `skipped`, `deviated`), `optionId?`, `portionFraction?` (0,25/0,5/0,75/1), `items?` (1–30, alimento ou total), `clientRequestId`, `clientMarkedAt?` (ISO com fuso) | 201 `created` · 200 `replaced` ou `unchanged`. Resposta `{ foodLog, outcome, previous }` | 400 `foodLog/date-out-of-window` · 404 `dietPlan/not-found` (`data.revision` se já houve dieta) · 404 `dietPlan/meal-not-found` · 404 `dietPlan/option-not-found` · 403 `plan/pro-required` `{ feature: 'diet_option' }` · 400 `validation/invalid-input` com `errors[{ field: 'items.<i>', message, reason }]` · 400 `dietPlan/option-empty` · 409 `foodLog/daily-limit` (só na 1ª marcação do dia) · 409 `foodLog/client-request-id-conflict` |
| `GET /diet-plan/day?date=` | `dietDayQuerySchema` | 200 `{ day }`: versão (`id`, `version`, `revision`, `activeFrom`, `activeTo`, `status`), `dayTypeId`, `isPro`, refeições por horário com `inDayType`, `referenceOptionId`, `lastEatenOptionId`, `tapOptionId`, opções (`label`, `totals`, `markable`) e `mark` (`foodLogId`, `status`, `optionId`, `portionFraction`, `totals`, `mealSlot`, `updatedAt`), mais `unmatchedMarks` | 404 `dietPlan/not-found` (`data.revision`) · 400 `dietPlan/date-out-of-window` |
| `POST /food-logs` com `userFoodId` | `userFoodLogSchema`: `userFoodId`, `quantity`, `unit`, `servingId?` (obrigatório com `serving`), `mealSlot`, `localDate`, `clientRequestId`. O controller escolhe o schema por `isUserFoodLogBody` (não é `z.union`). | 201 · 200 no reenvio. `source: 'user_food'`, valores do servidor | 404 `userFood/not-found` (alheio ou inexistente) · 400 com campo `quantity`/`unit`/`servingId` e `reason` · 409 id conflict |
| `POST /saved-meals/:id/log` | `logSavedMealSchema`: `localDate`, `mealSlot`, `clientRequestId`, `portionFraction?` | 201 · 200 no reenvio. `source: 'saved_meal'` | 400 `savedMeal/invalid-id` · 404 `savedMeal/not-found` · 400 `items.<i>` com `reason` |
| `POST /user-foods/:id/unarchive` | — | 200 `{ userFood }`. Idempotente (já ativo → 200 igual) | 403 `plan/pro-required` `{ limit: 'user_foods', max: 50 }` (grátis com 50 ativos) · 404 · 400 |

**Ordem das checagens na marcação:** corpo → reenvio (`clientRequestId` ou `markRequestIds` → `unchanged`) → toque velho (`clientMarkedAt` < gravado → `unchanged`) → janela → versão do dia → refeição → opção → Pro → itens sem conta → opção vazia → teto diário. O toque velho vem **antes** de versão, opção e Pro: um ex-Pro com toque antigo em B na fila recebe 200, não 403.

### Os 4 ajustes da Tarefa 0

| Ajuste | Como ficou |
|---|---|
| `servingLabel` | Item com `unit: 'serving'` traz `servingLabel` (`string \| null`; `null` = a porção sumiu do alimento) na dieta e na refeição salva. O app usa o rótulo da resposta; sem ele, "porção". |
| `data.revision` no 404 | Todo 404 `dietPlan/not-found` traz a revision da última versão quando a conta já teve dieta (GET, `?date=`, `/day` e marcação). Nunca revela a de outra conta. O app grava com `rememberServerDietRevision`. Rascunho nascido sem dieta + 409 + 404 com revision → PUT de novo com essa revision, uma vez, **sem perguntar**. A pergunta "Salvar a sua por cima?" continua quando o rascunho partiu de uma dieta desativada em outro aparelho, no 404 sem revision e no 2º 409. |
| `reason` no 400 de item sem conta | Todo 400 de item sem conta traz `reason` (`needs_density`, `needs_unit_weight`, `serving_not_found` etc.), sem dado do alimento. O app mostra `diet.unresolved.<reason>` no item até ele ser mexido. |
| Desarquivar | Rota acima. **Ponto de entrada:** botão "Restaurar" no aviso "Alimento arquivado — troque quando puder" do `DietItemsEditor`. Justificativa: `GET /user-foods` só lista ativos (uma lista de arquivados exigiria mudar a API), e é no item da dieta ou da refeição salva que a pessoa esbarra no arquivado, já com o id à mão. 403 com `limit` → paywall `quota_exhausted`. |

### Mudanças intencionais (registradas em `endpoints.md`)

| Onde | Antes | Agora |
|---|---|---|
| `DELETE /food-logs/:id` | 409 para `diet_plan`, `user_food`, `saved_meal` | 204 |
| `POST /food-logs` manual | `items[].dietMealId/dietOptionId` gravados como vinham | Aceitos (app antigo não leva 400), mas **descartados** |
| `POST /food-logs/copy` | Marcação copiada virava `copy` com os ids nos itens | G1: vira marcação do destino ou cópia comum **sem** os ids |

### FoodLog (`apps/api/src/models/FoodLog.ts`)

- Campos novos no registro: `dietPlanRevision`, `dietMealId`, `dietOptionId`, `portionFraction`, `markRequestIds` (interno), `clientMarkedAt` (interno). `servingId` no item.
- Índice único parcial `{ userId, dietMealId, localDate }` com nome explícito **`diet_mark_unique`** (`DIET_MARK_UNIQUE_INDEX_NAME`), só para `source: 'diet_plan'` e `dietMealId` string. Serve também à busca da última opção comida.
- Índice não único `{ userId, markRequestIds }`, parcial em `diet_plan`.
- `foodLogSchema` (resposta) ganhou os campos novos como opcionais: o cache persistido antigo continua válido.

**Arquivos:** `services/dietMealLog.service.ts`, `controllers/dietMealLog.controller.ts`, `services/userFoodLog.service.ts`, `services/foodLogCopy.service.ts`; funções puras em `packages/shared/src/diet/dietMarking.ts`.

## 2. Regra da versão do dia

| Situação | Resultado |
|---|---|
| Marcar ou ler o dia `d` | Vale a versão com `activeFrom ≤ d < activeTo`, **nunca a de hoje**. Ontem com a v1 e hoje com a v2: cada dia usa a sua. |
| Refeição que não existe nessa versão | 404 `dietPlan/meal-not-found` |
| Opção que não existe nessa versão | 404 `dietPlan/option-not-found` |
| Dia antes da primeira versão | 404 `dietPlan/not-found` |
| Dia fora da janela do `/food-logs` | 400 `foodLog/date-out-of-window`, antes de olhar a dieta |
| Refeição de **outro tipo de dia** | Pode marcar. No `/day` ela aparece só se estiver marcada, com `inDayType: false`. Nada no marcar bloqueia por tipo de dia (grátis incluído). |
| Marcação de refeição que saiu da versão | Vai em `unmatchedMarks` no `/day`. Continua apagável. |
| Dieta que começou hoje e foi desativada hoje | `/day` e marcar → 404. A marcação de hoje ainda pode ser apagada. |

O registro guarda `dietPlanId`, `dietPlanVersion` e `dietPlanRevision` da versão usada.

## 3. Regra da substituição (decisão 1)

| Regra | Como funciona |
|---|---|
| Uma marcação por refeição por dia | Marcar de novo (outra opção, outra porção, pulei, comi diferente) **atualiza o mesmo registro**, inclusive trocando o status. A resposta traz `previous` (estado anterior). |
| Idempotência | O `clientRequestId` do registro é **imutável** (o da 1ª marcação). O id de cada substituição entra em `markRequestIds` (`$push` + `$slice`, últimos 20). Id já visto (em qualquer um dos dois) → 200 `unchanged` com o estado **atual**, sem aplicar nada. Id de outra refeição ou de outro tipo de registro → 409. |
| `clientMarkedAt` | Instante do toque, mandado pelo app. Gravado na marcação aplicada. No futuro além de `DIET_MARK_CLIENT_CLOCK_SLACK_MINUTES` (5 min) vale como "agora" (relógio adiantado não trava as próximas). Opcional na API; o app sempre manda. |
| Toque antigo da fila | `clientMarkedAt` mais velho que o gravado → 200 `unchanged` (update condicional). Vem antes das checagens de versão, opção e Pro. |
| Corrida | Sem upsert. `findOne` → update condicional, ou `create` com captura do E11000. E11000 do `diet_mark_unique` → repete 1× como substituição (200, sem duplicar). O catch olha o índice (`keyPattern` ou o **nome**), não trata todo E11000 como conflito de id. |
| Slot mantido | A substituição mantém o `mealSlot` da 1ª marcação. |
| XP e streak | 1ª marcação: `isStreakEligible` + teto diário. Substituição: mantém o `streakEligible` gravado e não conta o teto. `onDayChangedSafely` depois da transação em todas as respostas, inclusive no reenvio. Comi ↔ pulei ↔ comi não dá XP em dobro (testado). |

## 4. Regra da opção que o toque marca

`resolveTapOption(meal, lastEatenOptionId, isPro)` no shared, a mesma no servidor (`tapOptionId` do `/day`) e no app.

| Caso | Opção do toque |
|---|---|
| Pro, já comeu essa refeição antes | A **última opção comida**: último FoodLog `diet_plan` daquela refeição com status `eaten`, por `localDate` e `updatedAt` decrescentes, até o dia. Só vale se a opção existe na versão. |
| Pro, primeira vez | A opção de **referência** (estrela). |
| Grátis | Sempre a **menor opção existente** (G2): A, senão B, senão C. Refeição só com B e C → B; C → 403. |
| Ex-Pro com referência B e última comida B | O toque marca A. A folha mostra B com cadeado. |
| Tipos de dia no grátis | Não bloqueiam: o card usa o tipo do dia normalmente. Só criar/editar tipos é Pro (N3.2). |
| Pulei e Comi diferente no grátis | Permitidos sobre qualquer opção (o 403 é só para `eaten` em opção não marcável). |

`optionId` sem `optionId` no corpo → o servidor escolhe pela tabela. O app sempre manda o `optionId` resolvido no toque (importante para a fila).

## 5. Cópia e "Igual a ontem?"

`POST /food-logs/copy` (usado pelo "Igual a ontem?" e pelo copiar refeição/dia do N2.3) segue a G1:

| Origem | Destino | Cópia |
|---|---|---|
| Marcação da dieta | Refeição e opção existem na versão do destino, não marcada lá, 1ª do lote | **Marcação** do destino: `source: 'diet_plan'`, versão e revision do destino, mesmo status, opção e porção, `copiedFromId`/`copyBatchId` |
| Marcação da dieta | Já marcada no destino | Cópia comum, sem vínculo |
| Marcação da dieta | Refeição ou opção não existem no destino, ou sem dieta no destino | Cópia comum, sem vínculo |
| Duas marcações da mesma refeição no lote (dado antigo) | — | Só a 1ª fica marcada |
| Registro comum com `dietMealId` legado nos itens | — | A cópia tira os ids |

- **Tudo ou nada:** a versão do destino e as marcações existentes são resolvidas **antes** da transação. Se ainda assim vier E11000 do `diet_mark_unique` (alguém marcou no meio), o lote é **refeito sem vínculo**. Reenviar o mesmo lote devolve as mesmas cópias.
- **Bug achado na revisão:** o `insertMany` do Mongo real lança `MongoBulkWriteError` **sem** `keyPattern`. O fake de teste mandava `keyPattern`, então escondia o erro: no Atlas, a cópia viraria 500. Agora o erro é reconhecido pelo **nome** do índice, e o fake imita o formato do driver. O teste falha sem a correção.
- A cópia vinculada é apagável (desmarcar).

## 6. Registrar Meus alimentos e refeição salva

| Regra | Meus alimentos (`POST /food-logs` + `userFoodId`) | Refeição salva (`POST /saved-meals/:id/log`) |
|---|---|---|
| Quem calcula | O servidor, por `computeItemNutrients` | O servidor, retrato de todos os itens × porção |
| Arquivado | **Pode registrar.** É dado da pessoa; arquivar só tira das listas. | Item de alimento apagado → 400 `items.<i>` com `reason` |
| Item "só total" | — | Refeição com um único item total → 1 item com o **nome atual da refeição salva** |
| Porção | `quantity` + `unit` (+ `servingId`) | `portionFraction?`: valores × fração, soma dos itens = total, quantidade nunca 0 |
| Cotas do grátis | **Não se aplicam** (só valem para criar). Testado com grátis acima de `FREE_USER_FOODS`. | Idem |
| Alheio | 404 (mesma resposta de inexistente) | 404 |
| Edição depois | DELETE 204; PATCH 409 `foodLog/not-editable` | Idem |

## 7. App

### Card "Hoje" (`features/diet/today/TodayCard.tsx`)

Fica entre `home.rings` e `home.streak` na Home. A altura é reservada enquanto carrega (o tutorial não desalinha). `onLayout` pede a remedição das âncoras.

| Estado | O que mostra |
|---|---|
| Com dieta | Até `HOME_TODAY_CARD_MAX_MEALS` (4) refeições do tipo de dia de hoje: pendentes primeiro por horário, sem horário no fim na ordem da dieta, depois as marcadas. Cada linha: hora, nome, selo A/B/C da opção do toque, kcal. "Ver todas" abre o Diário de hoje. |
| Só metas | "Faltam X kcal hoje" e o que falta de P, C e G, com o atalho "Registrar refeição" (registro rápido). |
| Sem dieta | Convite "Cadastre sua dieta e marque as refeições com um toque." com "Cadastrar dieta" e "Agora não". |
| Carregando / indisponível | Altura reservada / "Não deu para carregar a dieta de hoje." + "Tentar de novo". |

- **Toque:** marca (otimista), ✓ na linha, toast "Registrado · Desfazer". Trava síncrona: toque duplo não marca duas vezes.
- **Segurar** (padrão do `Pressable`, sem número novo): abre a folha.
- **Linha marcada:** o toque abre a mesma folha (mudar ou desmarcar).
- **Leitor de tela:** a linha lê hora, nome, opção, kcal e estado, com a pontuação do idioma (`diet.a11y.listSeparator`), sem o " · " visual. Ações sem repetição: não marcada → `activate` "Marcar" + `more` "Mais opções"; marcada → `activate` "Mais opções" + `unmark` "Desmarcar". `accessibilityState { busy, checked }`.

**"Agora não" sem prazo:** fica no MMKV com o id da conta na chave (`diet_today_invite_dismissed:<userId>`, `today/todayInvite.ts`), fora do `clearDietDeviceData`. Não tem prazo porque qualquer prazo seria um número arbitrário e o convite voltaria sem a pessoa pedir. Volta quando a própria pessoa mostra interesse: ao abrir Minha dieta ou tocar no convite. A Home assina o valor (`useSyncExternalStore`), então reaparece na hora.

### Folha de segurar (`marking/DietMarkSheet.tsx`)

| Bloco | Conteúdo |
|---|---|
| Título | Nome da refeição |
| "Quanto você comeu" | ¼ ½ ¾ Inteira (`DIET_PORTION_FRACTIONS`), com rótulo falado ("Um quarto"…). Marca a porção da opção do toque. |
| "Trocar opção" | A/B/C com kcal. No grátis, as não marcáveis com cadeado → paywall `pro_feature`. O leitor de tela diz a opção uma vez, com o aviso Pro. |
| "Comi algo diferente" | Abre a tela `DietDeviation` |
| "Pulei" | Marca `skipped` (toast "Marcado como pulado") |
| "Desmarcar" | Quando já está marcada |

Toda ação roda **depois** que a folha fecha. Marcação pendente não oferece "Comi algo diferente" sem conta no aparelho. Marcação órfã (refeição saiu da versão) → só "Desmarcar". A folha chama `useTutorialBlockingSurface`.

### "Comi algo diferente" (`screens/DietDeviationScreen.tsx`)

- Começa com os itens da opção. Usa o `DietItemsEditor` do N3.2 (quantidade, unidade, tirar, trocar pelo FoodPicker com alvo `deviation`) + "Adicionar total" (G4). Total ao vivo. Salvar → marcação `deviated` com os itens.
- Sem item → "Adicione pelo menos um item." Total avulso sem nome não entra. Toque duplo em Salvar marca uma vez.
- **Offline:** mudar quantidade ou tirar item funciona com escala linear dos `nutrients` do servidor. Trocar/adicionar alimento ou mudar unidade precisa do alimento em cache.
- Estados próprios: refeição que saiu da dieta do dia, e dieta de outro dia sem internet.
- Comentário no código: "salvar como nova opção C" fica para depois (decisão 3).

### Diário

| Item | Comportamento |
|---|---|
| "Planejado" | Refeição não marcada aparece dentro do `MEAL_SLOT` dela, com selo "Planejado" e botão "Marcar" (`accessibilityRole="button"`). Só em dias com dieta naquela data. Fora de `visibleTotals` e de `dayHasFood`: não soma nos anéis nem no resumo. Passado offline sem a versão do dia: não aparece. |
| Marcados | Mostram opção, porção e status ("Comi", "Pulei", "Comi diferente"). Tocar abre a folha do card, não a edição manual (`diet_plan` fora de `isEditableSource`). |
| Ações | Leitor de tela: "Mais opções" e "Desmarcar". Deslizar → "Desmarcar" pelo marcador (fila e servidor). `SwipeToDeleteRow` ganhou `extraActions` e `deleteLabel`. |
| Pendentes | Uma linha por refeição: a última da fila substitui a do servidor, com os valores do aparelho e "Aguardando envio". A linha do servidor que vai ser substituída fica esmaecida com "Será substituída pela marcação que aguarda envio". |
| Dias passados | Pode marcar dentro da janela. XP e streak seguem as regras da API. |

### "+" (`features/register/` e `features/diet/register/`)

- **6 opções, mesmo tamanho, nesta ordem:** Refeição da dieta, Registro rápido, Meus alimentos, Refeições salvas, Água, Blend. "Refeição da dieta" é a próxima pendente de hoje. Some sem dieta, com só metas, carregando, indisponível offline e com tudo marcado.
- Títulos e subtítulos em uma linha (`numberOfLines={textLines.single}`, reticências); o texto inteiro fica no rótulo falado.
- **Meus alimentos** (`UserFoodLogStep.tsx`): busca, "Mostrar mais", quantidade + unidade (`UnitPicker`), total ao vivo, motivo quando não dá conta, refeição sugerida pela hora. Vazio → atalho para Meus alimentos.
- **Refeições salvas** (`SavedMealLogStep.tsx`): lista → porção (inteira por padrão) → refeição sugerida pela refeição salva ou pela hora. Item sem conta desliga "Registrar".
- **Trava por sessão:** durante o envio, Voltar, o voltar do Android e "Escolher outro" ficam desabilitados. Erro destrava.
- **Resposta atrasada:** sucesso ou erro que chega com a folha já fechada, ou com outra folha aberta, **nunca fecha a folha nova**. O toast entra na fila e sai depois que a folha fecha.
- Erros ficam dentro da folha com o formulário preenchido. Sucesso e fila fecham a folha e mostram "Registrado" ou "Salvo — será enviado quando houver internet".
- `clientRequestId` novo por tentativa; rede/5xx → fila com o mesmo id.

## 8. Fila offline nova

| Ponto | Como ficou |
|---|---|
| Tipos | `PENDING_LOG_TYPES` = blend, food, hydration, **`diet_meal`**, **`user_food_log`**, **`saved_meal_log`**. Cada um com `clientRequestId`, `localDate` e o corpo do POST. Envio pelo `reconnectSync`, no mesmo ritmo. Fila persistida antiga continua sendo lida. `switch` exaustivo com `assertNever` em todos os pontos (envio, invalidação, totais, linhas do Diário, `PendingQueueNotice`). Textos em `queue.types.*`. |
| Substituição sem lápide | Marcar de novo tira o pendente da mesma (conta, dia, refeição) e enfileira o novo. O `clientMarkedAt` mais novo vence no servidor. Com rede e pendente da mesma refeição, a nova também vai pela fila. Sem valores no aparelho (`canQueue` false), vai direto e os pendentes daquela refeição saem. |
| Desmarcar | Pendente → sai da fila, sem DELETE. Marcação já no servidor, sem rede → "Precisa de internet para isso." |
| Desfazer | Marcação da fila → sai, e a que ela substituiu volta. 1ª marcação gravada → DELETE pelo id. Substituição → G3. Espera o POST no ar (cadeia serial por dia e refeição). Marcação enfileirada fica segurada durante `UNDO_WINDOW_MS`. POST que estourou o tempo: lápide + consulta ao servidor; apaga só o que este toque criou, ou reenvia a anterior. |
| Chegada tardia | Marcação que chega depois da lápide: apaga só se a resposta não é `unchanged`, não há marcação local mais nova e `foodLog.id`/`updatedAt` batem (`utils/lateDietMarkHandler.utils.ts`). |
| Recusas definitivas | `PERMANENT_LOG_ERROR_CODES` ganhou `dietPlan/meal-not-found`, `option-not-found`, `option-empty`, `not-found`, `date-out-of-window`, `plan/pro-required`, `userFood/not-found`, `userFood/invalid-id`, `savedMeal/not-found`, `savedMeal/invalid-id`. Mensagem própria sem nome (`queue.reasons.*`, ex.: "a refeição não está mais na dieta desse dia."). `DietServiceError` inesperado sem status → `unknown`, não rede (M15). |
| Valores locais | `buildDietMealLogSnapshot` do shared sobre os `nutrients` da dieta guardada × fração, com o **mesmo arredondamento** do servidor. Selo "Aguardando envio". Não soma nos anéis (regra do N2.3). |
| Versão ativa | Só marca offline se a dieta ativa guardada cobre o dia. Cache vencido (`DIET_PERSIST_MAX_AGE`) offline → "indisponível", não "sem dieta". |
| Cache | `CACHE_SCHEMA_VERSION` 6 → 7. Chave `['dietPlan','day',date]`; só a de **hoje** vai para o disco, validada pelo schema. Diário, fila, cópia, Desfazer e salvar a dieta invalidam o `day`. Pendente de outra conta no aparelho não aparece. |

## 9. Eventos e privacidade

| Evento | Quando | Propriedades |
|---|---|---|
| `meal_marked` | Comi ou comi diferente, uma vez por ação, nunca no reenvio | `option` (a/b/c; `other` no comi diferente e quando não há letra conhecida), `on_time` |
| `meal_skipped` | Pulei | nenhuma |
| `meal_logged` | Registrar pelo "+" | `source` (`user_food`, `saved_meal`) |
| `log_undone` | Desfazer | nenhuma |
| `paywall_viewed` | Cadeado de B/C (`pro_feature`), cota ao restaurar (`quota_exhausted`) | o que já existia |

- `on_time`: toque até `MEAL_ON_TIME_WINDOW_MINUTES` (60) depois do horário (antes também conta); no dia seguinte, não; sem horário, true no próprio dia (`isMealMarkedOnTime`).
- `meal_marked` e `meal_skipped` passaram a `source: 'app'` sem `planned`; `events.test.ts` ajustado.
- Nenhum nome, valor ou id em log, Sentry ou PostHog. `logSafety.utils.test.ts` cobre os arquivos novos e também o `foodLogCopy.service.ts` (lacuna antiga).

## 10. Nada hardcoded

**Constantes novas no shared:**

| Constante | Valor | Onde |
|---|---|---|
| `HOME_TODAY_CARD_MAX_MEALS` | 4 | `diet/dietConstants.ts` |
| `MEAL_ON_TIME_WINDOW_MINUTES` | 60 | idem |
| `DIET_PORTION_FRACTIONS` | = `BLEND_PORTION_FRACTIONS` (mesmo objeto) | idem |
| `DIET_PORTION_FULL` | 1 | idem |
| `DIET_MARK_STATUSES` | = `FOOD_LOG_STATUSES` | idem |
| `DIET_MARK_REQUEST_IDS_MAX` | 20 | idem |
| `DIET_MARK_CLIENT_CLOCK_SLACK_MINUTES` | = `BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES` (5) | idem |
| `DIET_DEVIATION_ITEMS_MAX` | = `DIET_ITEMS_PER_OPTION_MAX` (30) | idem |
| `MINUTES_PER_HOUR`, `MS_PER_MINUTE`, `HOURS_PER_DAY` | 60 · 60 000 · 24 | `dates/localDate.ts` |
| `FLOAT_NOISE_SIGNIFICANT_DIGITS` + `stripFloatNoise` | 12 | `schemas/nutrition.ts` (troca o `toPrecision(12)` solto) |
| `DIET_PRO_FEATURE_KEYS` / `DIET_PRO_FEATURES` | `diet_option` | `diet/dietErrorCodes.ts` |
| Códigos | `DIET_PLAN_ERROR_CODES.mealNotFound/optionNotFound/optionEmpty` | idem |

- O `dietMarking.ts` reaproveita `DIET_MEAL_TIME_PATTERN` de `schemas/diet.ts` (a cópia saiu).
- Tempos reaproveitados: `UNDO_WINDOW_MS`, `SHEET_CLOSE_MS`, `DIET_PERSIST_MAX_AGE`. Long press: padrão do `Pressable`.
- **Token novo:** `borderRadius.sheet` 28. O `RegisterMenu` passou a usar `sizes.control + spacing['3xl']`, `iconLg`/`iconMd`, borda hairline; o `RegisterSheet`, `touchTarget`, `sheetMaxHeight` e `borderRadius.sheet`.
- **i18n (en e pt-BR):** `dietToday.*`, `dietMark.*`, `deviation.*`, `queue.types.*`, `queue.reasons.*`, `register.dietMeal.*`, `register.diet.*`, `register.userFood.*`, `register.savedMeal.*`, `diet.items.restoreFood*`, `diet.mealEditor.remove*MarkedTodayMessage`, `diet.a11y.listSeparator`. Paridade conferida.

**Guarda (`dietConstants.guard.test.ts`), só ampliada:**
- `DIET_PATH` e `DIET_SYMBOLS` cobrem os arquivos novos (`dietMeal`, `dietMark`, `dietDay` e quem importa os símbolos novos).
- `N33_MOBILE_LAYOUT_PATHS`: `RegisterMenu.tsx`, `RegisterSheet.tsx`, `RegisterProvider.tsx` e `DiaryMealsSection.tsx` seguem as regras de layout da dieta.
- Regra nova: `delayLongPress` com número.

**Números antigos que ficam fora (lista da auditoria), para o CP de limpeza:**

| Arquivo | Números |
|---|---|
| `screens/HomeScreen.tsx` | 400, 24, 80, 18 |
| `screens/DiaryScreen.tsx` | 52, 1 |
| `components/queue/PendingQueueNotice.tsx` | 200, 44, 48, 70%, 2 |
| `components/diary/DiaryDayView.tsx` | 44, 14 |
| `TOMBSTONE_TTL_MS` | valor solto da fila |
| `config/cache.config.ts` | TTLs no padrão do `CACHE_CONFIG` (já registrado no N3.2) |

Nenhum desses é número novo deste CP.

## 11. Análise de problemas relacionados

O Gabriel pediu essa análise além do escopo. Foram feitas:
- **2 análises de risco antes do código:** servidor (S2–S17) e app (M1–M16). Elas viraram regras da especificação (substituição com `markRequestIds`, catch de E11000 pelo índice, versão do dia, fila sem lápide, cache do dia etc.).
- **3 revisões de correção:** API; núcleo do app; "+" e contratos.
- **1 auditoria:** guarda, i18n, acessibilidade, privacidade e escopo.

Nenhum achado alto ou médio ficou aberto.

### Corrigido neste CP

| Revisão | Achado | Correção |
|---|---|---|
| API | **Médio: E11000 da cópia no Mongo real.** O `insertMany` lança `MongoBulkWriteError` sem `keyPattern`; o fake mandava `keyPattern` e escondia o bug. No Atlas, a cópia com vínculo daria 500. | Índice com nome `diet_mark_unique`; erro reconhecido pelo nome; qualquer E11000 da cópia vinculada refaz o lote sem vínculo (exceto reenvio do mesmo lote). Fake no formato do driver; o teste falha sem a correção. |
| API | Toque velho da fila levava 403 (ex-Pro) ou 404 (opção apagada) | `clientMarkedAt` velho → 200 `unchanged` antes de versão, opção e Pro |
| API | `clientMarkedAt` sem regra clara | Opcional e documentado; o app sempre manda |
| API | `mealSlot` de refeição sem horário | Hora local do toque no fuso da conta; substituição mantém; cópia mantém o do original; `fallbackHour` fora de 0–23 → `other` |
| API | Busca por `dietMealId` pegava valor não string | `$type: 'string'` junto da igualdade |
| Núcleo (1) | Tela do desvio reiniciava os itens a cada render | Estado inicial uma vez só |
| Núcleo (2) | Marcação que chegava depois da lápide ficava gravada | `deleteLateDietMarkIfCurrent` com as 3 condições (seção 8) |
| Núcleo (3) | "Agora não" não reaparecia ao abrir Minha dieta | `useTodayInviteDismissed` com `useSyncExternalStore` |
| Núcleo (4) | Desfazer depois de timeout | Lápide + consulta ao servidor; apaga só o que é nosso ou reenvia a anterior |
| Núcleo (5) | Deslizar marcação pendente no Diário | Desmarca pelo marcador |
| Núcleo (6) | Sair do desvio deixava a pessoa na aba errada | Volta à Home em qualquer saída quando veio do card |
| Núcleo (7) | Desvio sem dieta do dia mostrava formulário vazio | Estados "refeição saiu" e "precisa de internet" |
| Núcleo (8) | Pendente da mesma refeição + valores sem conta ficava preso | `canQueue` false → envio direto |
| Núcleo (9) | Card piscava ao reservar altura dispensado e sem dieta | Não reserva; âncoras remedidas no `onLayout` |
| Núcleo (10) | Linha do servidor e pendente pareciam duas marcações | Linha substituída esmaecida com selo próprio |
| Núcleo (11) | Pendente de outra conta no aparelho aparecia | `isPendingLogOfCurrentAccount` |
| Núcleo (12) | Folha de marcação órfã oferecia porção e opção | Só "Desmarcar" |
| Núcleo (13) | Toque duplo no Salvar do desvio | Trava `savedRef` |
| Núcleo (14) | Leitor de tela repetia a opção trancada | Lida uma vez, com o aviso Pro |
| "+" (M-1) | Voltar durante o envio soltava a trava → registro duplicado | Trava por sessão; Voltar, voltar do Android e "Escolher outro" desabilitados no envio |
| "+" (M-2) | Sucesso atrasado fechava uma folha nova | Resposta atrasada nunca fecha folha nova; toast na fila até a folha fechar |
| "+" (B-1) | Subtítulo sem limite de linhas | `numberOfLines={textLines.single}` + reticências em títulos e subtítulos |
| Auditoria | `DiaryMealsSection` fora da guarda | Em `N33_MOBILE_LAYOUT_PATHS` |
| Auditoria | `MEAL_TIME_PATTERN` duplicada; `toPrecision(12)` solto | Reuso de `DIET_MEAL_TIME_PATTERN`; `stripFloatNoise` em `schemas/nutrition.ts` |
| Auditoria | Ações a11y do card duplicadas, sem `accessibilityState` | `activate`/`more`/`unmark` sem repetição; `busy`/`checked` |
| Auditoria | Linha marcada do Diário sem ações | "Mais opções" e "Desmarcar"; `extraActions` e `deleteLabel` no `SwipeToDeleteRow` |
| Auditoria | Leitor de tela lia o "·" | `diet.a11y.listSeparator` |
| Auditoria | "Planejado" sem papel | Botão |
| Auditoria | `meal_marked` sumia sem letra de opção | Sai com `option: 'other'` |
| Auditoria | Avisos de `act()` nos testes | Eliminados |
| Auditoria | Mudanças de contrato não documentadas | Seção "Intentional behavior changes (CP-N3.3)" em `endpoints.md` |

## 12. Riscos e pendências

### Fica registrado para depois

| Ponto | Situação |
|---|---|
| Desmarcar offline | Marcação já no servidor exige internet (não há fila de DELETE). Pendente desmarca offline normalmente. |
| DELETE + reenvio antigo | Se um id antigo for reenviado depois de um DELETE, recria a marcação. O app tira da fila os pendentes da refeição antes de desmarcar, o que cobre o caso normal. Antes de dar XP ou missão por aderência, colocar uma **lápide no servidor**. |
| Desfazer de "Comi diferente" anterior com timeout | Se o POST estourou o tempo e a anterior era um `deviated` sem itens no aparelho, não dá para refazer a anterior. |
| Busca no "+" sem `FlatList` | A lista fica dentro do `ScrollView`, paginada por "Mostrar mais". Ok para dezenas; revisar com centenas. |
| "Refeição da dieta" no 1º toque sem cache | Pode não aparecer no primeiro "+" logo após instalar, até o dia carregar. |
| Dia preso na abertura da folha | Dia e refeição sugerida são calculados ao abrir a folha (mesmo padrão do N2.2, fuso do aparelho). Folha aberta na virada da meia-noite registra no dia anterior. |
| Avisos ao apagar tipo de dia | "Apagar as refeições" ao remover um tipo de dia não avisa sobre refeições marcadas hoje (o aviso cobre refeição e opção no editor). |
| Teto diário macio | `foodLog/daily-limit` só conta na 1ª marcação do dia; substituições não contam. |
| 404 `foodLog/not-found` na corrida | Vira erro de servidor genérico no app. Aceitável. |
| PUT silencioso do D11 | Pressupõe que "sem dieta ativa" = nada a perder no servidor. |

### Riscos futuros concretos (N3.4 e blocos 5/6)

| # | Risco | Para quem |
|---|---|---|
| 1 | Cópia vinculada grava versão/revision do **destino** com os valores da **origem**. A aderência deve usar `status`/`dietOptionId` ou recalcular, não comparar valores. | N3.4 |
| 2 | Cópia vinculada não tem `clientMarkedAt`. Usar `createdAt` quando precisar do instante. | N3.4 |
| 3 | "Pulei" é 1 item zerado com o nome da refeição. Ranking, IA e exportação precisam filtrar `status: 'skipped'`. Criar um helper único no shared. | Blocos 5/6 |
| 4 | `deviated` copiado sem vínculo vira `copy` + `deviated`. A aderência deve exigir `source: 'diet_plan'` + `dietMealId`. | N3.4 |
| 5 | Teto de 20 ids em `markRequestIds` + DELETE + reenvio recria. Lápide no servidor antes de XP/missão por aderência. | Bloco 6 |
| 6 | `CACHE_SCHEMA_VERSION` 7 com o `day` validado: campo novo no schema do dia deve ser `.optional()` ou subir a versão. | Qualquer CP que mexa no `/day` |
| 7 | `on_time` = true para refeição sem horário infla a pontualidade. | N3.4 / bloco 6 |

## 13. Testes novos

| Arquivo | Testes | O que cobre |
|---|---|---|
| `packages/shared/src/diet/dietMarking.cpN33.test.ts` | 22 | Constantes fixadas, G2, opção do toque, snapshot (porções, só total, pulei, sem conta), G3, horário e `on_time`, `clientMarkedAt`, ordem do card, schemas, leitores de erro |
| `packages/shared/src/diet/dietConstants.guard.test.ts` | (ampliado) | `DIET_PATH`, `DIET_SYMBOLS`, `N33_MOBILE_LAYOUT_PATHS`, `delayLongPress` |
| `apps/api/src/controllers/dietMealLog.cpN33.test.ts` | 37 | Comi/pulei/comi diferente (G4), versão do dia, 404s, janela, substituição, idempotência, `markRequestIds`, `clientMarkedAt`, toque velho, corrida, grátis × Pro, ex-Pro, porções, item sem conta, slot sem horário, XP sem dobro, `GET /day`, log |
| `apps/api/src/controllers/foodLogDiet.cpN33.test.ts` | 22 | Cópia G1 (todos os casos), E11000 no formato do driver, POST manual descarta ids, `userFoodId`, `/saved-meals/:id/log`, DELETE/PATCH, log |
| `apps/api/src/controllers/dietApiAdjustments.cpN33.test.ts` | 8 | `servingLabel`, `data.revision` no 404, `reason`, unarchive |
| `apps/mobile/src/utils/pendingLogs.cpN33.test.ts` | 10 | Fila antiga lida, substituição do `diet_meal`, outra conta, envio por tipo, recusas definitivas, M15 |
| `apps/mobile/src/utils/lateDietMark.cpN33.test.ts` | 4 | Marcação que chega depois da lápide |
| `apps/mobile/src/features/diary/diaryDiet.cpN33.test.ts` | 9 | Linhas da dieta no Diário, cache do dia, desvio (G4, escala linear) |
| `apps/mobile/src/components/diary/diaryDietActions.cpN33.test.tsx` | 2 | Linha marcada no Diário: ações do servidor e da fila |
| `apps/mobile/src/features/diet/today/TodayCard.cpN33.test.tsx` | 11 | 3 estados, limite e ordem, toque/segurar, a11y, "Agora não", altura reservada |
| `apps/mobile/src/features/diet/marking/dietMarking.cpN33.test.ts` | 28 | Dia no aparelho, `markDietMealOrQueue`, slot, desmarcar, Desfazer (G3), trava, eventos, timeout, chegada tardia |
| `apps/mobile/src/features/diet/marking/DietMarkSheet.cpN33.test.tsx` | 6 | Porções, cadeado no grátis, trocar no Pro, pulei, comi diferente |
| `apps/mobile/src/features/diet/marking/markReview.cpN33.test.tsx` | 5 | Opção trancada no a11y, folha órfã, linha do Diário, deslizar |
| `apps/mobile/src/features/diet/screens/DietDeviation.cpN33.test.tsx` | 6 | Total ao vivo, item único, G4, total sem nome, toque duplo, refeição sumida |
| `apps/mobile/src/features/diet/screens/deviationReview.cpN33.test.tsx` | 5 | Itens da revisão do núcleo (1, 6, 7) |
| `apps/mobile/src/features/diet/screens/DietMealEditorMarks.cpN33.test.tsx` | 8 | Aviso ao apagar refeição/opção marcada hoje, `reason` no item |
| `apps/mobile/src/features/diet/register/registerDiet.cpN33.test.tsx` | 23 | 6 opções, sem dieta, Meus alimentos e refeição salva (online, fila, erros, cota, ¼/½, só total), M-1, M-2, B-1 |
| `apps/mobile/src/features/diet/components/DietItemsEditor.cpN33.test.tsx` | 8 | `servingLabel`, "Restaurar" |
| `apps/mobile/src/features/diet/hooks/useTodayDietMarks.cpN33.test.ts` | 8 | Marcações de hoje, `getDietDay` |
| `apps/mobile/src/features/diet/hooks/dietTask0Hooks.cpN33.test.tsx` | 7 | D11 com revision do 404, `useRestoreArchivedFood` |
| `apps/mobile/src/features/diet/model/dietTask0.cpN33.test.ts` | 16 | `servingLabel` nos mapeadores, D11, `reason` |

Contagem pelos `it(...)` de cada arquivo. Também foram ajustados: `events.test.ts`, `dietHelpers.cpN32.test.ts`, `nutrition.test.ts`, `dietPlan.cpN31.test.ts`, `savedMeal.cpN31.test.ts`, `logSafety.utils.test.ts`, `cacheSchemaVersion.test.ts`, `diaryFixes.cpN23a.test.tsx`, `register.cpN22.test.tsx`, `BlendScreen.cpN22a.test.tsx`, `DiaryScreen.segment.cpN23a.test.tsx`, `DiaryScreen.test.tsx`, `HomeScreen.cpN22.test.tsx` e `dietPlanScreens.cpN32.test.tsx`.

## 14. Verificação

Rodado pelo orquestrador depois da última rodada de correções.

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, api, mobile) | ok |
| `pnpm lint` | ok, sem avisos |
| shared | 413 / 413 (83 suítes) |
| api | 2243 / 2243 (377 suítes) |
| mobile | 2009 / 2009 (155 suítes) |

`eas.json`, `package.json` e lockfile sem mudança.

## 15. Roteiro de teste no aparelho

Use a API local + Atlas `test`. Tenha uma conta **grátis** e uma **Pro**, as duas com a dieta do N3.2:
- **Café da manhã** 07:00, Opção A só total (450 kcal / 25 / 50 / 15);
- **Almoço** 12:30, Opção A Arroz 1 xícara + Ovo 2 unidades; Opção B Leite 200 ml + Pão ½ unidade; estrela (referência) na B.

**A. Preparação**
1. Abra Minha dieta nas duas contas. **Esperado:** nenhum item com motivo. Se você fez os passos 18–19 do N3.2, o Arroz aparece "Alimento arquivado — troque quando puder" com o botão **Restaurar**. Toque nele. **Esperado:** toast; o aviso some; o Arroz volta a Meus alimentos. Corrija a porção do Pão e a densidade do Leite se tiverem sido tiradas e salve.
2. Grátis com 50 alimentos ativos: arquive um, deixe o prazo do Desfazer passar, crie outro até 50 e toque **Restaurar** no arquivado. **Esperado:** paywall `quota_exhausted`.

**B. Card "Hoje" e toque (conta Pro)**
3. Abra a Home. **Esperado:** card "Hoje" logo abaixo dos anéis; Café (07:00, selo A, 450 kcal) e Almoço (12:30, selo **B**, que é a referência). Pendentes primeiro por horário. O tutorial continua alinhado.
4. Toque no Café. **Esperado:** ✓ na linha, toast "Registrado · Desfazer", anéis sobem 450 kcal.
5. Toque **Desfazer**. **Esperado:** ✓ some e os anéis voltam.
6. Toque de novo duas vezes bem rápido. **Esperado:** uma marcação só (confira no Diário).
7. Segure o Almoço → **¼**. **Esperado:** marca a B com ¼ dos valores; no Diário, "Opção B · ¼".

**C. Trocar opção**
8. Pro: toque no Almoço marcado → **Trocar opção** → A. **Esperado:** a mesma linha passa a "Opção A · Inteira"; não surge um segundo registro.
9. Amanhã (ou em outro dia da janela pelo Diário), toque no Almoço. **Esperado:** marca a **A** (última comida), não a referência.
10. Grátis: abra a Home. **Esperado:** Almoço com selo **A** (a B é referência, mas o grátis marca a menor opção). Segure → Trocar opção. **Esperado:** B com cadeado; tocar abre o paywall `pro_feature`. Toque no Almoço. **Esperado:** marca A.

**D. Comi diferente, pulei, desmarcar, Desfazer de substituição**
11. Pro: segure o Almoço → **Comi algo diferente**. **Esperado:** tela com os itens da opção. Mude o Arroz para 100 g, tire o Ovo, toque **Adicionar total** "Salada" 50 kcal / 2 / 8 / 1. **Esperado:** total ao vivo soma alimento + total. Salvar. **Esperado:** volta à Home; Diário mostra "Comi diferente".
12. Na tela do desvio, tente salvar sem itens. **Esperado:** "Adicione pelo menos um item."
13. Segure o Café → **Pulei**. **Esperado:** "Marcado como pulado"; anéis não somam o Café; o streak conta.
14. Toque no Café pulado → **Desmarcar**. **Esperado:** toast "Marcação desfeita"; volta a pendente.
15. Marque o Almoço inteiro (A). Segure → **½**. No toast, toque **Desfazer**. **Esperado:** volta para "Opção A · Inteira" (o estado anterior), não para "não marcado".

**E. Offline**
16. Modo avião. Toque no Café. **Esperado:** ✓ com "Aguardando envio"; os anéis **não** sobem; o aviso da fila aparece.
17. Segure o Café pendente → **¾**. **Esperado:** continua uma linha só, ainda pendente, com os valores de ¾.
18. Toque no Café pendente → **Desmarcar**. **Esperado:** sai da fila e volta a pendente, sem pedir internet.
19. Marque o Café de novo. Tente desmarcar o Almoço (já no servidor). **Esperado:** "Precisa de internet para isso."
20. Volte a rede. **Esperado:** o Café é enviado, o selo some, os anéis sobem uma vez.

**F. Diário**
21. Diário → hoje. **Esperado:** refeições não marcadas aparecem dentro da refeição certa com "Planejado" e botão **Marcar**; não entram no resumo nem nos anéis. Tocar em Marcar faz o mesmo que o card.
22. Diário → ontem. **Esperado:** Planejado com a dieta de ontem; marcar funciona. Se você mudou o nome de uma refeição hoje, ontem mostra o nome antigo (versão do dia).
23. Na linha marcada, deslize. **Esperado:** "Desmarcar". Tocar abre a folha, não a edição manual.

**G. "+"**
24. Toque no "+". **Esperado:** 6 opções do mesmo tamanho: Refeição da dieta, Registro rápido, Meus alimentos, Refeições salvas, Água, Blend. Subtítulos em uma linha.
25. **Refeição da dieta.** **Esperado:** a folha fecha e marca a próxima pendente de hoje.
26. **Meus alimentos** → Pão → porção "1 unidade" → quantidade 2. **Esperado:** total ao vivo; refeição sugerida pela hora. Toque Registrar e logo em seguida Voltar. **Esperado:** Voltar desabilitado enquanto envia; folha fecha; toast "Registrado"; um registro só.
27. **Refeições salvas** → escolha uma → **¼** → Registrar. **Esperado:** registro com ¼ dos valores. Refeição salva com um único total aparece com o nome da refeição salva.
28. Grátis acima da cota (50 alimentos ou 5 refeições salvas, ou ex-Pro acima): registre pelo "+". **Esperado:** registra, sem paywall.
29. Em modo avião, registre um alimento. **Esperado:** "Salvo — será enviado quando houver internet"; "Aguardando envio" no Diário.

**H. Aviso, cópia e card**
30. Com o Almoço marcado hoje, abra Minha dieta → Almoço → apagar a refeição. **Esperado:** "Você já marcou esta refeição hoje; a marcação continua no seu diário…". Apagar a Opção A (marcada): aviso; apagar a B: confirmação normal. Descarte sem salvar.
31. Com o Almoço marcado ontem e nada hoje: Diário de hoje → **Igual a ontem?** → Copiar o dia. **Esperado:** o Almoço aparece como **marcado** hoje (não como Planejado + registro solto). Com o Almoço já marcado hoje, a cópia entra como registro comum.
32. Conta sem dieta: Home. **Esperado:** convite "Cadastre sua dieta…" com "Cadastrar dieta" e "Agora não". Toque "Agora não". **Esperado:** some e continua sumido ao reabrir o app. Abra Minha dieta e volte. **Esperado:** o convite volta.
33. Conta com dieta "Só metas". **Esperado:** "Faltam X kcal hoje", P/C/G e "Registrar refeição" (abre o registro rápido). Sem "Refeição da dieta" no "+".

**I. Idioma, tema e acessibilidade**
34. VoiceOver/TalkBack no card. **Esperado:** a linha lê hora, nome, opção, kcal e estado, sem "ponto"; ações "Marcar" e "Mais opções" (não marcada) ou "Mais opções" e "Desmarcar" (marcada); "ocupado" enquanto envia. Na folha: "Um quarto", "Metade"…; opção trancada lida uma vez com o aviso Pro. No Diário, "Planejado" é botão.
35. Tema escuro. **Esperado:** card, folha, desvio, Diário e "+" legíveis, sem cor fixa.
36. Inglês. **Esperado:** "Today", "Planned", "Undo", "Skipped"; horário no formato do idioma.
