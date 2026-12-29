# CP-N4.5 — Fechamento do bloco 4

Base: `14ef75e` (CP-N4.4). Nada commitado. Nenhum script rodado no banco. `eas.json` e as fontes do Android não foram tocados. A API só ganhou coisas (nada foi tirado nem mudou de formato). Nenhuma biblioteca nova. Nenhum dado de saúde vai para log ou PostHog.

## 1. Verificações

| Verificação | Resultado |
|---|---|
| Typecheck (`pnpm typecheck`: shared, API, mobile) | limpo |
| Lint (`pnpm lint`, mobile com `--max-warnings 0`) | limpo |
| Suíte shared | 606/606 |
| Suíte API | 2425/2425 (antes 2393) |
| Suíte mobile | 191 suítes, 2363/2363 (antes 2353) |
| Guarda "nada hardcoded" (`progress.guard.test.ts`) | 6/6. Agora cobre também MeScreen, PendingQueueNotice e os arquivos do loggedAt, e confere que existe uma função só para a hora do registro e uma consulta só no dia da dieta |

## 2. O que o CP fez

### T1 — Comparação na capa do relatório
- **Regra (shared):** `weeklyCoverComparison` compara os 4 números da capa com a semana anterior.
  - kcal/dia, proteína/dia e XP: diferença em %.
  - Dieta: diferença em pontos percentuais.
  - O número fica nulo quando não dá para comparar: semana anterior sem o dado, ou anterior 0 e atual acima de 0. Os dois 0 contam como "igual".
- **Tom de cada métrica:** `WEEKLY_COMPARISON_TONE` diz o que é bom. Proteína, dieta e XP subindo são "bom"; kcal é sempre neutro.
- **Gravação:** a comparação fica em `previousWeekComparison.cover`, campo novo e opcional. O campo antigo continua. Só compara com a semana anterior da **mesma** versão do gerador.
- **Versão do gerador: não subiu.** Relatório v4 gravado antes do CP ganha a comparação na leitura (`withCoverComparison`), que calcula e grava uma vez. Efeito na 1ª semana depois do deploy: a linha aparece assim que a semana anterior v4 existe, o que já vale para as 13 semanas regeradas no N4.4.
- **Grátis:** recebe a comparação, porque a capa é aberta a ele.
- **App, ao lado de cada número:**
  - linha "▲ 8% vs semana passada", "▼ 3 p.p. vs semana passada" ou "= igual à semana passada";
  - seta verde só quando sobe um número em que subir é bom; descida sempre neutra (nunca vermelha); kcal sempre neutro;
  - leitor de tela lê o número e a comparação numa frase só ("Proteína por dia: 130 gramas, subiu 8% em relação à semana passada"), e a linha visual fica escondida dele;
  - o ⓘ da capa ganhou o passo 4, que explica a conta.
- **Cores:** tokens novos `reportDeltaUpMark`, `reportDeltaUpText` e `reportDeltaNeutral`, com teste de contraste: seta ≥ 3:1 e texto ≥ 4,5:1 sobre o bloco com brilho, nos dois temas. O verde de sucesso comum não passava sobre o plum, então a seta usa o verde e o texto usa um verde bem claro.

### T2 — `loggedAt`, a hora do toque
- **Schemas:** campo ISO opcional em registro manual, alimento meu, refeição salva e água (`loggedAtSchema`). Valor ilegível é **ignorado**, sem recusar o registro.
- **Outros tipos da fila, sem campo novo:**
  - o blend já mandava `completedAt`, que passa pela mesma validação e vira `loggedAt`;
  - a marcação da dieta já tem `clientMarkedAt`;
  - o check de suplemento não tem hora.
- **Validação única:** `resolveLoggedAt` (shared). O valor só vale no **mesmo dia local** do registro, no fuso da conta, e no máximo `LOGGED_AT_CLOCK_SLACK_MINUTES` (5) no futuro. Fora disso, não é gravado.
- **Hora que vale:** `effectiveLoggedAt` é a ordem `loggedAt ?? clientMarkedAt ?? completedAt ?? createdAt`. Ela é usada em:
  - Ritmo das refeições e aderência da dieta;
  - ordem do `/nutrition/day` e da água;
  - hora mostrada no Diário.
- **Mudar o dia de um registro apaga o `loggedAt`,** porque a hora era do dia antigo.
- **App:** manda a hora no envio online e na fila, a mesma hora nos dois caminhos. Item antigo da fila, sem hora, segue sem `loggedAt`: o app não inventa hora.

### T3 — Dia da dieta numa consulta só
- `findLastEatenOptionIds` faz **um** `aggregate` (`$match` → `$sort` → `$group`/`$first`) para todas as refeições, no lugar de uma consulta por refeição.
- O `getDietDay` usa essa versão. O POST de marcação usa a de uma refeição (`findLastEatenOptionId`), que agora chama a mesma função.
- Teste de equivalência contra a regra antiga (dia, depois `updatedAt`; não conta "comi diferente" nem dia depois do pedido) e de número de consultas: 1 para 4 refeições.

### T4 — MeScreen e PendingQueueNotice
- **Medidas:**
  - as que já existiam como token (`spacing`, `fontSizes`, `borderRadius`, `sizes`, `hairline`, `touchTarget`, `textLines`) passaram a usar o token;
  - as próprias da tela foram para `ME_LAYOUT` (`screens/meScreen.layout.ts`) e `QUEUE_NOTICE` (no próprio componente).
- **Diferenças visuais: nenhuma.** Todo valor trocado é **idêntico** ao anterior. Por exemplo, `minHeight` 44 virou `sizes.touchTarget` (44), 48 virou `sizes.control` (48), `borderWidth` 1 virou `sizes.hairline` (1) e `numberOfLines` 2 virou `textLines.double` (2). As cores já vinham do tema.
- Os dois arquivos entraram na guarda.

### T5 — Testes de ponta a ponta
- **Arquivo:** `apps/api/src/services/endToEnd.cpN45.test.ts`.
- **Cenário:** o de demonstração (`generateScenario`/`applyScenario`, os serviços reais com o instante simulado), num período curto (`E2E_PERIOD_DAYS` = 21).
- **Fusos:**
  - São Paulo;
  - Nova York atravessando 8/mar (início do horário de verão);
  - Nova York atravessando 1/nov (fim do horário de verão);
  - Auckland atravessando 5/abr (fim do horário de verão de lá);
  - Kolkata (+5:30).
- **Leituras:** pelas rotas reais (Express), com o relógio no "agora" de cada fuso.
- **Invariantes conferidas em todos os dias:**
  - soma dos FoodLog == `/nutrition/day` == o dia no `/nutrition/history` == o dia no relatório;
  - água, metas e Constância iguais;
  - XP da meta == meta batida pelos registros que contam;
  - por semana: % da dieta igual no Progresso, na capa e no mapa;
  - por semana: água, suplementos, dias registrados e XP iguais no Progresso e no relatório;
  - `totalXP` == soma dos XPLog;
  - streak == dias seguidos pelos ActivityDay;
  - `loggedAt` sempre dentro do dia local do registro.
- **Edições, em São Paulo,** numa segunda às 11h, para mexer numa semana com relatório já gravado sem perder o XP pelo atraso. Tudo é reconferido depois de cada passo:
  1. registro pela fila com `loggedAt`, com reenvio idempotente, Ritmo e ordem pela hora do toque;
  2. editar a quantidade;
  3. mudar o dia;
  4. apagar;
  5. marcar e trocar a marcação;
  6. check de suplemento sem internet (desmarca e marca ontem);
  7. água pela fila.
- **Grátis (40 dias):**
  - o `/nutrition/history` corta no limite, e o pedido inteiro antes dele volta vazio e sem extras;
  - `/weekly-reports/dates` só mostra semanas dentro do limite;
  - semana anterior ao limite dá 403 sem dado;
  - seções bloqueadas não vêm nem em texto.
- **App:** `sameNumbers.cpN45.test.ts` alimenta o modelo do Progresso e o do relatório com as **mesmas** respostas e confere média de kcal e de proteína, dias registrados, metas, Constância, dias completos, % da dieta, água e suplementos.

Outros testes novos:
- `controllers/blockClose.cpN45.test.ts` (API): `loggedAt` válido, de outro dia, futuro além da folga, ausente, ilegível, reenvio e mudança de dia; ordem do dia; consulta única do dia da dieta; comparação da capa (Pro e grátis, 1ª semana, comparação antiga completada na leitura); relatório marcado para refazer; XP expirado.
- `dates/loggedAt.cpN45.test.ts` (shared).
- `utils/loggedAt.cpN45.test.ts` (app): online e fila levam a mesma hora.
- Casos novos em `WeeklyReportScreen.cpN44.test.tsx`: linha, cores, leitor de tela e ausência sem comparação.

## 3. O que os testes de ponta a ponta acharam (e o que foi corrigido)

As invariantes por dia passaram de primeira nos 5 fusos, inclusive nos dias de troca de horário. Os testes acharam o seguinte:

| # | Achado | Causa | Correção |
|---|---|---|---|
| E1 | Depois de editar um dia de semana já fechada (ex.: trocar a marcação de domingo na segunda), o relatório mostrava os números **antigos** e o Progresso os novos, por até 1 hora | A edição marca o relatório (`staleAt`), mas a leitura só refazia relatório de versão antiga. O `staleAt` esperava o job, que roda de hora em hora | A leitura também refaz o relatório marcado (`isStaleOnRead`, mesma janela de 13 semanas). A marca só é limpa se não mudou entre a leitura e a gravação. Teste no e2e e no `blockClose` |
| E2 | Na mesma semana, a **média de água** do relatório era diferente da do Progresso, e o ⓘ do relatório já dizia "a média usa os dias com água registrada" | O relatório mostrava `avgDailyMl` (total ÷ 7); o Progresso usa `hydrationSeries` (média dos dias com água) | `waterOf` (app) usa o mesmo `hydrationSeries` sobre os dias do relatório. A API continua mandando `avgDailyMl` para os builds antigos |
| E3 | Desmarcar um suplemento quebrava no banco em memória | O fake devolvia objeto puro no `findOne` sem `.lean()` | Só no fake: devolve um documento com `save`/`deleteOne`. Código de produção intacto |
| E4 | O XP da semana no teste não batia | Era o **teste**: o XP de blend guarda o id no `logDate` (`AAAA-MM-DD_<id>`) | Teste conta pelo dia, como o gerador |

Corrigidos no caminho, pela análise pedida:
- **XP da capa após o TTL:** num relatório regerado depois do TTL do XPLog, a capa caía para 0 XP enquanto a seção mantinha o gravado. Agora os dois ficam com o gravado.
- **Blend feito sem internet:** ganhava a hora do envio no Ritmo. Agora usa o `completedAt` validado.
- **Registro movido de dia:** mantinha a hora do dia antigo. Agora ela sai.
- **Instante da marcação:** a aderência e o Ritmo tinham duas cópias da regra "qual instante vale". Agora é uma só (`effectiveLoggedAt`), e a guarda confere.
- **Formato no banco:** a comparação da capa tem formato fixo no Mongoose (não `Mixed`).

## 4. Decisões tomadas no caminho

1. **Versão do gerador não sobe:** a comparação é completada na leitura (seção 2, T1).
2. **Dieta sem %, sem comparação:** quando a capa mostra "dias completos" no lugar da %, o número não compara. Comparar "dias completos" pediria uma regra que o prompt não definiu.
3. **Proteína da capa:** compara a média **por dia registrado** (o número que a capa mostra), não a `avgProteinPerDay` antiga, que divide por 7.
4. **Desfazer do Diário:** só existe no app. O DELETE só sai depois da janela, então para o servidor "apagar e desfazer" é não mudar nada. O e2e confere as invariantes antes e depois do apagar de verdade.
5. **Folga do relógio:** `LOGGED_AT_CLOCK_SLACK_MINUTES` é a mesma folga do `completedAt` do blend (5 min).

## 5. Fechamento do bloco 4

**Pronto:**

| CP | Entrega |
|---|---|
| N4.0 | Dados de demonstração pelos serviços reais (90 dias, dieta v1/v2, stack, relatórios), com conferência prévia, backup e `--clean` |
| N4.1 | Progresso redesenhado (Resumo, Calorias, Macros, Constância, Ritmo), kit visual, Diário antigo só leitura, limite do grátis e janela de escrita no servidor |
| N4.2 | Minha dieta (aderência e blends), Água e Suplementos, histórico do stack, check de suplemento sem internet |
| N4.4 | Relatório semanal no redesign: capa com frase, nutrição empilhada, mapa da dieta, melhor dia, corte do grátis no servidor, regerar na leitura, job só para contas ativas, cache offline |
| N4.5 | Comparação na capa, `loggedAt`, dia da dieta numa consulta, MeScreen/PendingQueueNotice sem números soltos, testes de ponta a ponta em 5 fusos, relatório refeito na leitura quando marcado e média de água igual à do Progresso |

**Adiado (achado → destino):**

| Achado | Origem | Destino |
|---|---|---|
| Fontes do Android registradas com outro nome (`Syne_800ExtraBold` × `Syne`): o sistema pode estar usando a fonte padrão (P4) | N4.1 | CP próprio das fontes do Android (fora deste CP por ordem do prompt) |
| `onlineManager` do React Query não ligado ao NetInfo: sem rede, as buscas falham em vez de esperar (P5) | N4.1 | CP de rede |
| Copiar um dia grava a hora da cópia, e cópia para hoje entra no Ritmo como refeição agora (P6) | N4.1 | CP do Ritmo: marcar a origem "cópia" e excluir do Ritmo (o `loggedAt` não resolve, porque não há toque) |
| Fuso não gravado por registro: quem viaja vê refeições antigas deslocadas no Ritmo (P7) | N4.1 | CP de viagem/fuso: gravar o fuso no registro |
| Fuso do aparelho ≠ fuso da conta no dia da borda (P8) | N4.1 | Sem ação. O app já trata o 403 |
| Apagar no último instante da janela vira o erro genérico (P9) | N4.1 | CP de mensagens: texto próprio para `foodLog/date-out-of-window` no apagar e no editar |
| Notificação semanal reserva o `NotificationLog` antes de enviar; se o envio falhar, a semana fica sem aviso | N4.4 | CP de notificações: reserva → envia → confirma |
| Checagem de atividade do job (até 5 `exists` por conta) | N4.4 | Quando a base crescer: campo `lastActiveAt` no usuário |
| Job roda em cada instância da API | N4.4 | CP de infraestrutura: trava distribuída ou instância única de jobs |
| Escrita numa rota GET (`ensureStackAddedAt`; agora também a comparação e o relatório marcado) | N4.4/N4.5 | Aceito: é idempotente e casa só com o estado lido. Rever junto com o item acima |
| Deslizar com `PanResponder` dentro da `ScrollView` | N4.4 | Roteiro de aparelho (passo 9); se falhar, CP de gestos |
| Peças do redesign do relatório como `Mixed` no Mongoose | N4.4 | Aceito: o teste de contrato cobre a saída. A comparação nova já tem formato fixo |
| Build antigo do grátis mostra seções zeradas atrás do borrão antigo | N4.4 | Some com a atualização do app |
| Build antigo mostra a média de água ÷ 7 no relatório | N4.5 | Some com a atualização do app (a API não mudou o campo) |
| Missões não recebem `now` (seed e testes marcam missão só hoje) | N4.0 | CP de missões, se o seed precisar de missões no passado |
| Shim `vendor/hermes-compiler` sem uso | antes do bloco | CP de limpeza pré-lançamento |

## 6. Riscos

- **Leitura mais lenta uma vez:** o 1º GET de um relatório marcado refaz a semana (as mesmas consultas do job). Isso acontece só depois de uma edição numa semana fechada e só nas últimas 13 semanas.
- **Hora do toque descartada:** aparelho com o relógio muito errado (mais de 5 min adiantado, ou registro com a hora de outro dia) perde o `loggedAt`, sem erro. O registro vale normalmente, com a hora do envio, que é o comportamento de antes.
- **Primeira semana sem linha:** a comparação aparece só quando a semana anterior tem relatório v4. Uma conta nova não vê a linha na primeira semana, o que é esperado.
- **Cores:** a seta usa o verde de sucesso, e o texto ao lado dela é um verde bem claro, por contraste. Vale olhar no aparelho se a diferença entre os dois incomoda.

## 7. Roteiro no aparelho (claro e escuro, pt-BR e en)

0. Rodar de novo o seed de demonstração no banco `test` (dry-run e depois `--apply`), que agora grava a hora do toque.
1. Relatório da semana mais recente: cada número da capa tem a linha "vs semana passada".
2. Proteína/dieta/XP subindo: seta verde. Descendo: seta e texto neutros (nunca vermelhos). kcal: sempre neutro. Dieta em "p.p." / "pts".
3. VoiceOver/TalkBack num bloco da capa: lê o número e a comparação numa frase só.
4. Semana mais antiga: sem linha de comparação.
5. Conta grátis: a capa mostra a comparação.
6. Modo avião: registrar um lanche às 16h; voltar a rede às 18h: no Diário e no Ritmo, o lanche fica às 16h.
7. Modo avião: registrar água; ao voltar, a lista de água do dia fica na ordem em que você bebeu.
8. Segunda de manhã: editar um registro de domingo e abrir o relatório da semana passada: o número já mudou.
9. No relatório, deslizar na diagonal não troca de semana sem querer.
10. Relatório × Progresso da mesma semana: a média de água é a mesma nos dois.
11. Aba Eu: nada mudou visualmente (foto, plano, nível, interruptores, botões, versão).
12. Aviso "Aguardando envio" da fila: igual ao de antes, com a folha abrindo até 70% da tela.
13. Dia da dieta com várias refeições: o toque marca a última opção comida de cada uma.
14. Texto maior: a linha "vs semana passada" quebra em até 2 linhas sem estourar o bloco.

## 8. Arquivos

**Novos:**
- shared:
  - `dates/loggedAt.ts`
  - `dates/loggedAt.cpN45.test.ts`
- API:
  - `services/endToEnd.cpN45.test.ts`
  - `controllers/blockClose.cpN45.test.ts`
- mobile:
  - `utils/loggedAt.utils.ts`
  - `utils/loggedAt.cpN45.test.ts`
  - `screens/meScreen.layout.ts`
  - `features/weeklyReport/sameNumbers.cpN45.test.ts`

**Alterados:**
- shared:
  - `schemas/nutrition.ts`, `schemas/hydration.ts`, `schemas/dietMarking.ts`, `schemas/weeklyReport.ts`
  - `dates/index.ts`
  - `progress/progressRules.ts`, `diet/dietAdherence.ts`
  - `weeklyReport/weeklyReportConstants.ts`, `weeklyReport/weeklyReportRules.ts` (e teste)
  - `datavizTokens.ts` (e teste)
  - `progress/progress.guard.test.ts`
- API:
  - models: `FoodLog`, `HydrationLog`, `WeeklyReport`
  - serviços:
    - `foodLog`, `userFoodLog`, `savedMeal`, `blendFoodLog`, `hydration`, `nutrition`
    - `dietMealLog`
    - `weeklyReportStore`, `weeklyReportGenerator`
    - `demoSeed/generateScenario` (`periodDays`), `demoSeed/applyScenario` (envia `loggedAt`)
  - controllers: `blendLog`, `hydration`, `weeklyReport`
  - fakes: `nutritionTestFakes`
  - testes de contrato da água: `guarantees.cpN15`, `hydration.nutrition.cpN13`
- mobile:
  - `WeeklyReportSections.tsx`, `weeklyReportModel.ts`, `weeklyReportInfo.tsx`
  - `locales/pt-BR.json`, `locales/en.json`
  - `MeScreen.tsx`, `PendingQueueNotice.tsx`
  - `offlineSubmit.utils.ts`, `reconnectSync.utils.ts`, `services/hydration.service.ts`, `dietLogActions.ts`
  - `diaryDay.utils.ts`, `DiaryWaterEntries.tsx`
  - testes: `WeeklyReportScreen.cpN44.test.tsx`, `pendingLogs.cpN23.test.ts`
