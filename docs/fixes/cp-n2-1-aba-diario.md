# CP-N2.1 — Aba Diário (Dia | Progresso | Listas), editar e apagar com Desfazer, datas que viram sozinhas e cache validado

Base: `8cb794b`. Nada commitado.

## 1. Mudanças na API (só aditivas: o app antigo continua funcionando)

| Rota | O que mudou |
|---|---|
| `GET /nutrition/day` | `hydration.entries` opcional: `[{ id, amountMl, createdAt }]` do mais antigo ao mais novo. `hydration.goalHit` com meta 0 agora é `false` (antes `true`; alinhado com o XP e o relatório). |
| `DELETE /hydration-logs/:id` | **Nova.** 204; só o dono (outro usuário ou id inválido → 404 `hydrationLog/not-found`). Chama `onDayChanged` com o dia gravado (streak, XP `hydrationGoal` revogado, relatório da semana marcado para refazer). Mesma regra de janela do `DELETE /food-logs` (que não tem limite de janela). |
| `PATCH /food-logs/:id` (blend) | Aceita só `{ mealSlot?, portionFraction? }`. Qualquer outro campo → 409 `foodLog/not-editable`. Com porção: macros refeitos pelos macros cheios do BlendLog × fração, e `BlendLog.portionFraction` atualizado **na mesma transação**. `onDayChanged` roda. |
| `PATCH /food-logs/:id` (manual) | `portionFraction` → 409 `foodLog/not-editable`. Resto igual. |
| `GET /blend-logs/today` | `recipeName` sai `null` em vez de ausente quando não há nome (formato estável). |

**Por que o dia de um blend não muda no PATCH:** o XP do blend é contado pelo dia e o `BlendLog.localDate` alimenta o histórico de blends e o relatório. Mover o blend de dia exigiria refazer as duas coisas nos dois dias; o fluxo do bloco 2 ("Quanto você bebeu?") só precisa de refeição e porção.

Documentado em `docs/api/endpoints.md`. Testes: `apps/api/src/services/diary.cpN21.test.ts` (17).

## 2. Schemas novos no shared (com tipos exportados)

- `nutrition.ts`: `blendPortionFractionSchema` (mesma validação no POST de blend e no PATCH), `hydrationLogEntrySchema`, `BLEND_FOOD_LOG_EDITABLE_FIELDS`, `entries` opcional no dia.
- `blendLog.ts`: `createBlendLogResponseSchema`, `blendLogsTodaySchema`, `blendHistorySchema`.
- `hydration.ts`: `createHydrationLogResponseSchema` (atenção: `totalMl` é o de **hoje**, não o do dia do registro), `hydrationTodaySchema`, `hydrationHistorySchema`.
- `supplementStack.ts`: `supplementHistorySchema`.
- `weeklyReport.ts`: `weeklyReportResponseSchema` e `latestWeeklyReportSchema`. É o recorte que a rota **realmente** manda: sem `calorieGoalHitDays`, `bySupplementName`, `blendDaysInWeek` e `isProAtGeneration`. O app tipava esses campos sem recebê-los. Agora `WeeklyReportScreen` e `HighlightRecipeCard` tipam pela resposta.

A API usa os schemas nos testes de contrato. Os serviços do app (`blendLog`, `hydration`, `supplementLog`, `weeklyReport`) tipam pelo shared; as interfaces duplicadas viraram apelidos.

## 3. App

### Datas que viram sozinhas (`hooks/useToday.ts`)
Um relógio só para o app inteiro, com `useSyncExternalStore`, que dá o "hoje" no fuso do aparelho:
- um timer até a próxima meia-noite local (certo em dias de 23 h e de 25 h);
- relê o dia ao voltar ao primeiro plano;
- em segundo plano nenhum timer fica rodando;
- sem ninguém usando o hook, tudo para.

Usam o hook: os históricos (`useHistoryData`, a semana do Me, os 7 dias de água), com a **data na chave do cache**. "Ontem" no `useDateFormat` passou a ser `addDays(hoje, −1)`, e não mais "agora − 24 h", que errava nos dias de troca de horário.

### Cache validado (`config/persistedQueryValidation.ts`)
- Ao restaurar o cache, cada query guardada é conferida pelo schema do shared. Se o formato não bate, só aquela query sai, e o PostHog recebe `area: storage, operation: query-cache-validate, code: <raiz da chave>`, nunca os dados.
- Ainda não têm schema no shared (só a versão protege): `user`, `userProfile`, `dailyMissions`, `favorites`, `shoppingLists`, `shoppingListDetail`, `supplementStack`, `pulseAiHistory`. Um teste obriga toda chave persistida a estar nesse registro.
- `CACHE_SCHEMA_VERSION = 2`, com o motivo comentado. Chaves novas: `['nutritionDay', localDate]` e `['nutritionHistory', from, to]`.
- **maxAge do `nutritionDay`: 7 dias**, e só são gravados os 7 dias mais recentes. O uso offline é abrir hoje e os últimos dias. Um dia antigo navegado fica só em memória, para não encher o MMKV com 31 dias. O `staleTime` do dia é 60 s.

### Aba Diário
- Rótulo "Diário"/"Diary", ícone `book-outline`/`book`. A rota continua `Track`.
- Segmentos Dia | Progresso | Listas: cada botão tem `role tab` e anuncia o selecionado. A aba sempre abre em Dia; o parâmetro `segment` abre outro segmento uma vez (usado pelo deep link `track/history`, pelo "criar lista" e pelo tutorial).
- **Dia:**
  - navegação ‹ data › com botão "Hoje", entre hoje e hoje − 30;
  - título Hoje, Ontem ou a data por extenso;
  - resumo com a meta **do dia** (meta 0 nunca aparece como batida);
  - refeições na ordem de `MEAL_SLOTS`; refeição vazia mostra só o título;
  - em cada registro: ícone da origem, "Pulei" e aviso de kcal × macros;
  - blends da fila com o selo "Aguardando envio", sem duplicar pelo `clientRequestId`;
  - água: seção de antes mais a lista de copos; o copo num dia passado vai com o `localDate` daquele dia;
  - suplementos: hoje é o stack com check; dia passado é só leitura ("X de Y doses"), com link para Gerenciar Stack;
  - puxar para atualizar, carregando, e erro com "Tentar de novo". Offline mostra o cache com o banner global.
- **Editar** (folha): manual com um item edita nome, kcal, P, C, G, refeição e dia, com a validação do shared e um aviso de kcal × macros que não bloqueia. Registro com vários itens: só refeição e dia. Blend: refeição e porção (¼ ½ ¾ Tudo). Água e suplemento não se editam.
- **Progresso**: o Histórico de antes, sem voltar nem título, mais o atalho para o Relatório semanal (quem é free vê o paywall que já existe na tela do relatório). Só a janela de datas foi corrigida.
- **Listas**: as listas de antes (lista + detalhe), com o comentário de que "Meus alimentos", refeições salvas e dieta entram no bloco 3.

### Como o Desfazer funciona (`features/diary/diaryUndo.ts`)
1. Apagar (deslizar, ação do leitor de tela ou botão na folha) tira o item da tela na hora, junto com as somas, e abre o toast "Registro apagado · Desfazer" por 5 s.
2. Nada vai ao servidor durante a janela. "Desfazer" só devolve o item e manda `log_undone` sem nenhum dado do registro.
3. O apagar de verdade sai quando a janela acaba, quando o app vai para segundo plano, quando a aba perde o foco, ou quando outro item é apagado (um pendente por vez).
4. Rotas: `DELETE /food-logs/:id` para manual e blend, `DELETE /hydration-logs/:id` para água. 404 conta como apagado. Se falhar, o item volta e aparece um aviso.
5. **Blend da fila**: durante a janela o envio dele fica segurado. Confirmado, sai da fila pelo `clientRequestId` e grava uma **lápide** (7 dias).
6. Depois de apagar ou editar, invalida: o dia, o período, perfil, missões, relatório semanal, mais água (hoje e histórico) ou blend (hoje e histórico).

**Achado corrigido — blend recriado pela fila:** o envio da fila percorria uma cópia lida no início. Um item apagado no meio era mandado mesmo assim, e uma falha o devolvia à fila. Agora o envio confere cada item na hora: segurado é pulado; com lápide não sai e não volta. Se a resposta chegar depois do apagar, o blend é apagado no servidor pelo `clientRequestId` no dia dele.

### Outros
- T6: o editor de gordura do Me usa a meta resolvida (`resolveDailyTargets`) em vez de `?? 67`.
- O Me comparava o início da semana convertendo `…T00:00Z` pelo fuso, o que voltava um dia no Brasil. Corrigido.
- Toast: o botão de ação tem `role button` e rótulo, o aviso é anunciado ao leitor de tela, e o toast pode ser fechado por código.
- ManageStack: a mensagem de remover suplemento dizia que o histórico seria apagado; desde o CP-N1.5 ele é preservado, e o texto foi corrigido. Mudar o stack invalida o dia do Diário.
- Metas (NutritionGoals) invalidam o dia e o período. Para não mexer na Home nem no Blend (N2.2), o Diário relê o dia aberto sempre que ganha foco.

## 4. Tutorial
- Âncoras mantidas, como o CP pede: `track.history` no botão Progresso, `track.shoppingLists` no botão Listas, `track.hydration` e `track.stack` no Dia. O tutorial abre o Diário em Dia.
- A ordem agora segue a tela de cima para baixo (Progresso, Listas, água, stack).
- Textos: só "Track/Acompanhar" virou "Diary/Diário" em `home.welcome` e `home.logWater`. Os textos de `track.*` valem para a tela antiga e a nova.
- **`contentVersion` não subiu.** O motor não exige: o ETag vem do conteúdo, e ids iguais não reaparecem para quem já viu.
- **Contradição (decidida pelo Gabriel: fica como está; o tutorial será refeito no bloco 10):** o `docs/tutorial/README.md` manda subir a versão quando muda texto e criar âncora nova quando o elemento muda de lugar. Segui o CP (âncoras mantidas, versão igual). Consequência: o app antigo, recebendo o roteiro novo, mostra "Diário" num texto da Home enquanto a aba dele ainda se chama "Acompanhar".

## 5. Problemas relacionados encontrados (para não voltarem)
- **`supplements.planned` de dia passado** usa o stack ativo **hoje** (o stack não guarda histórico). Por isso "X de Y" de um dia antigo pode ter um Y diferente do que era. Fica documentado; para resolver, é preciso guardar um retrato do stack por dia.
- **`POST /hydration-logs` devolve o total de hoje**, mesmo quando o registro é de outro dia. O Diário invalida o dia e não usa esse total.
- **`DELETE /food-logs` não tem limite de janela.** O de água seguiu a mesma regra. Se a regra mudar, mude nos dois.
- **Histórico (`HistoryScreen`)** usa `calorieTarget ?? 2000` como meta de reserva. Não mexi (N4.1).
- **`docs/api/endpoints.md`** não tinha as seções de `/food-logs` e `/nutrition` (lacuna anterior ao CP). **Resolvido:** incluídas no fechamento do CP.
- **Porção ¼ e ¾ do blend (corrigido antes do commit).** O servidor arredondava a `quantity` do item para 1 casa (0,25 → 0,3; 0,75 → 0,8); o app não reconhecia o valor, marcava a receita toda ao reabrir a edição e não deixava voltar para ela. Agora o servidor grava a fração exata (`buildBlendFoodLogFields`) e o app também reconhece os registros antigos arredondados (`currentBlendPortion`). Calorias, macros e `BlendLog.portionFraction` sempre estiveram certos. Testes com as quatro porções na API e no app.
- **Kcal × macros**: o aviso some quando o servidor marca `macroMismatch: false`; o app usa a mesma regra do shared.
- O arquivo `claude/contador-calorias-plano-mestre.md`, citado no prompt, não existe no disco; segui o prompt.
- O resumo do Dia vem do servidor e **não soma** os blends "Aguardando envio" (eles aparecem na lista com o selo). Somar exigiria duplicar a regra de porção e de status do servidor.

## 6. Verificação
- `pnpm typecheck`: shared, api e mobile ok.
- `pnpm lint`: ok.
- shared: 223/223. API: 2050/2050. Mobile: 111 suítes, 1518/1518.
- Testes novos no app:
  - `useToday.test.tsx` (meia-noite, volta ao app, timer único, NY 8/mar e 1/nov, janela do histórico);
  - `persistedQueryValidation.test.ts`;
  - `diaryDay.utils.test.ts`;
  - `diaryEdit.utils.test.ts`;
  - `diaryUndo.test.ts` (desfazer sem API, rota certa, falha restaura, fila, flush, invalidações);
  - `pendingBlends.cpN21.test.ts` (corrida da fila);
  - `DiaryScreen.test.tsx` (segmentos, datas e limites, Ontem, meta do dia, suplementos passados, folha de blend, apagar, item da fila, âncoras).

## 7. Roteiro rápido no aparelho
1. Abrir a aba **Diário**: deve abrir em Dia, com o título "Hoje". Testar em claro e escuro.
2. ‹ duas vezes: "Ontem" e depois a data por extenso. "Hoje" volta. O › fica apagado em hoje. 30 toques em ‹ param no limite.
3. Registrar um copo num dia passado: o total daquele dia sobe e o de hoje não muda.
4. Deslizar um copo para a esquerda: some, e o toast traz Desfazer. Tocar Desfazer: volta (conferir que não houve chamada na API). Repetir sem desfazer: depois de 5 s, sumiu de vez, também ao puxar para atualizar.
5. Tocar num blend: só refeição e porção. Mudar para ½: kcal e macros caem pela metade.
6. Modo avião, fazer um blend, voltar ao Diário: aparece "Aguardando envio". Apagar e religar a rede: o blend **não** volta.
7. Progresso: os gráficos de antes mais "Relatório semanal" (conta free vê o paywall). Listas: abrir uma lista e voltar.
8. Deixar o app aberto na virada da meia-noite: o Dia passa para o novo "Hoje" sozinho.
9. VoiceOver/TalkBack: as abas anunciam a seleção; num registro, as ações "Editar" e "Apagar"; no toast, "Desfazer".
10. Trocar o idioma para en: "Diary" e decimais com ponto. Em pt-BR, vírgula. Unidade imperial: água em fl oz.
