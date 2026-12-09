# CP-N1.5 — Fim do "blend antigo", histórico de suplementos preservado e testes de garantia

Base: `4e5fe87` (CP-N1.4c). Sem commit. Sem script. Sem biblioteca nova. Nenhuma mudança de formato de resposta nem de tela.

## 1. Pontos de legado removidos

Linhas da base `4e5fe87`. O que entrou no lugar: as consultas filtram pelo `localDate` gravado, sem ramo por `createdAt`.

| Arquivo (base) | O que era | Agora |
|---|---|---|
| `services/dayEffects.service.ts:34–37, 105–121` | `hasEligibleRecordOn` procurava `BlendLog` com `localDate: null` e `createdAt` no dia local | Um dia é ativo só por FoodLog/HydrationLog (`localDate`) e SupplementLog (`logDate`). O blend entra pelo FoodLog dele. A função perdeu o parâmetro `timeZone` (`dayEffects.service.ts:102`) |
| `services/weeklyReportGenerator.service.ts:12, 179–207, 366` | `blendLocalDate()` usava o `createdAt` no fuso quando faltava `localDate`; `findWeekBlends` tinha `$or` com `localDate: null` + `createdAt` | `findWeekBlends` só por `localDate` no intervalo (`:184`); `blendDaysInWeek` pelo `localDate` |
| `services/blendFoodLog.service.ts:236–266` (DELETE) | Dia do blend sem `localDate` = `createdAt` no fuso | Dias = `localDate` do FoodLog ligado + `localDate` do blend. Blend sem `localDate` devolve `localDates: []` (`:243`). O parâmetro `timezone` saiu |
| `services/blendFoodLog.service.ts:270–302` (`ensureFoodLogForBlend`) | Blend sem `localDate` virava FoodLog no dia do `createdAt`, refeição `other`, id `blend-<id>` | Blend sem `localDate` → `{ created: false }`, sem gravar nada (`:276`) |
| `controllers/blendLog.controller.ts:516–533` (GET `/blend-logs/today`) | `$or` com o ramo por `createdAt` | Só `localDate = hoje` no fuso da conta |
| `controllers/blendLog.controller.ts:133–154, 600–648` (GET `/blend-logs/history`) | Filtro por `createdAt` (`buildLocalDayUtcRange`) e agrupamento por `$dateToString` do `createdAt` | Filtro e agrupamento pelo `localDate` gravado (`:570`). O app manda `from`/`to` como o dia local à meia-noite UTC, a mesma regra dos históricos de água e de suplementos. Lista ordenada por `localDate` e depois `createdAt`. Mesmo formato. `buildLocalDayUtcRange` foi apagada (ficou sem uso) |
| `models/BlendLog.ts` | Só os índices `(userId, createdAt)` e `(userId, clientRequestId)` | Novo índice `(userId, localDate, createdAt)` (`:130`). Ele serve as consultas por `(userId, localDate)` e também a ordenação do histórico. O Mongoose cria o índice quando a API sobe (`autoIndex` padrão) |

**DELETE de blend sem `localDate`:** esse blend não tem FoodLog nem dia gravado, então não conta para dia nenhum: `dayEffects` já o ignora. Apagá-lo não muda dia nenhum, e por isso o controller não chama `onDayChanged` quando `localDates` vem vazio (`blendLog.controller.ts:460`). O XP do blend não é tirado (`revokeBlendXPSafely` já ignorava blend sem dia). Exceção: se o job de conciliação do N1.2 chegou a criar um FoodLog para um blend antigo nas 48 h antes do deploy, esse FoodLog é apagado junto. O dia dele entra em `localDates` pelo caminho normal (sem ramo legado).

**Fica como está:** `scripts/backfill-activity-days.ts` e a lógica dele (`services/activityBackfill.service.ts`) ainda têm o ramo `localDate: null`. O script é de uma execução só e já rodou.

Testes do ramo legado que mudaram:

- `blendLog.diary.cpN12.test.ts`: a conciliação agora usa blends com `localDate` (o caso "blend antigo vira FoodLog no dia do `createdAt`" saiu). Entrou o caso "blend sem `localDate` é ignorado".
- `dayEffects.cpN14a.test.ts`: "blend antigo conta pelo `createdAt`" virou "não deixa o dia ativo". `/today` em SP e Auckland não conta mais o blend sem `localDate`.
- `weeklyReport.cpN14c.test.ts`: o blend sem `localDate` (que seria o destaque) fica de fora do relatório.
- `nutritionTestFakes.ts`: o `aggregate` do BlendLog agora entende o `$match + $facet` do histórico de blends.

## 2. Efeito nas contas de teste

Só existem dados de teste. Nos blends gravados antes do CP-N1.2 (sem `localDate`):

- **Somem** de `/blend-logs/today`, de `/blend-logs/history` (lista, resumo e `dailyBreakdown`) e do relatório semanal quando ele for gerado ou refeito (`blendCount`, `highlightRecipe`, `blendDaysInWeek`).
- **Não mudam:** `currentStreak`, `longestStreak`, `totalXP`, `blendCount` da conta e os XPLog já gravados. Ler nunca mexe na conta (há teste para isso).
- **ActivityDay criado pelo script** num dia que só tinha blend antigo: continua no banco e segura o streak. Ele só some se aquele dia exato for recalculado, ou seja, se alguém registrar ou apagar algo naquele dia, dentro da janela de 30 dias. Aí o dia deixa de ser ativo, e o streak recalculado pode cair.
- **Blend antigo com FoodLog** (conciliado nas 48 h antes do deploy do N1.2): o FoodLog continua no diário e no `/nutrition`, mas o BlendLog não aparece mais no histórico de blends. Nas contas de teste os dois números podem divergir para esses poucos blends.
- Relatórios já gravados não são refeitos (fora do escopo). Um relatório só muda se a semana for marcada como desatualizada por um registro novo.

## 3. Suplemento removido mantém o histórico

`DELETE /supplement-stack/:id` (`supplementStack.controller.ts:512`) só faz o `$pull` do stack. Não apaga nenhum SupplementLog e chama `onTodayChangedSafely` (hoje como dia elegível, como o PUT). A busca dos dias tocados na janela saiu: nenhum dia deixa de ser ativo por causa da remoção. A exclusão de conta continua apagando tudo (`user.controller.ts`, `SupplementLogModel.deleteMany({ userId }, { session })`).

Onde se lê SupplementLog esperando o suplemento no stack atual:

| Lugar | Antes | Agora |
|---|---|---|
| Relatório (`aggregateSupplements`) | Só os ativos do stack; o registro do removido era ignorado | **Tratado.** Planejado no dia = ativos do stack + cada suplemento fora do stack com registro (com snapshot) **naquele dia**, pela dose do snapshot. `bySupplementName` inclui o removido (nome do snapshot). `top`/`bottomSupplement` só entre os ativos. A adesão nunca passa de 1. Semana só com o removido: o relatório sai com a adesão real, não zerado |
| `/nutrition/day` → `supplements.planned` | Só o stack ativo; o removido tomado hoje fazia `taken > planned` | **Tratado.** Mesma regra: o removido entra no planejado só nos dias em que tem registro (`nutrition.service.ts:81`) |
| `/nutrition/history` → `supplementsTaken` | Soma todos os registros do dia | Sem mudança (não depende do stack) |
| `/supplement-logs/history` | Já reconstruía o removido pelo snapshot | Sem mudança. **Diferença de regra, para você decidir:** ali o removido entra no denominador do **período inteiro**, e não só nos dias em que tem registro, como no relatório |
| `GET /supplement-stack` (hoje) | Só itera o stack | Sem mudança: o registro órfão é ignorado, sem erro |
| Meta de suplementos do XP (`dayGoals.isSupplementStackComplete`) | Só os ativos | Sem mudança: o removido não entra na meta de hoje |
| Dias ativos (`dayEffects`) | Qualquer SupplementLog elegível | Sem mudança: o removido continua deixando o dia ativo |
| Lembrete de suplemento (`notifications.jobs`) | Só os ativos | Sem mudança |

Registro antigo sem `snapshotDosage` de um suplemento fora do stack: sem a meta não dá para saber a dose do dia, então ele fica fora do planejado e da adesão, como `/supplement-logs/history` já fazia. Ele continua no `taken` e nos dias ativos.

## 4. Meta 0

Agora uma função só decide "meta de calorias batida": `nutrition.service.calorieGoalFor` (`:53`). Ela usa a faixa do goal do dia e **meta 0 nunca conta**. Usam essa função:

- `getDay` (`calorieGoal.hit`);
- `getHistory` (o `hit` de cada dia e `summary.goalHitDays`);
- `getEligibleDayTotals` (XP);
- o relatório, que lê o `hit` do histórico, sem guarda própria.

Antes, só o XP e o relatório tinham a guarda, e o `/nutrition` (dia e histórico) dava "batida" com meta 0 e 0 kcal. Um teste confere que a faixa só é calculada nessa função.

## 5. O que os testes de garantia cobrem

Arquivo: `apps/api/src/services/guarantees.cpN15.test.ts`, com 35 testes. Eles usam o servidor Express real, os serviços reais e o banco em memória.

**Soma (propriedade).** Um gerador `mulberry32` feito à mão gera 10 contas (sementes fixas). Cada conta tem fuso, goal e metas sorteados (inclusive meta 0) e cobre a semana fechada mais a semana atual. Os registros são:

- comida manual pela API (1–3 itens, 1 casa decimal);
- blends pela API, com as 4 porções;
- "Pulei" (gravado direto no banco: a API ainda não grava);
- água pela API;
- suplementos, inclusive de um suplemento fora do stack;
- meta própria em alguns dias;
- comida "mirada" na faixa da meta, para haver dias com meta batida.

Para cada conta, os testes conferem que:

- soma dos itens do FoodLog do dia (sem `skipped`) == `totals` do `/nutrition/day`; os registros do dia, a água e os suplementos também batem;
- `/nutrition/day` == o dia no `/nutrition/history` (totais, meta, `calorieGoal.hit`, água, suplementos, `logCount`); a soma dos dias == `summary` (totais, `goalHitDays`, `loggedDays`, água);
- `/nutrition/targets` == a meta do `/nutrition/day`;
- relatório de cada semana tocada == histórico da semana: proteína média, dias com meta de proteína, dias com meta de calorias, dias registrados, média de calorias, água por dia, água total, dias com meta de água, `blendCount`, `blendDaysInWeek`, `activeDaysInWeek`; a adesão fica em [0, 1];
- dias ativos e streak == o que os registros elegíveis dizem (`computeStreak`);
- "meta de calorias batida" é a mesma no XP (`getEligibleDayTotals`, com todos os registros elegíveis), no `/nutrition` (dia e histórico) e no relatório.

Um teste final confere que as sementes exercitaram de fato: ≥ 3 fusos, dias com meta batida, meta 0, "Pulei", porção parcial, suplemento removido e água. Um teste de mutação manual (tirar a guarda de meta 0) foi pego.

**Fuso (fixtures).**

- 23:59:59 e 00:00:00 locais em SP, NY, Auckland, Kolkata e UTC, com comida, blend sem `localDate` e água sem `localDate`. Os registros caem em domingo e segunda (semanas diferentes), e o streak dá 2.
- Nova York em 8/mar/2026 (dia de 23 h) e 1/nov/2026 (dia de 25 h): primeiro segundo, 05:00 e último segundo no mesmo dia; 00:00 do dia seguinte no seguinte.
- Viagem SP → NY com o fuso da conta mudando no meio: segunda 21:30 em NY, que já é terça em SP, fica na segunda.
- Janela de 30 dias, nos 5 fusos: 30 dias atrás é aceito (comida, água e blend) e não conta para o streak; 31 dias atrás é recusado (`foodLog/date-out-of-window` e 400 na água e no blend).
- Em todos os casos, diário, `/nutrition`, histórico, streak e relatório concordam.

**Contrato.** As respostas reais passam pelos schemas do shared:

- `/nutrition/day` → `nutritionDaySchema`;
- `/nutrition/history` → `nutritionHistorySchema`;
- `/nutrition/targets` → `nutritionTargetsSchema`;
- `POST /food-logs` → `foodLogSchema`.

**Tarefas 1–3:**

- `/blend-logs/history` pelo dia gravado (SP e Auckland, mesmo formato);
- DELETE de blend sem `localDate` sem recálculo;
- os dados antigos somem sem mexer na conta;
- uma varredura confirma que nenhum leitor de BlendLog tem `localDate: null`, `$dateToString` ou filtro por `createdAt`;
- remover um suplemento mantém registros, dias ativos e XP, e o dia, o histórico, o relatório e `/supplement-logs/history` continuam mostrando o suplemento;
- meta 0 não bate em `Muscle` nem em `WeightLoss`.

## 6. Sem schema no shared

Estes contratos foram travados nos testes pelas chaves da resposta, ou pelo schema do Mongoose no caso do relatório:

- resposta do `POST /blend-logs` (`log`, `currentStreak`, `longestStreak`, `blendCount`, `xpAwarded`, `leveledUp`, `newLevel`, `totalBlends`);
- resposta do `POST /hydration-logs` (`log{id, amountMl, createdAt}`, `totalMl`, `goalMl`, `xpAwarded`, `leveledUp`, `newLevel`);
- relatório semanal (`WeeklyReportData` é só interface TypeScript; o teste valida com o `WeeklyReportModel`);
- `GET /blend-logs/today`, `GET /blend-logs/history` e `GET /supplement-logs/history`.

## 7. Verificação

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, API, mobile) | limpo |
| `pnpm lint` (shared, API, mobile) | limpo |
| suíte do shared | 211/211 |
| suíte da API | 2033/2033 (eram 1997; +35 do arquivo novo e +1 no teste do N1.2) |
| suíte do mobile | 1444/1444 (102 suítes) |

Nenhum dado de registro, meta ou saúde entrou em logs nem no PostHog: os testes novos falham se o nome secreto dos registros aparecer em qualquer log.

## 8. Checklist do marco M1 (build com a interface atual)

Para conferir no aparelho, com a API deste CP no ar:

1. **Hoje / blend:** fazer um blend de ½ porção. Ele aparece no diário com a metade dos macros e em "blends de hoje" com os valores da receita. O blendCount sobe 1.
2. **Blend pela fila:** em modo avião, fazer um blend perto da meia-noite e reconectar depois dela. O blend fica no dia em que terminou, no diário e no histórico de blends.
3. **Histórico de blends (7/30 dias):** os dias batem com o diário. Os blends antigos de teste não aparecem mais (esperado).
4. **Apagar blend:** some do diário e do histórico de blends, e o streak se ajusta se era o único registro do dia.
5. **Comida atrasada:** registrar comida de 30 dias atrás (aceita) e tentar 31 (recusada). A atrasada aparece no diário e no histórico, mas não mexe no streak.
6. **Água:** registrar e conferir o total do dia igual no card de água e no histórico.
7. **Suplementos:** marcar um suplemento, removê-lo da lista e conferir que o dia continua ativo, que o XP de suplementos de hoje fica (o stack que sobrou está completo) e que o histórico de suplementos ainda mostra o dia.
8. **Meta de calorias:** numa conta `WeightLoss`, ficar entre 90–100% dá meta batida (XP); passar de 100% não dá. Numa conta sem meta (0), nada conta como batido.
9. **Streak:** registrar algo hoje, conferir o número e, no dia seguinte antes do meio-dia, conferir que ainda vale.
10. **Fuso:** trocar o fuso do aparelho (ex.: SP → NY) e registrar. O registro fica no dia local novo, sem duplicar nem sumir.
11. **Relatório semanal (segunda):** os números batem com o histórico da semana anterior (proteína média, dias de meta, água). Os blends antigos de teste não entram.

## 9. Pontos para você decidir

- **Regra do removido no `/supplement-logs/history`** (seção 3): no período inteiro, contra só nos dias com registro no relatório e no `/nutrition/day`. Alinhar é mudar números naquela tela; não mudei.
- **ActivityDay de dias só com blend antigo** (seção 2): continua até aquele dia ser recalculado. Sem script, como você decidiu.
