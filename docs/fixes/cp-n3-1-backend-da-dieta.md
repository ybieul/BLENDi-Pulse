# CP-N3.1 — Backend da dieta: Meus alimentos, refeições salvas, dieta com versões e contas de unidade (sem nenhum número solto no código)

Data: 16/12/2026 · Base: `7363f3a` (CP-N2.3a) · Status: implementado, não commitado.
Shared + API (só aditivo: rotas e coleções novas). Nenhuma tela, nada no app além do que já compilava, nenhuma biblioteca nova. Nenhum dado de dieta/alimento em log ou no PostHog.

---

## 0. Decisões tomadas durante o CP (Gabriel, 16/12)

| Ponto | Contradição encontrada | Decisão |
|---|---|---|
| Opções por refeição | A decisão 7 pedia 5, mas os rótulos são só `a/b/c` (`MEAL_OPTIONS` = a, b, c, other; `other` também está no evento `meal_marked`). | **Teto 3** (`DIET_OPTIONS_PER_MEAL_MAX = 3`, rótulos em `DIET_OPTION_LABELS`). `MEAL_OPTIONS` e o evento não mudaram. Um invariante garante teto ≤ rótulos. |
| `GET /diet-plan?date=` | O prompt citava uma "janela de leitura que já existe", mas ela não existe (`GET /nutrition/day` aceita qualquer data). | **Qualquer data válida até hoje + `FUTURE_DATE_SLACK_DAYS`**, como no diário. O corte do histórico do grátis fica na interface. |
| `diet_created` | O evento estava no catálogo como evento do app (`source: 'app', planned: true`), então o servidor não podia enviar. | Passou a `source: 'server'`, sem `planned`; `events.test.ts` foi ajustado. |

## 1. Constantes e contas no shared

**Onde fica:** `packages/shared/src/diet/`. Fica perto de `calorieCounter.ts` e `planLimits.ts`, mas separado: `planLimits` é política comercial, enquanto aqui ficam regras de domínio que valem para todos os planos. Os schemas ficam em `schemas/diet.ts`, ao lado de `nutrition.ts`, de onde reaproveitam `boundedNumber`, `reservedIdSchema` e `objectIdSchema` (que agora são exportados).

### Constantes (`dietConstants.ts`; tudo junto em `DIET_LIMITS` e `DIET_UNIT_CONVERSIONS`)

| Grupo | Constantes |
|---|---|
| Conversões | `GRAMS_PER_OUNCE` 28.3495 · `ML_PER_CUP` 240 · `ML_PER_TABLESPOON` 15 · `ML_PER_TEASPOON` 5. O fl oz usa `ML_PER_US_FLUID_OUNCE` de `blenderLimits.ts`, sem cópia. |
| Decisão 7 | `DIET_MEALS_MAX` 12 · `DIET_OPTIONS_PER_MEAL_MAX` 3 · `DIET_ITEMS_PER_OPTION_MAX` 30 · `SAVED_MEAL_ITEMS_MAX` 30 · `USER_FOOD_SERVINGS_MAX` 10 · `DIET_DAY_TYPES_MAX` 4 |
| Tetos por conta (todos os planos) | `USER_FOODS_TOTAL_MAX` 2000 (conta os arquivados) · `SAVED_MEALS_TOTAL_MAX` 500 · `DIET_PLAN_BODY_MAX_BYTES` 512 KB |
| Textos | nome do alimento 80 (igual ao item do FoodLog) · marca 60 · rótulo de porção 40 · nome de refeição da dieta 40 · nome de tipo de dia 30 · nome de refeição salva 60 · termo de busca 80 |
| Macros do alimento | por 100 g: macro ≤ 100 e kcal ≤ 900, com P+C+G ≤ 100 + tolerância de 2 g · por 100 ml: os mesmos tetos × densidade máxima (300 / 2700) · por unidade: os tetos de item do `NUTRIENT_LIMITS` |
| Quantidades | peso da unidade ≤ 5000 g · porção ≤ 5000 · densidade 0,1–3 g/ml · quantidade ≤ 10000 · gramas/ml resolvidos de 0,1 a 100000 |
| Paginação | página padrão 20, máximo 50 |
| Listas fechadas | `USER_FOOD_BASES` (per_100g, per_100ml, per_unit) · `USER_FOOD_STATES` (raw, cooked, dry, ready) · `USER_FOOD_ORIGINS` (manual, label, ai, import) · `DIET_AUTHORS` (nutritionist, self) · `DIET_PLAN_STATUSES` · `DIET_ITEM_KINDS` (food, total) · `DIET_OPTION_LABELS` · `WEEKDAYS` (ISO 1 = seg … 7 = dom, diferente do `getDay()` do JS) · `DIET_DEFAULT_DAY_TYPE_ID` = `all_days` · códigos de erro de conta |

### Contas de unidade (`resolveAmount`)

| Unidade pedida \\ base | per_100g | per_100ml | per_unit |
|---|---|---|---|
| g, oz | gramas | ml = g ÷ densidade (sem densidade → `needs_density`) | unidades = g ÷ peso da unidade (sem peso → `needs_unit_weight`) |
| ml, fl_oz, cup, tbsp, tsp | g = ml × densidade (sem → `needs_density`) | ml | g = ml × densidade → unidades (precisa de densidade e peso) |
| unit, slice | g = n × peso da unidade (sem → `needs_unit_weight`) | precisa de peso e densidade | contagem direta; os gramas derivados são só informação |
| serving | porção pelo id (`grams` ou `ml`), convertida como acima; id inexistente → `serving_not_found` | idem | idem |

- **Nunca 1:1 entre ml e g.** Sem densidade dá erro, nunca chute.
- **Peso da unidade (`unitWeightGrams`):** opcional. Em per_100g/per_100ml converte unidade e fatia em gramas. Em per_unit converte g, oz e porção em unidades. Um per_unit sem peso só aceita unit/slice.
- **Entradas inválidas:** NaN, Infinity, densidade 0 ou peso 0 contam como ausentes. As funções nunca lançam.

`computeItemNutrients` aplica `roundNutrient` **por item** (igual ao snapshot do FoodLog). Os totais por opção, por refeição (pela opção de referência) e do dia por tipo de dia são `sumNutrients` dos itens já arredondados: marcar a refeição gera um FoodLog que soma exatamente o total mostrado. Um item sem conta volta com `unresolved: <código>` e fica fora da soma. Um item que passaria dos tetos do FoodLog dá `exceeds_item_limits`: é recusado na gravação, para não travar a marcação no N3.3.

**Total do dia:** se alguma refeição do tipo de dia tem conteúdo, vale a soma das refeições, e as metas declaradas vêm ao lado. Sem conteúdo, valem as metas (formato 1). Sem nenhum dos dois, `none`.

**Formato derivado (`deriveDietFormat`):** metas → `goals_only`; opção com totais → `meal_totals`; opção com itens → `foods`; dois ou mais desses → `mixed`. O formato sai do conteúdo, nunca do corpo da requisição.

**Tipos de dia:** `all_days` é obrigatório e cobre os dias da semana que sobram. Os outros tipos têm dias sem repetir e sem se sobrepor, então cada dia cai em exatamente um tipo. A refeição se prende aos dias **só** por `dayTypeIds` (vazio = todos). Funções puras: `localDateWeekday`, `resolveDayType`.

## 2. Modelos e índices (API)

| Coleção | Índices |
|---|---|
| `user_foods` (UserFood) | `{userId, archivedAt, normalizedName}` · `{userId, createdAt}` · único parcial `{userId, clientRequestId}` |
| `saved_meals` (SavedMeal) | `{userId, createdAt: -1}` · único parcial `{userId, clientRequestId}` |
| `diet_plans` (DietPlan, um documento por versão) | único parcial `{userId, status}` com `status: 'active'` (uma ativa por pessoa) · único `{userId, version}` · único `{userId, activeFrom}` (também atende o `?date=`) |

- **Item de refeição salva e de opção da dieta** (`models/dietItemSchema.ts`): `{kind:'food', userFoodId, quantity, unit, servingId?}` ou `{kind:'total', name, calories, protein, carbs, fat}`.
- **Totais:** nunca são gravados. São calculados na leitura com os alimentos atuais (decisão 3).
- **Campos reservados para o bloco 5:** `aiSuggested`, `aiModel` e `aiPromptVersion` existem no UserFood, mas não são aceitos na entrada.
- **Índices:** nenhum tem nome próprio nem TTL.

## 3. Rotas e contratos

Todas exigem autenticação. Os schemas de **entrada e resposta** estão em `packages/shared/src/schemas/diet.ts`, e os testes de contrato da API validam toda resposta de sucesso com eles. Detalhes em `docs/api/endpoints.md`, seção "My Diet (CP-N3.1)".

| Rota | Sucesso | Erros próprios |
|---|---|---|
| `POST /user-foods` | 201 · 200 no reenvio do `clientRequestId` | 403 `plan/pro-required` `data {limit:'user_foods', max:50}` · 409 `userFood/total-limit` · 409 `userFood/conflict` |
| `GET /user-foods?search=&page=&limit=` | 200: só ativos; primeiro os nomes que começam com o termo, depois os que o contêm (sem acento); ordem estável | 400 query |
| `GET / PATCH / DELETE /user-foods/:id` | 200 / 200 / 204 (o DELETE arquiva e é idempotente) | 400 `userFood/invalid-id` · 404 `userFood/not-found` (alheio ou inexistente) |
| `POST /saved-meals` | 201 · 200 no reenvio | 403 `plan/pro-required` `data {limit:'saved_meals', max:5}` · 409 `savedMeal/total-limit` · 400 com item de alimento alheio, inexistente ou sem conta |
| `GET /saved-meals`, `GET / PATCH / DELETE /saved-meals/:id` | 200 · 204 (apaga de verdade) | 400 `savedMeal/invalid-id` · 404 `savedMeal/not-found` |
| `PUT /diet-plan` | 200 (versão + totais) | 400 · 409 `dietPlan/revision-conflict` · 409 `dietPlan/conflict` · 413 |
| `GET /diet-plan[?date=]` | 200 | 400 · 400 `dietPlan/date-out-of-window` · 404 `dietPlan/not-found` |
| `DELETE /diet-plan` | 204 (idempotente) | 409 `dietPlan/conflict` (PUT concorrente) |

- **Limite do grátis:** usa o 403 `plan/pro-required` que o app já trata (paywall). O `data.limit` diz qual cota foi atingida.
- **Ex-Pro:** quem deixou de ser Pro continua listando, lendo, editando, arquivando e usando tudo. Só criar bloqueia, e só acima da cota de **ativos**.
- **Teto macio:** as cotas fazem "contar e depois inserir". Dois POSTs simultâneos podem passar 1 da cota. Isso foi aceito como no `foodLog.service`.
- **Alimento de outra pessoa (IDOR):** os alimentos são sempre carregados com `{_id: {$in}, userId}`. Um id de outra pessoa na dieta ou na refeição salva dá 400. Um GET/PATCH/DELETE de id alheio dá 404, sem revelar que o id existe.
- **Corpo do PUT:** a dieta máxima (12 × 3 × 30) passa de 50 KB, então `/diet-plan` usa um parser próprio de `DIET_PLAN_BODY_MAX_BYTES`. O seletor de parser normaliza o caminho (maiúsculas e barra final), como o roteador do Express.

## 4. Regra das versões

1. **Validação, antes de gravar:** o PUT valida o corpo, carrega os alimentos (arquivados inclusive) e roda `computeDietPlanTotals`. Qualquer item sem conta → 400, sem gravar nada.
2. **Transação (`runInTransaction`):** lê a última versão de qualquer status. Se veio `baseRevision` e ele é diferente da revision atual → 409.
3. **Mesmo dia** (`última.activeFrom >= hoje`; inclui o fuso que "voltou no tempo"): regrava essa versão. Mantém o número, fica `active` e perde o `activeTo` (reativa se estava desativada hoje).
4. **Outro dia:** a ativa vira `superseded` com `activeTo = hoje`, e nasce a versão N+1 com `activeFrom = hoje`. A ativa é fechada **antes** de inserir a nova (índice parcial único).
5. **Os intervalos `[activeFrom, activeTo)` nunca se sobrepõem nem se invertem.** `activeFrom` sempre cresce. Uma versão desativada com `activeTo` além de hoje (por causa do fuso) é trazida para hoje.
6. **`revision`** soma 1 a cada gravação da conta, **DELETE incluído**. Um aparelho com a revision antiga recebe 409 em vez de ressuscitar uma dieta apagada.
7. **E11000** → 409 `dietPlan/conflict`, sem a chave na resposta e sem 500. No Mongo real, dois PUT simultâneos quase sempre viram WriteConflict, e o `withTransaction` repete. O 409 é o caminho de defesa.
8. **`diet_created {format, source}`:** só quando a conta não tinha nenhuma versão, e depois do commit. Recriar depois de um DELETE não dispara de novo.
9. **`GET ?date=`:** devolve a versão com `activeFrom ≤ date < activeTo`. A estrutura é a da versão, mas os macros dos alimentos são os de **hoje** (decisão 3). A aderência dos dias passados (N3.4) deve usar o snapshot do FoodLog.
10. **`DELETE`:** a ativa vira `deactivated` com `activeTo = max(hoje, activeFrom)`, numa transação condicionada à revision.

Opção B/C e tipos de dia ficam guardados para todos os planos. O bloqueio do grátis vale no uso (N3.3/N3.4), e está comentado no modelo e no service.

## 5. Teste-guarda contra número solto

`packages/shared/src/diet/dietConstants.guard.test.ts` varre o código, sem comentários, de `apps/api/src`, `apps/mobile/src` e `packages/shared/src`. Ficam de fora `*.test.*`, `.d.ts` e `dist`.

- **Em qualquer arquivo:**
  - 28.3…, 29.57…, 236.…, 14.78…, 4.92… e 0.0338…;
  - contas com 240;
  - redeclaração de uma constante de conversão com número.
- **Em arquivos de dieta** (caminho com `diet/`, dietPlan, userFood, savedMeal, ou que importam símbolos da dieta):
  - `.max(`/`.min(`/`.default(` com número ≥ 2;
  - constante local MAX/MIN/LIMIT/LENGTH/SIZE com número;
  - mapa unidade → número;
  - contas com 100.
- **Exceções justificadas:**
  - `blenderLimits.ts` e `dietConstants.ts`, as fontes.
  - Fatores antigos das receitas, que não se mexe num CP aditivo: `recipeVolume.utils.ts` (tbsp 14.787, cup 236.6, oz 28.35), `recipeText.utils.ts` (`ML_PER_US_CUP` 236.6) e `notificationContent.service.ts` (0.033814).
- **O mesmo arquivo também testa:**
  - os valores fixados de `DIET_LIMITS` e das conversões;
  - os invariantes: opções ≤ rótulos; itens por opção ≤ `NUTRIENT_LIMITS.itemsPerLogMax`; o mínimo resolvido sobrevive ao arredondamento; cota do grátis ≤ teto total;
  - o mapa `uses`, que prova que a API lê as constantes da fonte única.
- **`planLimits.test.ts`:** ganhou `FREE_USER_FOODS` e `FREE_SAVED_MEALS` no `uses`.

## 6. Integração

- **Exclusão de conta:** `diet_plans`, `user_foods` e `saved_meals` são apagadas dentro da transação, e entraram na lista fixa de `user.deleteAccount.test.ts`.
- **Logs e PostHog:**
  - o código novo não faz log;
  - o PostHog só recebe `format` e `source`;
  - `logSafety.utils.test.ts` ganhou os 13 arquivos novos;
  - a regex proibida ganhou `brand|servings?|label|density|unitWeightGrams|declaredTargets|dayTypes|meals?|options?|search|normalizedName|userFood|savedMeal|dietPlan|food`;
  - o E11000 é sempre capturado antes do errorHandler, então o `keyValue` nunca vai para o log.
- **Doc:** `docs/api/endpoints.md` ganhou a seção nova e as 3 coleções na tabela de `DELETE /users/me`. Saiu a contagem "(18 collections)", que já estava errada antes deste CP.
- **Testes da API sem Mongo em memória:** `services/dietTestFakes.ts` é um fake próprio. Ele passa toda gravação pela validação real do Mongoose, aplica os índices únicos lidos do próprio schema e desfaz a transação. Não simula WriteConflict.

## 7. Revisão independente (achados corrigidos)

| Achado | Correção |
|---|---|
| Um alimento per_unit com peso minúsculo (ex.: 0,03 g por unidade de adoçante) recusava "1 unidade", porque os gramas derivados caíam abaixo do mínimo. | Na contagem por unidade, a conta usa só as unidades. Os gramas viram informação e são omitidos fora da faixa. Teste novo. |
| O DELETE fora de transação podia perder para um PUT concorrente e responder 204 sem desativar nada. Ele também não mudava a revision. | DELETE em transação, condicionado à revision, que agora soma 1. Testes ajustados: o PUT com revision antiga depois de um DELETE dá 409. |
| `PUT /Diet-Plan/` chegava ao controller, mas pelo parser de 50 KB. | O seletor de parser normaliza o caminho. |
| O teste do E11000 sugeria uma garantia que o Mongo real não dá. | Um comentário no teste explica o que ele garante (só o caminho de defesa). |

## 8. Riscos registrados para os próximos CPs

**N3.2 (telas):**
- O app nunca deve reaproveitar o id de uma refeição apagada para outra refeição, porque o FoodLog referencia esse id. O servidor não consegue impedir 100% disso.
- Depois do próprio DELETE, mandar o PUT sem `baseRevision`.
- `FOOD_UNITS` ainda não tem tradução nos locales do app.
- Os códigos `userFood/*`, `savedMeal/*` e `dietPlan/*` e os valores de `data.limit` estão só na API. Levar ao shared se o app precisar.
- Busca de nome só com escrita não latina: o nome normalizado fica vazio.

**N3.3 (marcar refeição):**
- **Versão do dia:** sai do `localDate`, então o FoodLog não precisa de `dietPlanVersion`. Mas como a dieta pode ser regravada no mesmo dia, considerar guardar a `revision` na marcação.
- **Copiar refeição e "Igual a ontem?"** (`foodLogCopy.service.ts`) copiam `dietMealId`/`dietOptionId`. A refeição só deve contar como feita se o id existir na versão do dia de destino.
- Desativar uma dieta que começou hoje deixa o dia de hoje sem dieta.
- O `mealSlot` da refeição da dieta já existe (opcional) para alimentar o FoodLog.

**N3.4 (metas):**
- A fonte `'diet_plan'` em `DAILY_TARGET_SOURCES` entra pelo `recordTargetChange`. O PUT da dieta não mexe em `DailyTarget`.
- A aderência dos dias passados usa o snapshot do FoodLog, não a dieta (que usa os macros atuais).

**Fora do bloco:**
- **Duas xícaras no produto:** a receita usa 236,6 ml e a dieta usa 240 ml. Unificar depois, num CP próprio, junto com o 0.033814 da notificação.
- Não existe rota de exportação de dados (LGPD) que inclua as coleções novas.

## 9. Verificação

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared build + 3 workspaces) | ok |
| `pnpm lint` (3 workspaces) | ok, sem avisos |
| `pnpm --filter @blendi/shared test` | 356 / 356 |
| `pnpm --filter @blendi/api test` | 2173 / 2173 |
| `pnpm --filter @blendi/mobile test` | 1674 / 1674 (122 suítes) |
