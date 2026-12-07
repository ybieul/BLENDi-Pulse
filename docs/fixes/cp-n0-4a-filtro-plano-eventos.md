# CP-N0.4a — Filtro do plano num ponto só e enums dos eventos preenchidos

**Data:** 07/12/2026 · **Base:** CP-N0.4, ainda sem commit · **Sem commit**

## 1. Resumo

- **Filtro do plano:** as consultas que filtravam o plano escrevendo `isPro` à mão passaram a usar `FREE_PLAN_QUERY_FILTER` / `PRO_PLAN_QUERY_FILTER`, de `entitlement.utils.ts`. Isso resolve o item 7.2.1 do relatório N0.4.
- **Eventos:** os 7 enums vazios do catálogo foram preenchidos com as listas combinadas. Isso resolve a seção 6.2 do relatório N0.4.
- **Para o usuário, nada muda.** O filtro final que chega ao Mongo é idêntico ao de antes, e nenhuma tela usa os eventos novos. Nenhuma biblioteca foi adicionada.

## 2. Tarefa 1 — Filtro do plano

### 2.1 Escolha: objeto congelado, não função

```ts
export const FREE_PLAN_QUERY_FILTER: Readonly<{ isPro: false }> = Object.freeze({ isPro: false as const });
export const PRO_PLAN_QUERY_FILTER: Readonly<{ isPro: true }> = Object.freeze({ isPro: true as const });
```

Usar um objeto congelado em vez de `freePlanQueryFilter()` tem estas vantagens:

- **O filtro final fica idêntico.** O spread `...FREE_PLAN_QUERY_FILTER` gera exatamente `isPro: false`, no mesmo lugar do objeto. Hoje a regra não depende de nada, então uma função não acrescentaria nada.
- **Ninguém altera o filtro sem perceber.** O objeto é congelado e tipado como `Readonly`.
- **A migração é segura.** Quando a regra passar a depender de `expiresAt`, um teste grátis ou um período de carência, ela vai precisar de `now`. Aí a constante vira uma função, e o TypeScript aponta cada um dos 11 lugares que precisam passar a chamá-la. Nenhum lugar fica para trás.
- **O spread é seguro.** O filtro não tem operador no topo (`$or`, `$and`…), por isso não sobrescreve o `$or` de quem o usa. Um teste garante isso. Se a regra futura precisar de `$or`, ela tem que virar `$and: [...]`, e esse teste vai avisar.

O cabeçalho de `entitlement.utils.ts` avisa que a regra do plano muda nestes 4 lugares, juntos: `getEntitlement`, `ENTITLEMENT_PROJECTION` e os dois filtros.

### 2.2 Filtros trocados (lista final)

| Arquivo:linha | Função / consulta | Filtro |
|---|---|---|
| `apps/api/src/controllers/pulseAi.controller.ts:277` | `reservePulseAiUsage` | grátis |
| `apps/api/src/controllers/pulseAi.controller.ts:314` | `rollbackPulseAiUsageReservation` | grátis |
| `apps/api/src/controllers/pulseAi.controller.ts:336` | `reservePulseAiPreview` | grátis |
| `apps/api/src/controllers/pulseAi.controller.ts:362` | `rollbackPulseAiPreviewReservation` | grátis |
| `apps/api/src/controllers/pantryScanner.controller.ts:852` | reinício do ciclo de scans (`updateOne`) | grátis |
| `apps/api/src/controllers/pantryScanner.controller.ts:911` | reserva de scan | grátis |
| `apps/api/src/controllers/pantryScanner.controller.ts:981` | reserva de prévia (junto com `$or`) | grátis |
| `apps/api/src/controllers/pantryScanner.controller.ts:1010` | `rollbackPantryScanPreview` | grátis |
| `apps/api/src/controllers/pantryScanner.controller.ts:1556` | `reserveFreePantryRead` | grátis |
| `apps/api/src/controllers/pantryScanner.controller.ts:1620` | reserva de leitura Pro | **Pro** |
| `apps/api/src/jobs/notifications.jobs.ts:601` | relatório semanal (`UserModel.find`) | **Pro** |

> **Fora do que o prompt previa, mas na mesma linha:** o prompt pedia a troca dos filtros `isPro: false`. Os 2 filtros `isPro: true` (pantry:1620 e notifications.jobs:601) também foram trocados, porque o guarda pedido proíbe `isPro: true` em consulta. Sem a troca, o guarda falharia. Eles também mudariam junto com a regra do plano. O filtro final continua idêntico (`isPro: true`).

**Escritas mantidas.** Estas linhas gravam `isPro` dentro de `$set` e por isso não foram trocadas:

- `revenueCatWebhook.controller.ts:66` (`true`);
- `revenueCatWebhook.controller.ts:193` (`false`);
- `purchase.controller.ts:133` (`true`).

### 2.3 Testes (`apps/api/src/utils/entitlement.utils.test.ts`)

- **O filtro é idêntico:** `{ ...FREE_PLAN_QUERY_FILTER }` é deep-equal a `{ isPro: false }`, e o equivalente vale para o filtro Pro. Os dois objetos estão congelados.
- **O spread é seguro:** nenhuma chave começa com `$`.
- **Equivalência com `getEntitlement`:** usa a semântica de igualdade do Mongo sobre 4 documentos (`isPro: true`, `isPro: false`, sem o campo, `isPro: null`).
  - Filtro Pro: equivale a `getEntitlement` nos 4 casos.
  - Filtro grátis: equivale quando o campo existe.
  - O caso sem o campo é a divergência descrita em 2.4.
- **Guarda:** fora de `utils/entitlement.utils.ts` e de `models/User.ts`, nenhum `isPro:` seguido de `false`, `true` ou `{` (com ou sem aspas na chave) é aceito.
  - A exceção é quando o objeto em volta está dentro de `$set:`. Isso é verificado por uma varredura de chaves, com os comentários ignorados.
  - O teste também exige exatamente 3 escritas, para que uma escrita nova seja percebida.
  - Um autoteste confere que o guarda pega as variantes `isPro: false`, `'isPro': true` e `isPro: { $ne: true }`.
  - **Prova:** voltei `pulseAi.controller.ts:277` para o filtro escrito à mão, e o guarda falhou com `controllers/pulseAi.controller.ts:277`. Depois restaurei o arquivo.

### 2.4 Divergência quando o campo `isPro` não existe (registrada, não alterada)

| Documento | `getEntitlement` | `FREE_PLAN_QUERY_FILTER` casa? | `PRO_PLAN_QUERY_FILTER` casa? |
|---|---|---|---|
| `isPro: true` | Pro | não | sim |
| `isPro: false` | grátis | sim | não |
| sem o campo | **grátis** | **não** | não |
| `isPro: null` | **grátis** | **não** | não |

Uma conta sem o campo, ou com `null`, é tratada como grátis no código, mas **não casa** com o filtro grátis. O efeito é que as reservas atômicas do Pulse AI e do Pantry nunca passam, e o usuário veria "cota esgotada" já no primeiro uso.

- **Por que deve ser raro:** o schema grava `isPro: false` (`default`) na criação, e o webhook e a compra sempre gravam o valor. O risco fica nas contas antigas, criadas antes do campo existir, ou em contas editadas à mão.
- **Comportamento mantido:** é exatamente o de antes deste CP, que não mexe na regra do plano.
- **Sugestão (não aplicada):**
  1. Contar, só lendo, no Atlas: `db.users.countDocuments({ isPro: { $exists: false } })` e `countDocuments({ isPro: null })`.
  2. Se houver contas assim, fazer um backfill único com `updateMany({ isPro: { $exists: false } }, { $set: { isPro: false } })`.
  3. A outra opção é, quando a regra do plano mudar, trocar o filtro grátis por `{ isPro: { $ne: true } }`. Essa mudança fica concentrada num ponto só.

## 3. Tarefa 2 — Enums do catálogo de eventos

As listas moram em `packages/shared/src/calorieCounter.ts`, exportadas pelo índice do shared como constantes `as const` com o tipo derivado. Esse arquivo não tem modelo nem lógica. O catálogo usa as listas com `enumOf(...)`, então o tipo continua sendo um enum fechado.

| Evento.propriedade | Constante | Valores |
|---|---|---|
| `diet_created.format` | `DIET_FORMATS` | goals_only · meal_totals · foods · mixed |
| `diet_created.source` | `DIET_SOURCES` | manual · import |
| `meal_marked.option` | `MEAL_OPTIONS` | a · b · c · other |
| `meal_logged.source` | `FOOD_LOG_SOURCES` | diet_plan · manual · user_food · photo_ai · text_ai · blend · saved_meal · copy |
| `paywall_viewed.trigger` | `PAYWALL_TRIGGERS` | onboarding_info · first_value · quota_exhausted · pro_feature · history_locked · settings · trial_reminder |
| `share_card_created.type` | `SHARE_CARD_TYPES` | streak · achievement · level · recipe · week · day_complete · protein_goal |
| `share_card_shared.type` | `SHARE_CARD_TYPES` | (mesma lista) |

- **Removido:** o `undecided` (`enumOf<never>([])`). O cabeçalho de `events.ts` agora diz que nenhum enum pode ficar vazio.
- **Sem mudança:** nenhum evento existente mudou. `delta_bucket` e `length_bucket` ficaram como estavam, já aprovados.
- **Os eventos novos continuam sem uso em tela.**

**Testes (`packages/shared/src/analytics/events.test.ts`):**

- As listas do catálogo são exatamente as combinadas e batem com as constantes exportadas.
- Todo valor listado passa no `sanitizeAnalyticsEvent`.
- Valores fora da lista são descartados e aparecem em `dropped`. Testei `photo`, `MANUAL`, `Streak`, texto livre, string vazia e número.
- **Guarda:** o teste falha se algum enum do catálogo estiver vazio. **Prova:** troquei temporariamente `paywall_viewed.trigger` por uma lista vazia, e o teste falhou com `enum sem valores: paywall_viewed.trigger`. Depois restaurei o arquivo.
- O teste antigo "enum vazio descarta qualquer valor" foi substituído pelos de cima, porque não existe mais enum vazio.
- A guarda de privacidade continua passando: nenhum dos valores novos é nome de propriedade, e nenhum nome de propriedade mudou.

## 4. Verificação

| Verificação | Resultado |
|---|---|
| `pnpm typecheck` (3 workspaces) | ok (saída 0) |
| `pnpm lint` | ok (saída 0, `--max-warnings 0` no mobile) |
| shared (`pnpm --filter @blendi/shared test`) | **92/92** (era 89, com 1 removido e 4 novos) |
| API (`pnpm --filter @blendi/api test`) | **1781/1781** (era 1774; os 7 novos são de `entitlement.utils.test.ts`) |
| mobile (`pnpm --filter @blendi/mobile test`) | **1405/1405**, 99 suítes |

Nenhum teste existente teve as asserções alteradas. A exceção é o teste do enum vazio, cuja premissa deixou de existir por pedido deste CP.

## 5. Relatório N0.4 atualizado

Em `docs/fixes/cp-n0-4-custo-ia-entitlement-cotas-eventos.md`:

- o item **7.2.1** e a seção **6.2** estão marcados como resolvidos, e a tabela do catálogo mostra os valores;
- a nota da projeção única agora cita os dois filtros.

## 6. Arquivos

- **Novo:** `packages/shared/src/calorieCounter.ts`.
- **Alterados:**
  - `packages/shared/src/index.ts`;
  - `packages/shared/src/analytics/events.ts`;
  - `packages/shared/src/analytics/events.test.ts`;
  - `apps/api/src/utils/entitlement.utils.ts`;
  - `apps/api/src/utils/entitlement.utils.test.ts`;
  - `apps/api/src/controllers/pulseAi.controller.ts`;
  - `apps/api/src/controllers/pantryScanner.controller.ts`;
  - `apps/api/src/jobs/notifications.jobs.ts`;
  - `docs/fixes/cp-n0-4-custo-ia-entitlement-cotas-eventos.md`.
