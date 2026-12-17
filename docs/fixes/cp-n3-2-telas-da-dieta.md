# CP-N3.2 — Telas da dieta: Minha dieta (3 formatos, opções A/B/C, tipos de dia), Meus alimentos e refeições salvas, no segmento Listas do Diário (sem nada hardcoded)

Data: 16/12/2026 · Base: `295ccc3` (CP-N3.1) · Status: implementado, não commitado.
App (telas novas em `apps/mobile/src/features/diet/`) + shared (helpers, códigos de erro, tokens). API sem mudança de comportamento, exceto a D9 (aprovada) e os códigos de erro movidos para o shared (mesmos valores). Nenhuma biblioteca nova. Nenhum dado de dieta ou alimento em log, Sentry ou PostHog. `package.json`, lockfile e `eas.json` sem mudança.

---

## 0. Decisões tomadas durante o CP

### Decisões do Gabriel (16/12), além das 8 do prompt

| # | Ponto | Decisão |
|---|---|---|
| D9 | Nome não latino (risco e). A análise achou um **bug real do N3.1**: "一杯", "😀" ou "½" passavam no schema, mas o `normalizedName` saía vazio e o `required` do Mongoose recusava. Resultado: 400 genérico `validation/invalid-input`, sem campo, e o alimento não era criado. Não era só a busca. | **Normalização Unicode** em `normalizeFoodName` (shared): NFKD, tira as marcas, minúsculas, mantém `\p{L}\p{N}`, o resto vira espaço. Vale para o `normalizedName`, o termo de busca de `/user-foods`, a unicidade de rótulo de porção e de nome de tipo de dia (`dietTextUniquenessKey`). `normalizeMatchText` (receitas e alergias) não mudou. Nome que ainda assim normaliza vazio (só emoji) → 400 no campo `name` com `errors.validation.name_not_searchable`. Sem migração (nada em produção). |
| D10 | O item da dieta não traz o rótulo da porção (só `servingId`). | **O app busca o alimento** (`GET /user-foods/:id`, cache persistido e validado) e mostra o rótulo. Offline e sem cache → texto genérico "porção" (`diet.common.servingGeneric`). Sem mudança de API. |
| D11 | Risco b dizia "depois do próprio DELETE, PUT sem `baseRevision`". Isso deixa um segundo aparelho regravar calado a dieta criada pelo primeiro. | **`baseRevision = R+1`** depois do próprio DELETE (o DELETE soma 1 à revision). Primeira dieta: `baseRevision 0`. Se vier 409 e o GET der 404: "Sua dieta mudou em outro aparelho. Salvar a sua por cima?"; confirmando, PUT sem `baseRevision`. GET 200 → conflito normal. |
| D12 | `dietDeclaredTargetsSchema` exige kcal, P, C e G. | **Os 4 ou nenhum**, com explicação na tela. Aviso (não bloqueia) quando kcal e macros não batem. Metas parciais ficam para o N3.4. |

### Decisões técnicas dos agentes (mudam comportamento ou interpretam o prompt)

| Ponto | Decisão |
|---|---|
| Desfazer ao arquivar alimento ou apagar refeição salva | Não existe rota de desarquivar (PATCH strict) e o DELETE de refeição salva é definitivo. O Desfazer **adia o DELETE** (padrão do `diaryUndo`): o item some da lista durante a janela e o DELETE sai ao fim dela, ao ir para o segundo plano ou ao sair da tela. |
| 409 da dieta | Todo 409 `dietPlan/revision-conflict` faz um GET e **compara o conteúdo**, não só depois de falha de rede. Igual → sucesso sem tela (C1). |
| B5 "Mover para Todos os dias" | Grava `dayTypeIds: ['all_days']`, que não é o mesmo que `[]` ("todos os tipos"). |
| Tipo de dia ou porção só com emoji | São aceitos. Só o **nome do alimento** é recusado quando normaliza vazio. A unicidade compara o texto saneado quando a normalização dá vazio ("🏋️" ≠ "😴"). |
| `defaultUnitFor` | Ordem: g/oz da conta → **ml/fl oz da conta** → primeira que resolve → primeira porção → nada. Sem o passo do volume, um alimento por 100 ml numa conta imperial cairia em ml. |
| Item sem conta na refeição salva | Bloqueia salvar, como na dieta. O servidor aceitaria. |
| Formulário de alimento | Sempre em g/ml, também no imperial: a base é por 100 g, 100 ml ou unidade. Só a unidade padrão ao adicionar segue a conta (oz/fl oz). Registrado no cabeçalho de `UserFoodFormScreen.tsx`. |
| Horário da refeição | Rodas 24 h (reuso do `DailyPulseTimeSheet`), também em en. A exibição segue o idioma. |
| Tokens novos | `sizes`, `opacities`, `layoutFractions` (`sheetMaxHeight` 90%, `halfColumn` 45%) e `textLines` em `packages/shared/src/tokens.ts`, para não ter número de layout solto. |
| "Todos os dias" em en | Fica "Every day" (texto que já existia). Troca de uma linha no `en.json` se preferir "All days". O nome gravado do `all_days` é ignorado na tela: sempre `t('diet.dayTypes.allDays')`. |
| Voltar do "Criar novo alimento" | `StackActions.popTo('FoodPicker', { createdUserFoodId }, { merge: true })`. No React Navigation 7, `navigate` empilharia outro FoodPicker. |
| Rascunho da dieta | Só em memória, enquanto a tela Minha dieta está aberta. Não vai para o disco. |

## 1. Telas e rotas

O segmento Listas do Diário renderiza `ListsIndex` (`features/diet/components/ListsIndex.tsx`). Todas as rotas novas estão no `TrackStack` (`navigation/types.ts`, `TrackNavigator.tsx`). Voltar de qualquer uma mantém o segmento Listas. Telas em `apps/mobile/src/features/diet/screens/`.

| Rota | Arquivo | O que faz |
|---|---|---|
| (segmento Listas) | `components/ListsIndex.tsx` | 4 entradas: Minha dieta ("Cadastre sua dieta" ou "Ativa desde dd/mm"), Meus alimentos ("N de 50" no grátis, "N" no Pro), Refeições salvas ("N de 5" / "N") e Listas de compras (a de hoje, embutida). Comentário: "Pesos das medidas" entra no bloco 5. |
| `DietPlan` | `DietPlanScreen.tsx` | Sem dieta: "Só metas diárias" ou "Montar refeições". Com dieta: autor, "desde dd/mm", chips de tipo de dia (cadeado no grátis), total do dia, metas ao lado com diferença em %, refeições por horário com selos A/B/C, "+ Adicionar refeição", Salvar fixo, menu ⋯ (Metas declaradas, Tipos de dia, Desativar dieta). |
| `DietMealEditor` `{mealId?, showErrors?}` | `DietMealEditorScreen.tsx` | Nome, horário, tipos de dia, abas Opção A/B/C, estrela "Usar na meta", modo Total ou Alimentos. "Pronto" não sai com erro; a seta volta mantendo o que foi feito. Refeição nova largada em branco é removida. |
| `DietTargets` | `DietTargetsScreen.tsx` | Metas declaradas (D12) e o texto "a escolha de qual meta vale fica em Metas". |
| `DietDayTypes` | `DietDayTypesScreen.tsx` | Tipos de dia (Pro): nome + dias seg–dom, "Todos os dias" fixo, dia já usado fica desabilitado. Apagar tipo com refeições só dele pergunta: apagar as refeições ou mover. |
| `UserFoods` | `UserFoodsScreen.tsx` | Lista com busca e rolagem infinita, cota, criar atrás do gate, arquivar com Desfazer (pergunta antes se o alimento está na dieta ativa). |
| `UserFoodForm` `{userFoodId?, returnTo?}` | `UserFoodFormScreen.tsx` | Nome, marca, base (travada na edição), kcal/P/C/G, peso da unidade, porções, "Avançado" recolhido (densidade e estado). |
| `SavedMeals` | `SavedMealsScreen.tsx` | Lista, cota, criar atrás do gate, apagar com Desfazer, aviso de item sem conta ou alimento arquivado. |
| `SavedMealEditor` `{savedMealId?}` | `SavedMealEditorScreen.tsx` | Nome, refeição sugerida, itens pelo mesmo `DietItemsEditor` da dieta (Alimentos ou Total). |
| `FoodPicker` `{target, createdUserFoodId?}` | `FoodPickerScreen.tsx` | Dois passos na mesma tela: busca (debounce, "Criar novo alimento") e quantidade + unidade (total ao vivo, motivo quando não dá conta). Entrega pelo canal `requestId` (`model/foodPickerResult.ts`), uma vez por abertura. |

Grátis: B/C podem ser cadastradas; o selo diz "Marcar a opção B é Pro" (só informativo; o bloqueio de marcar é do N3.3). Tipos de dia abrem o paywall `pro_feature`. Criar alimento ou refeição salva no limite abre `quota_exhausted`. Ex-Pro acima da cota lista, edita e arquiva normalmente; só "criar" abre o paywall.

## 2. Como funciona o rascunho e o salvar

**Store:** `model/dietDraftStore.ts` (zustand) sobre o reducer puro `model/dietDraft.ts`. A tela `DietPlan` abre o rascunho com `useDietDraftSession` e o descarta ao desmontar. Editor, Metas e Tipos de dia só mexem no rascunho; quem grava é o Salvar da Minha dieta.

**Guarda a dieta inteira:** o rascunho tem sempre B/C e os tipos de dia, também no grátis. O cadeado é só interação. Teste: grátis renomeia uma refeição e o PUT mantém B/C e `dayTypes`.

**Ids:** refeição, opção, item e tipo de dia ganham UUID no app (`freshDietId`, com o conjunto `usedIds`). Nunca são reaproveitados, nem depois de apagar e recriar opção, mover tipo ou carregar a versão nova. Testado.

**Mapeadores (shared, `diet/dietMappers.ts`):** resposta → rascunho → `PutDietPlanInput`. Preservam `author`, `source`, `mealSlot`, `time`, `dayTypeIds` e todos os ids. `null` vira ausente, opção vazia sai sem `items`/`totals`, totais calculados nunca voltam.

**Totais ao vivo (híbrido):** `buildHybridDietTotalsInput` + a mesma `computeDietPlanTotals` da API.
- Item que veio do servidor e não foi mexido → alimento sintético com os `nutrients` do servidor (1 unidade). Reproduz o número do servidor.
- Item novo ou mexido → alimento carregado (`useUserFoodsByIds` ou o do FoodPicker). Sem o alimento ainda: `food_missing`.
- Item que o servidor marcou `unresolved` → mostra o motivo do servidor.

**Validação antes do PUT:** `validateDietDraft` roda `putDietPlanSchema.safeParse` no rascunho e soma os itens sem conta. O caminho do erro vira a chave do campo (`meal:<id>/option:<id>/item:<id>#campo`). Falhou → card com a primeira mensagem + "Revisar" (abre a refeição com os erros, os tipos, as metas ou o autor). O 400 da API com `errors[]` passa pelo mesmo mapeamento. Autor nulo no primeiro salvamento → Alert com "Da nutricionista" / "Minha".

**`baseRevision` em cada caso:**

| Caso | `baseRevision` |
|---|---|
| Dieta existente | `revision` do servidor (da resposta do último PUT, nunca de um refetch) |
| Primeira dieta (GET 404, nada conhecido) | 0 |
| Depois do próprio DELETE (D11) | R+1, gravado no MMKV por `userId` (`model/dietRevision.ts`, chave `diet_known_revision_after_delete`). Sobrevive ao reinício. Gravado também quando o DELETE fica sem resposta (pode ter chegado). Limpo no PUT de sucesso e na troca de conta. |
| "Carregar a versão nova" | `revision` da versão carregada |
| "Salvar a sua por cima?" confirmado | sem `baseRevision` |

**Resultados do salvar (`model/dietSaveFlow.ts`):**

| Status | Quando | Tela |
|---|---|---|
| `saved` | 200, ou 409 com o servidor já tendo este mesmo conteúdo (C1) | toast; cache e rascunho vêm da resposta |
| `conflict` | 409 e o GET traz outra dieta | "Sua dieta foi alterada em outro aparelho" → "Carregar a versão nova" → confirmação → descarta o rascunho |
| `conflictWithoutServerPlan` | 409 e o GET dá 404 (D11) | "Salvar a sua por cima?" → PUT sem `baseRevision` |
| `offline` | sem rede antes ou sem resposta por falta de rede | toast "Precisa de internet", rascunho fica |
| `timedOut` | há rede, mas o PUT passou de `DIET_PLAN_SAVE_TIMEOUT_MS` (30 s) | "Não deu para confirmar o salvamento. Tente de novo." |
| `validationError` | validação local ou 400 da API | card + "Revisar" |
| `error` | outro erro | 403 → paywall; resto → `t(error.translationKey)` |
| `busy` | toque duplo no Salvar | ignorado |

- **C1 / M5:** o corpo do último PUT sem resposta fica em `lastNetworkFailedBody`. No 409, se o servidor tem exatamente esse corpo, o rascunho atual é rebaseado na revision do servidor e o PUT vai de novo, **uma vez**. Um segundo 409 vira conflito normal.
- **M1 (edição durante o salvar):** o hook guarda o `plan` enviado. Se o rascunho mudou enquanto o PUT estava no ar, o 200 só troca `serverPlan`, `baseRevision` e `initial` (`rebaseDietDraft`). Nada do que a pessoa fez some.
- **Depois do PUT:** `setQueryData(['dietPlan','active'], resposta)` e invalida as chaves por data.
- **Desativar:** menu ⋯ → confirmação → precisa de internet → DELETE → rascunho vazio com o R+1.

**Cache persistido (`CACHE_SCHEMA_VERSION` 5 → 6):** só `['dietPlan','active']`, `['userFood', id]` e as contagens (`userFoods`, `savedMeals`) vão para o disco, validados pelo schema do shared, com prazo `DIET_PERSIST_MAX_AGE`. "Sem dieta" é só o 404 `dietPlan/not-found`, que vira `null` no cache (estado vazio funciona offline). Buscas, listas paginadas e `?date=` não são persistidas. **Troca de conta:** `clearAccountDeviceData` chama `clearDietDeviceData`, que limpa rascunho, R+1, canal do FoodPicker e Desfazer pendente.

## 3. Regra das unidades no seletor

`listResolvableUnits(food)` (shared, `diet/dietUnits.ts`) testa cada unidade com `resolveAmount(1, …)` e esconde só as que dão erro de conta (`DIET_UNIT_BLOCKING_ERROR_CODES`). `amount_out_of_range` depende da quantidade, então a unidade fica. Porções vêm à parte, pelo rótulo. `defaultUnitFor(sistema, food)` escolhe o padrão.

| Alimento | Unidades no seletor | Padrão métrico | Padrão imperial |
|---|---|---|---|
| por 100 g, sem densidade nem peso | g, oz | g | oz |
| por 100 g + densidade | g, oz, ml, fl oz, xícara, colher de sopa, colher de chá | g | oz |
| por 100 g + peso da unidade | g, oz, unidade, fatia | g | oz |
| por 100 ml, sem densidade | ml, fl oz, xícara, colheres | ml | fl oz |
| por 100 ml + densidade | volumes + g, oz | g | oz |
| por unidade, sem peso | unidade, fatia | unidade | unidade |
| por unidade + peso | unidade, fatia, g, oz (+ volumes se tiver densidade) | g | oz |
| com porções | as de cima + cada porção que dá conta (porção em ml num alimento por 100 g precisa de densidade) | — | — |
| só porções dão conta | só as porções | 1ª porção | 1ª porção |

Nunca 1:1 entre ml e g. Sem nada que resolva, o seletor mostra "nenhuma unidade dá conta" e o item não pode ser adicionado.

## 4. Como os riscos a–e foram tratados

| Risco (N3.1) | Tratamento |
|---|---|
| a) Nunca reaproveitar id de refeição/opção apagada | UUID gerado no app + conjunto `usedIds`. Testes cobrem apagar e recriar opção, mover tipo (B5) e "carregar nova". |
| b) PUT depois do próprio DELETE | Substituído pela D11: `baseRevision = R+1`, persistido por conta. |
| c) `FOOD_UNITS` sem tradução | `diet.units.<unidade>_one/_other` nos dois idiomas (xícara/xícaras, colher de sopa/colheres de sopa…). Teste de paridade. |
| d) Códigos de erro só na API | `packages/shared/src/diet/dietErrorCodes.ts`: `USER_FOOD_ERROR_CODES`, `SAVED_MEAL_ERROR_CODES`, `DIET_PLAN_ERROR_CODES`, `DIET_QUOTA_LIMIT_KEYS`, `readDietQuotaErrorData`. A API importa daqui (mesmos valores). Chaves i18n `errors.userfood_*`, `errors.savedmeal_*`, `errors.dietplan_*`. |
| e) Nome não latino com `normalizedName` vazio | D9. "一杯" é criado e achado por "一" ou "杯"; "😀 bolo" grava "bolo"; "😀" sozinho dá 400 no campo `name`. Termo de busca que normaliza vazio: o app não chama a API e mostra a dica. |

## 5. Análise de problemas relacionados

Gabriel pediu uma análise além dos riscos a–e. Foram feitas três passadas: análise de riscos antes do código, revisão de correção e contrato, e auditoria (guarda, i18n, acessibilidade, escopo). Nenhum achado alto ficou aberto.

### Corrigido neste CP

| Achado | Correção |
|---|---|
| A1: nome não latino dava 400 sem campo (bug do N3.1) | D9 |
| A2: "xícara" e "½ xícara" viravam rótulos repetidos | D9 (NFKD: "½" → "1 2") |
| A3: alimento editado em outro lugar trava o PUT da dieta sem dizer o motivo | A Minha dieta mostra o motivo dos itens sem conta; o salvar exige resolver; o formulário de alimento confirma antes de tirar porção usada na dieta ou em refeição salva (densidade e peso removidos não pedem confirmação) |
| B3: resposta ≠ entrada (mandar a resposta de volta dá 400) | Mapeadores puros no shared, com teste de ida e volta em 3 dietas (inclusive a maior) |
| B4: grátis apagaria B/C e tipos de dia no PUT | Rascunho guarda tudo; cadeado só na interação |
| B5: apagar tipo de dia jogava refeições para "todos os dias" | Pergunta: apagar as refeições ou mover |
| C1: PUT com timeout que chegou virava falso conflito | Timeout de 30 s no PUT + comparação de conteúdo no 409 |
| D1/D4: "sem dieta" offline e rascunho na troca de conta | 404 → `null` persistido; limpeza em `clearAccountDeviceData` |
| E1/E3: erro sem `data.limit`; reenvio devolvia o alimento antigo | `DietServiceError` com `data` e `errors[]`; `clientRequestId` estável por formulário e PATCH quando o 200 do reenvio vem diferente |
| M1: edições feitas durante o PUT sumiam | Rebase em vez de trocar o rascunho |
| M2: pergunta falsa "mudou em outro aparelho" depois de desativar e reiniciar | R+1 persistido no MMKV por `userId` |
| M3: iOS, Alert de "Desativar" podia não abrir com a folha fechando | Ação só depois que a folha fecha (`onDismiss` ou `SHEET_CLOSE_MS`, `utils/sheetTiming.ts`) |
| M4: reenvio do POST com a base trocada deixava base antiga + macros novos | Não faz PATCH; abre a edição do alimento gravado e avisa a base |
| M5: C1 incompleto (campo gravado e nunca lido) | `lastNetworkFailedBody` + rebase e PUT de novo, uma vez |
| B1: toque duplo no Salvar mostrava "erro interno" | Status `busy`, ignorado |
| B2: toque duplo no FoodPicker criava dois itens | Uma entrega por abertura; trava síncrona nos formulários |
| B3: paywall logo depois de arquivar para liberar cota | A cota desconta os DELETEs pendentes do Desfazer |
| B4: item arquivado reaparecia | Sai de todas as listas do cache antes de deixar de ser escondido |
| B5: timeout aparecia como "Precisa de internet" | Status `timedOut` com mensagem própria (PUT, DELETE e Desfazer) |
| B6: 403 sem `data.limit` abria `quota_exhausted` | Sem `data.limit` reconhecido → `pro_feature` |
| Guarda deixava passar padrões | Regras novas (veja seção 6) |
| Texto montado no código | Chaves i18n (`diet.a11y.*`, `diet.plan.diffLine`, `userFoods.rowMeta`, `diet.optionLetters.*`). O Hermes deste RN não tem `Intl.ListFormat` (conferido no binário). |
| Leitor de tela dizia "1 gramas" | Plural por nutriente |
| Menu en "Daily targets" ≠ título "Declared targets" | Alinhado em "Declared targets" |
| Código morto | `DietScreenPlaceholder.tsx` e `diet.common.comingSoon` apagados |

### Fica registrado para depois

**Levar ao Gabriel (mudanças de API):**
- `servingLabel` no item da resposta da dieta (hoje o app busca o alimento — D10).
- `data.revision` no 404 `dietPlan/not-found` (eliminaria o caso "Salvar a sua por cima?" sem histórico no aparelho).
- Metas declaradas parciais (ex.: só kcal + proteína).
- Código do motivo na `message` do 400 de item sem conta (hoje só o caminho; a pré-validação do app cobre o caso normal).
- Desarquivar alimento (hoje recriar gasta cota).
- Busca por marca, plural e ordem por uso.

**N3.3 (marcar refeição):**
- Aviso ao apagar refeição ou opção já marcada hoje (C5). Não foi feito: o N3.2 não lê o Diário.
- Referência gravada como B no grátis e tipos de dia no grátis na marcação (hoje a tela mostra como está, com cadeado).
- Marcar offline a partir da dieta persistida (a resposta já tem `nutrients` por item).
- Refeição salva com um único item "só total": ao salvar no modo Total, o nome do item vira o nome da refeição. Hoje só este editor cria esse formato. Atenção se o Diário passar a salvar refeições assim.

**N3.4 (metas):**
- Total do dia parcial: com 2 de 6 refeições preenchidas, a soma vence as metas declaradas.
- Faixas da meta derivada da dieta (12 refeições podem passar de 15.000 kcal).
- Metas por tipo de dia não têm tela (a Minha dieta já usa na diferença % se vierem do servidor).

**Infra / fora do bloco:**
- **Android:** o Hermes delega `normalize('NFKD')` ao `java.text.Normalizer`. Em caracteres muito novos a versão de Unicode pode divergir. No iOS/macOS o binário `hermes` do RN deu saída idêntica ao Node em 15 entradas. Impacto desprezível; conferir "½ xícara" no aparelho.
- **Atlas `test`:** alimentos gravados antes da D9 com nome não latino ficaram com `normalizedName` vazio ou antigo. Backfill opcional com `normalizeFoodName(name)`.
- **M3 testado só pelo caminho de tempo:** o `onDismiss` do iOS foi testado no hook, não em aparelho. Conferir "Desativar dieta" no iOS.
- **Timeout nos formulários de alimento e refeição salva:** continuam mostrando `errors.network_timeout` ("A solicitação expirou…"). Não diz "sem internet", mas não é a mensagem `saveUnconfirmed` da dieta.
- Tamanho do JSON único do cache persistido com dietas grandes (MMKV).
- Fallback sem criptografia do MMKV para dado de saúde (já existente).
- Duas xícaras no produto (240 ml × 236,6 ml), já registrado no N3.1.
- TTLs da dieta em `config/cache.config.ts` (`5 * 60 * 1000` etc.) seguem o padrão do `CACHE_CONFIG` e ficam fora da guarda (caminho não é de dieta). Aceito.

## 6. Shared, i18n e qualidade

**Shared (novos):**

| Arquivo | Conteúdo |
|---|---|
| `diet/dietErrorCodes.ts` | Códigos `userFood/*`, `savedMeal/*`, `dietPlan/*`, `DIET_QUOTA_LIMIT_KEYS`, `dietQuotaErrorDataSchema`, `readDietQuotaErrorData` |
| `diet/dietUnits.ts` | `listResolvableUnits`, `defaultUnitFor` |
| `diet/dietMappers.ts` | `dietPlanResponseToInput`, `savedMealResponseToInput`, `userFoodResponseToInput`, `buildUserFoodPatch`, `buildHybridDietTotalsInput` |
| `utils/percent.utils.ts` | `PERCENT_SCALE`, `percentDifference` |

**Shared (alterados):** `normalizeFoodName` (D9) e `dietTextUniquenessKey`; `caloriesFromMacros` (4/4/9) em `dietMath.ts`; constantes `KCAL_PER_GRAM_PROTEIN/CARBS`, `DIET_SEARCH_DEBOUNCE_MS` 300, `DIET_PLAN_SAVE_TIMEOUT_MS` 30 s, `DIET_UNIT_BLOCKING_ERROR_CODES`, `DIET_UNIT_SYSTEMS` (= `USER_UNIT_SYSTEMS` de `schemas/user.ts`, mesmo objeto), `DIET_DEFAULT_UNITS_BY_SYSTEM`, `DIET_QUANTITY_DECIMALS` 2, `DIET_MACRO_DECIMALS` 1 (mesma precisão do `roundNutrient`); tokens `sizes`, `opacities`, `layoutFractions`, `textLines`.

**API:** os três services importam os códigos do shared; saíram `USER_FOOD_FREE_LIMIT_KEY` e `SAVED_MEAL_FREE_LIMIT_KEY`. `models/UserFood.ts` só mudou no comentário. `docs/api/endpoints.md`: regra nova de `name`, `label` e `search`.

**i18n (en e pt-BR):** blocos `diet.*` (telas, unidades com plural, bases, estados, autores, origens, opções, motivos `diet.unresolved.*`, a11y), `userFoods.*`, `savedMeals.*`, `foodPicker.*`, `dietLists.*`, `errors.userfood_*`, `errors.savedmeal_*`, `errors.dietplan_*`, `errors.validation.name_not_searchable`. Dias da semana via `Intl` a partir de uma data fixa + `localDateWeekday` (ISO, nunca `getDay()`). Datas com `formatActiveFrom` (sem o desvio de UTC−3). Números pelo formatador existente.

**Acessibilidade e tema:** abas de opção `tab` + `selected`; estrela `checkbox` + `checked`; autor `radio`; cadeados com "Recurso Pro" ou "Marcar a opção B é Pro"; campos com unidade no rótulo; totais lidos com valor e plural; card da refeição lê hora, nome, totais e opções. Nenhuma cor literal em `features/diet/**`. `NumericKeyboardAccessory` e rolagem até o campo focado em metas, itens, formulário de alimento, refeição salva e FoodPicker. Toda folha nova chama `useTutorialBlockingSurface`; nunca um Modal sobre outro.

**Guarda (`dietConstants.guard.test.ts`):** nada foi enfraquecido, só acrescentado. Em `MOBILE_DIET_LAYOUT_RULES` (tudo em `features/diet/**`): medida de layout com número, `fontSize` numérico, `* 100`, `stroke*`/`shadow*`/`zIndex` com número, `flex*` diferente de 0 e 1, porcentagem em texto, `numberOfLines`, `maxLength={n}`, `hitSlop` numérico, `setTimeout`/`setInterval` com número, `duration`/`delay` com número. 18 trechos positivos e 13 negativos testam as regras. Os valores novos estão fixados e o mapa `uses` cresceu.

**Analytics e privacidade:** nenhum evento novo. Só `paywall_viewed` da tela Upgrade, com `pro_feature` (cadeados) ou `quota_exhausted` (cota). Nenhum `console`, log ou PostHog com nome ou valor da dieta. Só `safeParse`.

## 7. Testes novos

| Arquivo | Testes | O que cobre |
|---|---|---|
| `packages/shared/src/diet/dietHelpers.cpN32.test.ts` | 31 | D9, códigos, unidades, `defaultUnitFor`, mapeadores (ida e volta em 3 dietas), híbrido = totais do servidor, `percentDifference` |
| `packages/shared/src/diet/dietConstants.guard.test.ts` | (ampliado) | Regras novas, valores fixados, `uses` |
| `apps/api/src/controllers/userFood.cpN31.test.ts` | +3 | "一杯" criado e achado; "😀 bolo"; "😀" → 400 no `name` (POST e PATCH) |
| `config/dietCache.cpN32.test.ts` | 5 | Chaves persistidas, `null` e plano válidos, restauração offline, inválido sai |
| `locales/dietLocales.cpN32.test.ts` | 7 | Paridade en/pt-BR, unidades, motivos, erros, chave apagada |
| `features/diet/api/dietServices.cpN32.test.ts` | 11 | 404 → null só com `dietPlan/not-found`, timeout ≠ rede, 409, 400 com `errors[]`, 403 com `data.limit` |
| `features/diet/model/dietDraft.cpN32.test.ts` | 34 | Reducer, ids nunca reaproveitados, referência, B4, B5, totais híbridos, validação, D11, C1, M1, M5, B5, todos os resultados do salvar |
| `features/diet/model/dietRevision.cpN32.test.ts` | 5 | R+1 sobrevive ao reinício só para a mesma conta, PUT limpa, troca de conta apaga, corrompido ignorado |
| `features/diet/model/dietPlanView.cpN32.test.ts` | 11 | Ordem por horário, diferença %, cadeados, dias da semana, horário |
| `features/diet/model/dietForms.cpN32.test.ts` | 8 | Formulários de alimento e refeição salva |
| `features/diet/hooks/useSaveDietPlan.cpN32.test.tsx` | 11 | saved, D11, 409, 409 sem servidor, offline, C1, M1, M5, B1, B5 |
| `features/diet/hooks/useDietPaywall.cpN32.test.tsx` | 3 | Trigger pelo `data.limit` (B6) |
| `features/diet/components/ListsIndex.cpN32.test.tsx` | 5 | Cotas grátis/Pro, sem dado, "Ativa desde 16/12" em UTC−3, navegação |
| `features/diet/components/dietComponents.cpN32.test.tsx` | 7 | UnitPicker filtra, total ao vivo, motivo, limite, kcal calculado e divergente |
| `features/diet/components/DietSheet.cpN32.test.tsx` | 3 | Ação depois que a folha fecha (M3) |
| `features/diet/screens/dietPlanScreens.cpN32.test.tsx` | 23 | Estado vazio, editor (abas, estrela única, modos, total = `computeDietPlanTotals`), grátis, tipos de dia, metas, salvar (409, D11, offline, descartar), leitura offline, diferença %, limite de refeições, `all_days` pelo i18n |
| `features/diet/screens/FoodPickerScreen.cpN32.test.tsx` | 10 | Busca, criar novo, unidades filtradas, entrega única (B2) |
| `features/diet/screens/UserFoodFormScreen.cpN32.test.tsx` | 16 | Base, porções, Avançado, 403 → paywall, popTo, E3, M4, toque duplo |
| `features/diet/screens/UserFoodsScreen.cpN32.test.tsx` | 7 | Cota, ex-Pro, arquivar com Desfazer, B3, B4 |
| `features/diet/screens/SavedMeals.cpN32.test.tsx` | 7 | Lista, editor, 403 → paywall, item sem conta bloqueia |
| `screens/DiaryScreen.segment.cpN23a.test.tsx` | +2 | Segmento Listas mantido ao voltar e ao trocar de aba |

B3, B4 e B2 do FoodPicker foram conferidos de verdade: sem a correção, o teste falha.

## 8. Verificação

Rodado pelo orquestrador depois das correções.

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, api, mobile) | ok |
| `pnpm lint` (3 workspaces, `--max-warnings 0`) | ok |
| `pnpm --filter @blendi/shared test` | 389 / 389 |
| `pnpm --filter @blendi/api test` | 2176 / 2176 |
| `pnpm --filter @blendi/mobile test` | 1853 / 1853 (139 suítes) |

`package.json`, lockfile e `eas.json` sem mudança.

## 9. Roteiro de teste no aparelho

Use a API local + Atlas `test`. Tenha uma conta grátis e uma Pro. Antes, crie os alimentos do passo 2.

**A. Índice e alimentos**
1. Diário → Listas. **Esperado:** 4 entradas; grátis vê "0 de 50" e "0 de 5"; Pro vê só "0".
2. Meus alimentos → "+ Novo". Cadastre:
   - "Arroz cozido", por 100 g, 128 kcal / 2,5 P / 28 C / 0,2 G, porção "1 xícara" = 160 g;
   - "Ovo", por unidade, 72 kcal / 6,3 / 0,4 / 4,8, peso da unidade 50 g;
   - "Leite integral", por 100 ml, 61 / 3,2 / 4,7 / 3,3, Avançado → densidade 1,03;
   - "Pão francês", por 100 g, com porção "1 unidade" = 50 g e porção "½ unidade" = 25 g.
   **Esperado:** salva; "½ unidade" e "1 unidade" convivem; kcal vazio é calculado por 4/4/9; kcal muito diferente dos macros mostra aviso sem bloquear.
3. Crie "一杯" e "😀 bolo". Busque "杯" e "bolo". **Esperado:** os dois aparecem. Tente salvar só "😀": erro no campo nome "Use pelo menos uma letra ou número".
4. Digite só "!!!" na busca. **Esperado:** não busca; aparece a dica.

**B. Os 3 formatos da dieta**
5. Minha dieta → "Só metas diárias". Preencha só kcal e P. **Esperado:** pede os 4. Preencha 2000/150/200/67 e salve. **Esperado:** pede o autor; escolha "Da nutricionista"; toast de salvo; índice mostra "Ativa desde dd/mm" com a data de hoje.
6. "+ Adicionar refeição": "Café da manhã", 07:00, Opção A modo **Total** 450 kcal / 25 / 50 / 15. **Esperado:** total do dia passa a ser a soma das refeições, metas ao lado com diferença em %.
7. Nova refeição "Almoço", 12:30, Opção A modo **Alimentos**: Arroz 1 xícara (porção), Ovo 2 unidades. **Esperado:** o padrão ao adicionar é g; o seletor do Ovo mostra unidade, fatia, g, oz e não mostra xícara; o total do item e da opção muda ao vivo.
8. Na mesma refeição, Opção B: Leite 200 ml e Pão "½ unidade". Toque na estrela da B. **Esperado:** só uma estrela marcada; o card do Almoço usa o total da B; selos A/B aparecem.
9. Salve. Feche e reabra o app. **Esperado:** tudo volta igual, com "1 xícara" e "½ unidade" pelo rótulo.

**C. Grátis × Pro**
10. Conta grátis: chip de tipo de dia, menu → Tipos de dia, chip de tipo no editor. **Esperado:** cadeado; abre o paywall (`pro_feature`). B/C pode ser cadastrada e mostra "Marcar a opção B é Pro".
11. Grátis com 5 refeições salvas → "+ Nova". **Esperado:** paywall `quota_exhausted`. Apague uma e toque "+ Nova" logo em seguida. **Esperado:** abre o editor, sem paywall.
12. Conta Pro: crie "Treino" (seg, qua, sex) e "Descanso" (sáb, dom). **Esperado:** dia já usado fica desabilitado. Coloque "Pré-treino" só em Treino. Apague "Treino". **Esperado:** pergunta apagar a refeição ou mover para outro tipo.

**D. Offline e conflito**
13. Modo avião. Abra Minha dieta e Meus alimentos. **Esperado:** a dieta aparece (cache). Edite um nome e salve. **Esperado:** "Precisa de internet"; o rascunho continua. Arquivar alimento e salvar alimento também pedem internet.
14. Volte a rede e salve. **Esperado:** salvo.
15. Dois aparelhos na mesma conta. No A, mude o nome de uma refeição e salve. No B (dieta antiga aberta), mude outra coisa e salve. **Esperado:** "Sua dieta foi alterada em outro aparelho" → "Carregar a versão nova" → confirmação → aparece a versão do A.
16. No A, menu ⋯ → Desativar dieta. **Esperado (iOS também):** confirmação aparece; Minha dieta volta ao estado vazio. Feche o app, reabra e cadastre uma dieta nova. **Esperado:** salva direto, sem a pergunta "Salvar a sua por cima?".
17. Com uma dieta ativa nos dois, desative no A. No B, com a dieta antiga ainda aberta, edite e salve. **Esperado:** "Sua dieta mudou em outro aparelho. Salvar a sua por cima?".

**E. Itens sem conta e arquivados**
18. Edite o Pão e remova a porção "½ unidade". **Esperado:** confirmação, porque a porção está na dieta. Depois edite o Leite e tire a densidade (sem confirmação). Volte à Minha dieta. **Esperado:** os dois itens mostram o motivo; salvar a dieta pede para revisar.
19. Arquive o Arroz. **Esperado:** confirmação "continua na dieta, mas some daqui"; Desfazer funciona; depois do prazo, o item na dieta mostra "Alimento arquivado — troque quando puder".

**F. Idioma, tema e acessibilidade**
20. Troque para inglês e para imperial. **Esperado:** "Every day" no chip; ao adicionar alimento o padrão é oz (ou fl oz para o Leite); o formulário de alimento continua em g/ml; horário nas rodas em 24 h, exibido no formato do idioma.
21. Tema escuro. **Esperado:** todas as telas legíveis, sem cor fixa.
22. VoiceOver/TalkBack. **Esperado:** abas leem "Opção A, selecionada"; estrela lê marcada/desmarcada; cadeado lê "Recurso Pro"; totais leem "450 quilocalorias, 25 gramas de proteína…"; campos leem a unidade.
23. Sair com alterações em Minha dieta, editor de alimento e refeição salva. **Esperado:** "Descartar alterações?".
24. Logout com rascunho aberto e login em outra conta. **Esperado:** nada da dieta da conta anterior.
