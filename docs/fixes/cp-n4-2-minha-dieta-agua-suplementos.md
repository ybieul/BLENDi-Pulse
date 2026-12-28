# CP-N4.2 — Minha dieta, Água e Suplementos no Progresso, histórico do stack e check de suplemento offline

Base: `d11f40c` (CP-N4.1). Nada commitado. Nenhum script rodado no banco. `eas.json` intocado.

## 1. Resultado das verificações

| Verificação | Resultado |
|---|---|
| Typecheck shared (`pnpm typecheck`) | limpo |
| Typecheck API (`tsc --noEmit`) | limpo |
| Typecheck mobile (`tsc --noEmit`) | limpo |
| Lint (`pnpm lint` na raiz, `--max-warnings 0` no mobile) | limpo |
| Suíte shared | 552/552 |
| Suíte API | 2375/2375 |
| Suíte mobile | 185 suítes, 2318/2318 |
| Guarda "nada hardcoded" (`progress.guard.test.ts`) | 5/5, estendida aos arquivos novos e alterados |

## 2. Regras

| Peça | Regra | Onde mora |
|---|---|---|
| Fatias da rosca | Comi · Em parte (¼ ½ ¾) · Comi diferente · Pulei (listrado) · Sem marcar | `DIET_ADHERENCE_SLICES` (shared) |
| "% seguida" | (Comi + Em parte) ÷ refeições planejadas, 0–100 com 1 casa | `dietAdherenceSummary` |
| Refeição planejada | refeição da versão da dieta **vigente naquele dia** (`activeFrom ≤ dia < activeTo`) que vale para o tipo de dia (`targetDayTypeFor`; o grátis usa sempre `all_days`) | `dietDayPlan` |
| Hoje | só conta a refeição cujo horário já passou + janela (`MEAL_ON_TIME_WINDOW_MINUTES`), ou que já foi marcada | `dietAdherenceSummary({ nowMinutes })` |
| Marcação fora da conta | refeição que não existe mais na versão do dia (órfã) ou de outro tipo de dia: não entra no %, aparece numa linha de aviso | `orphanMarks`, `offDayTypeMarks` |
| Blends | % das kcal do período que vieram de `source: 'blend'`; `null` sem blend (o bloco some) | `blendCaloriesShare` |
| Água | média só dos dias **com água** e **sem hoje**; bateu = total ≥ meta do dia; meta que varia → linha da meta média + "meta média" no texto | `hydrationSeries`, `hydrationGoalHit` |
| Suplementos | dia antes de entrar no stack (ou depois de sair) = fora do stack, não conta; tomado = doses ≥ meta da dose; parcial = meio ponto; hoje ainda não tomado = pendente (não quebra a sequência) | `supplementDaySeries` |
| Sequência | dias seguidos tomados até ontem (ou hoje, se já tomou), olhando no máximo `SUPPLEMENT_STREAK_LOOKBACK_DAYS` (90) e nunca antes do limite do grátis | idem |
| 3º número do Resumo | "% da dieta seguida" quando houve refeição planejada; "—" quando há dieta e a API é antiga; senão "dias completos" | `dietTileOf` |

Tudo vem de constantes do shared, tokens (`datavizTokens.ts`) e i18n. Nenhuma função do shared foi duplicada: reaproveitei `resolveDayType`/`targetDayTypeFor`, `isDietMealAdherenceMark`, `calorieGoalFor` e `mealAppliesToDayType`.

## 3. Contrato (`GET /nutrition/history`, só aditivo)

Todos os campos novos são **opcionais**. Um app antigo ignora, e o app novo com API antiga mostra "—" ou o convite.

```
days[].dietAdherence?        { planned, followed }
summary.dietAdherence?       { daysWithDiet, planned, followed, eaten, partial, deviated, skipped, unmarked,
                               followedPercent (0–100 | null), partialByFraction[], byMeal[], orphanMarks, offDayTypeMarks }
summary.blendCaloriesShare?  number (0–100) | null
summary.supplements?         { stackSize, items[{ supplementId, name, since, days[], taken, partial, eligible, currentStreak }] }
```

- **Meta de água:** já vinha por dia (`days[].targets.hydrationMl`). A série (cápsulas, média e dias na meta) é calculada no app com a mesma função pura do shared, então não precisei de campo novo.
- **Grátis:** o corte do N4.1 vale para tudo. O período bloqueado não leva nenhum campo novo, e a sequência de suplemento não olha antes do limite do plano.
- **`days[]` de suplemento:** um estado novo vindo de uma API mais nova vira `notInStack` (`.catch`) em vez de derrubar o cache.

`/supplement-stack`:
- `GET` ganhou `todayRequestIds` por item. São os ids dos toques de hoje que o servidor já aplicou.
- `POST` e `DELETE …/:id/check` aceitam um corpo opcional `{ localDate?, clientRequestId? }`.

## 4. Histórico do stack

**Onde mora:** no próprio `User`.
- O período em curso fica em `supplementStack[].addedAt` (LocalDate).
- Os períodos encerrados ficam em `User.supplementStackHistory[] { supplementId, name, addedAt, removedAt }`, com teto de `SUPPLEMENT_STACK_HISTORY_MAX` (100) e os mais antigos saindo primeiro.
- A exclusão da conta já leva os dois, porque ficam no documento do usuário. O reset e a limpeza do seed também foram ajustados (`accountData.ts`).

**Quem grava:** `buildStackChange` (`services/supplementStackHistory.service.ts`), chamado pelo `PUT`, pelo `DELETE` do stack e pelo seed (`applyScenario.setStack`).
- Item que continua ativo mantém o `addedAt`.
- Item que entrou ou voltou recebe hoje.
- Item que saiu ou foi **pausado** fecha o período hoje.
- Período vazio (entrou e saiu no mesmo dia) não é gravado.

**Itens antigos sem `addedAt`:** a migração é **preguiçosa**, em `ensureStackAddedAt`. Na primeira leitura do histórico, ou no primeiro `PUT`/`DELETE`, cada item ativo sem `addedAt` recebe a data do **1º SupplementLog** desse suplemento. É um único `aggregate $min`, gravado com `arrayFilters` só onde o campo ainda falta, então é idempotente e seguro com duas leituras ao mesmo tempo.

**Decisão: item sem nenhum log fica com hoje, e não com a data de criação.** O item do stack não tem data própria (é um subdocumento sem `createdAt`). A única data disponível seria a da conta, e usá-la pintaria "esquecido" desde o cadastro em quem montou o stack ontem. Se preferir outra regra, é uma linha em `ensureStackAddedAt`.

**Script idempotente:** não criei. A migração preguiçosa cobre todo usuário que abrir o Progresso ou mexer no stack. Se você quiser o banco todo migrado antes, o script seria um loop de `ensureStackAddedAt` por usuário, com `--dry-run` e depois `--apply`. Fica fácil de fazer num próximo passo, se precisar.

## 5. Check de suplemento: idempotência, janela e fila offline

**Servidor**
- `localDate` passa por `assertWithinWindow`, o mesmo 400 `foodlog/date-out-of-window` da água. Sem `localDate`, vale hoje (como no build antigo).
- `clientRequestId` fica em `SupplementLog.requestIds`, com teto `SUPPLEMENT_CHECK_REQUEST_IDS_MAX` (40). Um reenvio com o mesmo id devolve 200 sem somar dose. O `uncheck` repetido não tira dose, e um `uncheck` com id e sem registro devolve 200.
- **Build antigo:** sem corpo, tudo funciona como antes, inclusive o 404 do `uncheck` sem registro.
- Dia passado: `streakEligible` segue `isStreakEligible(logDate)`. XP, missões, `onDayChanged` e o relatório não mudaram.

**App**
- A fila única ganhou o tipo `'supplement_check'`, com `body { action: 'check' | 'uncheck', localDate, clientRequestId }`. Tem o mesmo tratamento dos outros tipos: ordem de envio, 429 com Retry-After sem gastar tentativa, recusa permanente (`supplement/not-found`, `supplement-log/not-found`, fora da janela) sai com aviso, `ownerId` impede enviar item de outra conta, e item malformado não derruba a fila.
- **Por que o uncheck também vai para a fila:** cancelar um check pendente no próprio aparelho parece mais simples, mas erra quando o check já chegou ao servidor e a resposta se perdeu. Mandar os dois, cada um com seu id, deixa o servidor decidir. Como os ids tornam tudo idempotente, o resultado é sempre o último toque.
- **Ordem:** um toque com internet vai para a fila se já houver outro toque do mesmo suplemento no mesmo dia esperando lá. Assim ele não chega antes do anterior.
- A marcação é otimista: o Meu stack soma ou tira a dose na hora (`withPendingSupplementChecks`, sem passar da meta nem de zero, ignorando o que já está em `todayRequestIds`) e mostra a nuvem, como na água. O aviso antigo "sem internet não marca" (N2.3a) saiu.

## 6. O que saiu da tela

- **Removidos:** `LegacyHistorySections.tsx`, `useHistoryData.ts`, `SupplementHeatmap.tsx` e `BlendLogItem.tsx`. Também saíram 21 chaves i18n órfãs (`history.*` exceto `loadError`, que o relatório semanal usa, `track.history.*` e `track.supplements.item_*`, além de `history.week`, que já estava sem uso) e o token `decorative.heatmapMissed`.
- **Ficam:** `HydrationBarChart` (o relatório semanal usa) e `StatCard` (a tela Eu usa).
- **O que se perde:** a **lista paginada de blends do período com o nome da receita** e a nota de cada um. Os blends continuam no Diário, dia a dia, e a parte das calorias dos blends está em Minha dieta. Se quiser a lista de volta, o lugar natural é Listas.
- **Menos pedidos:** o Progresso não chama mais `/hydration-logs/history`, `/supplement-logs/history` nem `/blend-logs`. O teste garante isso.

## 7. Desempenho

O histórico faz um **número fixo de consultas**, independente do tamanho do período, e cada coleção é lida uma vez: FoodLog (aggregate dos dias + um find para ritmo, blends e marcações), DietPlan (um find das versões), User (um findById) e SupplementLog (aggregate + um find). O teste "90 dias: o mesmo número de consultas que 7" mede todos os contadores nos dois casos e exige igualdade. A migração preguiçosa custa um aggregate e um updateOne só na primeira leitura. Na segunda, o teste confirma que não há escrita.

## 8. Decisões tomadas no caminho

1. **O card da dieta do dia no grátis usa o tipo `all_days`**, alinhado com as metas (você escolheu "Alinhar o card"). Antes, o card usava o tipo de dia do Pro e as metas não, e os dois podiam mostrar planos diferentes.
2. Pausar um suplemento conta como sair do stack: os dias pausados aparecem apagados. Reativar abre um período novo.
3. O ritmo das refeições não conta "Pulei" como refeição feita (antes contava, porque a marcação cria um registro).
4. A guarda foi estendida aos arquivos novos (`progressSeries.ts`, `supplementQueue.utils.ts`, `supplementStackHistory.service.ts`) e aos alterados. **Ficaram fora** `MeScreen.tsx` e `PendingQueueNotice.tsx`: neles só mudei um comentário e o nome de um ícone, e as medidas antigas desses arquivos são de antes do N4.
5. `SupplementCheckItem` passou a usar tokens. Isso muda um pouco a tipografia: o nome foi de 14 para 15, a linha de detalhe de 12 para 11 e a opacidade do contador de 0,5 para 0,45.

## 9. Problemas relacionados (análise pedida) e riscos

| # | Achado | Situação |
|---|---|---|
| 1 | O card da dieta e as metas do grátis usavam tipos de dia diferentes | **corrigido** (decisão 1) |
| 2 | O check sem dia: um toque feito antes da meia-noite e enviado depois caía no dia seguinte | **corrigido** (`localDate` no corpo) |
| 3 | Um reenvio do check (timeout, rede caindo na resposta) somava a dose duas vezes | **corrigido** (`clientRequestId`) |
| 4 | Suplemento removido sumia do histórico, e o heatmap antigo mostrava os dias antes de ele existir como "esquecido" | **corrigido** (histórico do stack) |
| 5 | `getDietDay` faz uma consulta por refeição (`findLastEatenOptionId`): N+1 que já existia | **aberto**. Não mexi (fora do escopo). Dieta com ~8 refeições dá ~8 consultas por abertura do dia |
| 6 | Entre o envio da fila e a releitura do stack, o Meu stack pode piscar por um instante (a lista volta ao snapshot antes do `todayRequestIds` novo chegar) | **aceito**. É visual e dura uma releitura |
| 7 | Dois aparelhos mandando o mesmo id ao mesmo tempo: a checagem do id e a gravação não são atômicas | **aceito**. Exige o mesmo UUID em dois envios simultâneos; na prática é o mesmo aparelho reenviando em série |
| 8 | `requestIds` guarda só os últimos 40 por dia: um reenvio de um toque mais antigo que isso somaria de novo | **aceito**. São 40 toques num dia num só suplemento |
| 9 | Um item do stack sem log fica com hoje: quem montou o stack há semanas e nunca marcou vê o histórico começar hoje | **decisão** (seção 4) |
| 10 | O build antigo com API nova continua funcionando, mas o toque offline dele continua sem fila (só avisa) | esperado. Resolve com a atualização do app |

## 10. Roteiro de aparelho (claro e escuro, pt-BR e en)

**Antes:** rode de novo o seed, porque o cenário agora grava o histórico do stack:
em `apps/api`, `npx tsx scripts/seed-demo-data.ts --email=<conta> --apply` (dry-run primeiro, sem `--apply`, como de costume)

1. Progresso, 30 dias: a ordem é Resumo, Calorias, Macros, Constância, Ritmo, Minha dieta, Água, Suplementos.
2. Minha dieta: rosca com 5 fatias, "Pulei" listrado e o % grande no centro.
3. Tocar uma fatia: ela cresce, a linha da legenda fica destacada e o VoiceOver/TalkBack lê o nome e o %.
4. Por refeição: as barras em degradê com %; tocar mostra "X de Y vezes".
5. Calorias dos blends: barra cheia/listrada com legenda. Numa conta sem blend, o bloco some.
6. O 3º número do Resumo é "% da dieta seguida". Numa conta sem dieta, volta a ser dias completos.
7. Água: média grande em L (em fl oz no imperial), cápsulas com a linha tracejada da meta; tocar mostra o balão, o 2º toque abre o Diário.
8. 3 meses: as cápsulas e os pontos ficam finos e não estouram a largura.
9. Suplementos: a Vitamina D começa "desde …" (12 dias atrás no seed), com os dias de antes apagados e "X de Y dias · N seguidos".
10. Conta sem stack: convite → "Gerenciar stack" abre o stack.
11. Grátis em 3 meses: as três seções aparecem com o desenho de exemplo e o cadeado, sem nenhum número real.
12. ⓘ de cada seção nova: "O que mostra", passos e ressalva.
13. Modo avião → Diário → marcar suplemento: marca na hora com a nuvem, e a fila mostra o item.
14. Desmarcar ainda offline, depois voltar a rede: o resultado final é o último toque, sem dose dobrada.
15. Reduzir Movimento ligado: os gráficos aparecem sem subir.

## 11. Arquivos

- **Shared:** `progress/progressSeries.ts` (novo) e o teste; `progressConstants.ts`, `datavizTokens.ts`, `schemas/nutrition.ts`, `schemas/supplementStack.ts`, `dates/streak.ts`, `tokens.ts`, `index.ts`, guarda.
- **API:** `services/supplementStackHistory.service.ts` (novo), `controllers/supplementStack.controller.ts`, `services/nutrition.service.ts`, `services/dietMealLog.service.ts`, `models/User.ts`, `models/SupplementLog.ts`, `demoSeed/*`, fakes; `controllers/progress.cpN42.test.ts` (novo, 16 testes).
- **Mobile:** `features/progress/HabitSections.tsx` (novo); `components/charts/{DonutChart, MeterBars, CapsuleColumns, DoseDots, SvgPatterns, useRise}` (novos, no kit); `features/diary/supplementQueue.utils.ts` (novo); fila, envio, serviço, Diário, Progresso e locales; testes `pendingLogs.cpN42.test.ts` (novo), `HistoryScreen.cpN41.test.tsx`, `progressModel.test.ts`, `chartGeometry.test.ts`, `diaryFixes.cpN23a.test.tsx` (o teste do check offline mudou de comportamento).
