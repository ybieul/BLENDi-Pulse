# CP-N1.2a — Refeição do blend pela hora em que foi feito e favorito preservado na fila

**Data:** 08/12/2026 · **Base:** CP-N1.2, sem commit (feito por cima dele) · **Sem commit**

## 1. Resumo

- **A refeição do blend é a da hora local em que ele terminou** (decisão do Gabriel, 08/12), não a da hora do envio. Vale também para o blend que passou pela fila offline.
  - **Exemplo:** um blend feito às 08:00 sem internet e enviado às 13:00 agora vai para `breakfast`. Antes ia para `lunch`.
- **A fila guarda e envia o favorito de origem (`fromFavoriteId`).**
  - **A regra da missão de favorito não mudou;** só o dado passou a chegar ao servidor.
  - Antes, a missão `makeBlendFromFavorite` não contava para blends enviados pela fila.
- **Build antigo:** continua com a regra do N1.2 (hora do envio; `'other'` quando o dia não é hoje).
- **Sem mudança em:** regra de XP, streak, missões ou blendCount, resposta do POST e eventos do PostHog.
- **Sem biblioteca nova.**
- Resolve os itens 9.2.1 e 9.2.3 do relatório do N1.2. Os dois estão marcados como resolvidos lá.

## 2. Tarefa 1 — Shared

- **`createBlendLogSchema` (`schemas/blendLog.ts`):** ganha `mealSlot?`, **opcional**. Usa o mesmo `mealSlotSchema` do FoodLog, que é a lista `MEAL_SLOTS` com a mensagem `errors.validation.invalid_option`.
- **Testes (`schemas/blendLog.test.ts`):**
  - aceita cada um dos 7 valores da lista;
  - recusa `'brunch'`, `'Breakfast'`, `''`, `1` e `null`;
  - o build antigo (sem o campo) continua válido e sai sem `mealSlot`.

## 3. Tarefa 2 — API

- **Regra no `POST /blend-logs`:** `mealSlot = enviado ?? resolveBlendMealSlot(localDate, fuso da conta, agora)`.
  - **Com o campo:** vale o enviado, já validado pelo Zod, em qualquer `localDate`, inclusive retroativo.
  - **Sem o campo (build antigo):** a regra de antes.
- **O que não mudou:**
  - `ensureFoodLogForBlend`;
  - o caminho do reenvio (200): o registro mantém a refeição do primeiro envio;
  - efeitos e resposta.
- **Logs:** a refeição não aparece em nenhum log. O guarda do `logSafety.utils.test.ts` já recusava `mealSlot` nos campos de log dos arquivos do blend.

### Exemplo (dados falsos)

Blend feito às 08:10 em São Paulo, sem internet, enviado pela fila às 13:00:

```json
POST /blend-logs
{
  "recipeName": "Shake de morango",
  "protein": 31, "carbs": 45, "fat": 9, "calories": 387,
  "blendiModel": "ProPlus", "durationSeconds": 60,
  "fromFavoriteId": "6756a1f0c2b3d4e5f6a7b8d0",
  "clientRequestId": "3f1c2a4b-5d6e-4f70-8a9b-0c1d2e3f4a5b",
  "localDate": "2026-12-08",
  "mealSlot": "breakfast",
  "portionFraction": 1
}
```

O resultado é um `FoodLog` com `mealSlot: "breakfast"`. A resposta é `201`, no formato de sempre.

### Testes (`controllers/blendLog.diary.cpN12.test.ts`, describe CP-N1.2a)

O relógio do servidor é simulado (`mock.timers`, só `Date`) em 08/12 16:00 UTC, que é 13:00 em São Paulo e 05:00 do dia 09 em Auckland.

- **`mealSlot: 'breakfast'` com o servidor às 13:00 de SP:** grava `breakfast`. O teste confere que a regra antiga daria `lunch`.
- **`mealSlot` enviado num dia retroativo:** grava o enviado, não `'other'`.
- **Sem o campo:** regra antiga.
  - SP às 13:00 → `lunch`.
  - Conta em Auckland às 05:00 → `breakfast`.
  - Dia retroativo → `other`.
- **Valor inválido (`'brunch'`):** `400 validation/invalid-input`, nada gravado e nenhum efeito.
- **Reenvio com outro `mealSlot`:** `200`, 1 registro com a refeição do primeiro envio, efeitos uma vez só.

## 4. Tarefa 3 — App

- **`createBlendSubmissionIds(now)`** passa a devolver o trio `clientRequestId`, `localDate` e `mealSlot`.
  - O `mealSlot` sai de `mealSlotForLocalHour(localHour(now, fuso do aparelho))`, a função do shared.
  - Fuso ilegível cai em UTC e nunca lança.
- **`BlendScreen`:**
  - o trio é gerado no `handleComplete`, quando o blend termina;
  - o mesmo trio vai no envio online, na fila e no "Tentar de novo";
  - o `fromFavoriteId` já ia no corpo e já era guardado na fila: o `addPendingBlend` recebe o mesmo objeto.
- **Fila (`pendingBlends.utils.ts`):**
  - `PendingBlendLog.mealSlot` é obrigatório no item novo;
  - **item antigo sem `mealSlot`:** ganha o valor na leitura, **uma vez**, pela hora local do `queuedAt` no fuso do aparelho. É o mesmo ponto que já completa `clientRequestId` e `localDate`, inclusive para itens guardados no logout. Depois é regravado;
  - item antigo não tem `fromFavoriteId` para recuperar e segue sem.
- **`toCreateBlendLogInput` (`reconnectSync.utils.ts`):** manda `mealSlot` e, quando existe, `fromFavoriteId`. Sem favorito, o campo nem vai no corpo.
- **`createBlendLog`:** se um chamador não mandar `mealSlot`, o serviço completa pela hora de agora. Nenhum envio do app novo sai sem o campo.

### Testes (`utils/pendingBlends.cpN12.test.ts`, describe CP-N1.2a, 8 testes)

- O fim do blend fixa a refeição pela hora local do aparelho, em 4 horários.
- Um item novo da fila guarda `mealSlot` e `fromFavoriteId`.
- **Itens antigos sem `mealSlot`:**
  - item do N1.2 (com id e dia) e item de antes (sem nada) ganham a refeição do `queuedAt`;
  - o id e o dia do item do N1.2 continuam iguais;
  - os dois são regravados;
  - nenhum favorito é inventado.
- **Envio da fila:** manda `mealSlot` e `fromFavoriteId`. Um reenvio depois de 500 manda os mesmos valores e o mesmo id.
- **Sem favorito:** o campo não vai no corpo.
- **"Tentar de novo" depois de 3 falhas:** mantém a refeição, o favorito e o id.
- **Envio online:** manda o `mealSlot` do fim do blend, e o mesmo valor no reenvio.
- **Chamador sem `mealSlot`:** o serviço completa.

## 5. Verificação

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared + api + mobile) | limpo (saída 0) |
| `pnpm lint` (3 workspaces) | limpo (saída 0) |
| `pnpm test` — shared | 151/151 (eram 150) |
| `pnpm test` — API | 1871/1871 (eram 1866) |
| `pnpm test` — mobile | 1433/1433 (101 suítes; eram 1425) |

## 6. Pontos de atenção

1. **Missão de favorito em blend offline passa a contar.**
   - É a consequência esperada do dado chegar; a regra continua a mesma.
   - Só vale para blends que entrarem na fila depois deste build. Os itens antigos não têm o favorito.
2. **Hora do `queuedAt` como hora do blend nos itens antigos.**
   - Para um item que caiu na fila depois de uma falha online, o `queuedAt` é segundos depois do fim do blend, então é igual na prática.
   - Para um item salvo offline, é o próprio fim do blend.
3. **O servidor confia no `mealSlot` do app**, como já confia no `localDate`.
   - O valor só muda a refeição em que o registro aparece. Não mexe em XP, meta nem teto.
   - Validado contra a lista fechada.
4. **Parte do N1.2 ainda aberta:** XP, streak e `/blend-logs/today` continuam pela hora do envio e com os macros cheios (item 9.2.2 do N1.2). Fica para o CP-N1.4.

## 7. Arquivos

**Alterados**
- **shared:**
  - `packages/shared/src/schemas/blendLog.ts`;
  - `packages/shared/src/schemas/blendLog.test.ts`.
- **API:**
  - `apps/api/src/controllers/blendLog.controller.ts`;
  - `apps/api/src/controllers/blendLog.diary.cpN12.test.ts`.
- **App:**
  - `apps/mobile/src/utils/pendingBlends.utils.ts`;
  - `apps/mobile/src/utils/reconnectSync.utils.ts`;
  - `apps/mobile/src/services/blendLog.service.ts`;
  - `apps/mobile/src/screens/BlendScreen.tsx`;
  - `apps/mobile/src/utils/pendingBlends.cpN12.test.ts`.
- **Docs:**
  - `docs/fixes/cp-n1-2-blend-no-diario.md` (itens 9.2.1 e 9.2.3 marcados como resolvidos).
