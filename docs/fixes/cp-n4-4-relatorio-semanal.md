# CP-N4.4 — Relatório semanal no redesign aprovado

Base: `63ca5eb` (CP-N4.2). Nada commitado. Nenhum script rodado no banco. `eas.json` intocado. O card de compartilhar (bloco 8) não foi redesenhado: a tela só passa a ele os mesmos dados de antes.

## 1. Resultado das verificações

| Verificação | Resultado |
|---|---|
| Typecheck (shared, API, mobile: `pnpm typecheck`) | limpo |
| Lint (`pnpm lint`, `--max-warnings 0` no mobile) | limpo |
| Suíte shared | 590/590 |
| Suíte API | 2393/2393 |
| Suíte mobile | 189 suítes, 2353/2353 |
| Guarda "nada hardcoded" (`progress.guard.test.ts`) | 5/5, agora cobrindo também os arquivos novos e alterados do relatório |

## 2. Regras

### Frase da capa (decisão 1)

Ninguém escreve a frase na hora, nem uma IA: o servidor escolhe uma **chave** pela primeira regra que casa, e o app escreve o texto (en/pt-BR) a partir dela. As regras ficam em `WEEKLY_HEADLINE_KEYS` (que também guarda a prioridade) e `WEEKLY_HEADLINE_THRESHOLDS`, e os textos em `weeklyHeadlines.ts` (shared).

| Prioridade | Chave | Quando |
|---|---|---|
| 1 | `noLogs` | nenhum dia com registro (comida, água ou suplemento) |
| 2 | `roundWeek` | ≥ 5 dias completos (nível 4 da Constância) |
| 3 | `dietStrong` | ≥ 90% da dieta seguida |
| 4 | `steadyProteinClose` | ≥ 6 dias registrados e proteína entre 80% e 100% da meta |
| 5 | `steadyProteinHit` | ≥ 6 dias registrados e ≥ 5 dias com a meta de proteína |
| 6 | `waterWeekendMissing` | ≥ 5 dias com a meta de água e nada no fim de semana |
| 7 | `waterStrong` | ≥ 5 dias com a meta de água |
| 8 | `weekendMissing` | ≥ 4 dias úteis registrados e nada no fim de semana |
| 9 | `steady` | ≥ 6 dias registrados |
| 10 | `supplementsStrong` | ≥ 90% das doses do stack |
| 11 | `caloriesInRange` | ≥ 4 dias com a meta de calorias |
| 12 | `started` | o resto (sempre casa) |

O teste (`weeklyReportRules.test.ts`) garante para todos os textos, nas duas línguas:
- ≤ 64 caracteres;
- sem "!" e sem travessão;
- sem placeholder sobrando;
- sem palavra de peso nem de "pouco".

Nenhuma regra comemora caloria baixa: "na meta" e "dia completo" já exigem o piso (`calorieGoalFor`).

**Frase do grátis.** A frase não pode revelar uma seção bloqueada. Por isso `weeklyFreeHeadline` roda a mesma lista pulando `waterWeekendMissing`, `waterStrong` e `supplementsStrong` (`WEEKLY_HEADLINE_FREE_SKIPPED`), e cai na próxima regra que casa (por exemplo `weekendMissing`, `steady` ou `started`).
- O gerador grava as duas: `cover.headline` (Pro) e `cover.freeHeadline` (grátis).
- O controller escolhe pelo plano de quem **lê**, não pelo plano da geração. Assim virar Pro, ou deixar de ser, não pede regerar.
- `freeHeadline` nunca sai na resposta.
- Num relatório antigo sem `freeHeadline`, se a frase guardada for uma das puladas, o grátis recebe `started` com os dias registrados.

### Melhor dia (decisão 2)

- **Metas que contam:**
  - dieta inteira (todas as refeições planejadas seguidas);
  - calorias na meta (`calorieGoal.hit`, com o piso);
  - proteína ≥ meta;
  - água ≥ meta.
- **Desempate:** primeiro a % da dieta do dia, depois a proteína, depois o dia mais cedo.
- Se nenhum dia bate meta nenhuma, `bestDayByGoals: null` e a seção some.
- O motivo vem **estruturado** (`reason.meals | calorieInRange | proteinG | waterMl`), e o app escreve "3 de 3 refeições da dieta, calorias na meta e 150 g de proteína".

### Nutrição por dia (barra empilhada)

- **Altura da barra:** as calorias **registradas** no dia. Um registro rápido só com kcal (permitido desde o N2.2) agora aparece com a altura certa. Antes ele ficava invisível ou minúsculo.
- **Divisão:**
  - proteína, carboidrato e gordura dividem a barra pelas kcal deles (g × 4/4/9);
  - o que sobra vira o bloco neutro **"sem macros"**, com o token `noMacros` do kit, entrada na legenda e "Sem macros: N kcal" no leitor de tela.
- **Macros acima do total:** se os macros somam mais que as kcal registradas, os três encolhem na mesma proporção para caber no total, e o bloco "sem macros" fica em zero.
- **Sem kcal registrada:** se o dia não tem kcal registrada mas tem macros, a altura é a soma dos macros.
- **Onde fica:** a regra está em `stackedPartsOf` (`weeklyReportModel.ts`), com testes para quatro casos: dia só com kcal, dia só com macros, dia misto e macros maiores que o total.

### Mapa da dieta

Os mesmos dados da aderência do Progresso (`progressExtrasBetween`): versão da dieta vigente no dia, tipo de dia e `all_days` para o grátis.

- **Linhas:** a união das refeições planejadas na semana, com o nome e o horário da versão mais recente, em ordem de horário.
- **Célula de cada dia:**
  - `eaten`;
  - `partial` (com `fraction`);
  - `deviated`;
  - `skipped`;
  - `unmarked`;
  - `notPlanned`: a refeição não vale para aquele tipo de dia;
  - `noDiet`: sem dieta naquele dia, ou dia futuro.
- O `%` da semana é o `followedPercent` da aderência, o mesmo número do Progresso.

### Constantes e regras compartilhadas

As constantes novas ficam em `packages/shared/src/weeklyReport/weeklyReportConstants.ts`:
- `WEEKLY_HEADLINE_FREE_SKIPPED`;
- `WEEKLY_REPORT_ACTIVE_WITHIN_DAYS = 90`.

As medidas e cores ficam em `datavizTokens.ts`: `dataviz.report` e as cores `report*`/`map*`/`ring*`/`noMacros`. O contraste é testado nos dois temas. O `noMacros` tem 3:1 sobre o card e um passo de luminosidade em relação aos três macros.

Para não duplicar regra, `progressSeries.ts` passou a exportar `dietMarksByMeal` e `isDietMealDueToday`, que o mapa reaproveita.

## 3. Contrato (só aditivo)

`generatorVersion` foi de 2 para **4**. A 3 foi o redesign. A 4 só acrescenta `cover.freeHeadline`, que fica guardado e não sai na resposta. Todos os campos novos são opcionais no schema de resposta (`weeklyReportResponseSchema`), e todos os campos antigos continuam:

```
data.days?[7]            { localDate, logged, calories, protein, carbs, fat,
                           targets { calories, protein, hydrationMl? },
                           calorieGoalHit, hydrationMl?, completenessLevel?,
                           diet? { planned, followed } }
data.cover?              { headline { key, params }, loggedDays, avgCalories|null,
                           avgProtein|null, dietFollowedPercent|null, completeDays, xpEarned }
data.dietMap?|null       { meals[{ id, name, time }], cells[meal][day] { status, fraction? },
                           adherence { planned, followed, eaten, partial, deviated,
                                       skipped, unmarked, followedPercent } }
data.bestDayByGoals?|null{ localDate, goalsHit, reason }
data.supplementItems?    { stackSize, items[{ supplementId, name, taken, partial, eligible }] }
data.blendCaloriesShare? number|null
lockedSections?          string[]   (só no grátis)
```

- Um status de célula desconhecido vira `noDiet` (`.catch`), para um app antigo não quebrar.
- `GET /weekly-reports/dates` ganhou schema próprio (`weeklyReportDatesSchema`).
- O teste de contrato da API (`weeklyReport.cpN44.test.ts`) valida as respostas Pro e grátis com o schema do shared.

## 4. Regerar na leitura (decisão 3)

- **Quais:** um relatório das últimas **13** semanas (`WEEKLY_REPORT_REGENERATE_ON_READ_WEEKS`; a mais antiga é a semana de hoje − 12) com `generatorVersion < 4` é refeito quando alguém o lê. Vale para `latest` e para "por semana".
- **Sem duplicar:** grava com `match { generatorVersion: { $ne: 4 } }`. Duas leituras ao mesmo tempo não regravam duas vezes, e a segunda leitura não refaz nada.
- **O que fica:**
  - o **retrato da geração**: nível, streak e "subiu de nível" de quando foi gerado;
  - o `staleAt`;
  - não sai notificação.
- **Se falhar:** registra `background/task-failed`, sem dado de saúde, e entrega o relatório guardado.
- **Mais antigo que 13 semanas:** fica como está, e o app mostra só o que ele tem: capa sem frase e sem anel, sem as seções novas.

As funções de guardar e regerar saíram do job para `services/weeklyReportStore.service.ts`, para o controller usar sem depender do job.

## 5. Job e notificações (decisões 4 e 5)

- **Para quem:**
  - o job gera para grátis e Pro, mas **só para contas com atividade** nos últimos `WEEKLY_REPORT_ACTIVE_WITHIN_DAYS` (90) dias;
  - "atividade" quer dizer um `ActivityDay` ou qualquer registro (comida, blend, água ou suplemento) com data local ≥ hoje − 90, no fuso da conta;
  - quem não tem atividade nesse prazo não recebe relatório nem notificação. A checagem (`hasRecentActivity`, em `weeklyReportStore.service.ts`) usa `exists` e para no primeiro achado;
  - o job grava `isProAtGeneration`;
  - conta criada depois do fim da semana não ganha relatório daquela semana;
  - um fuso inválido não derruba os outros.
- **Notificação "Relatório pronto":**
  - **Pro:** a regra de antes.
  - **Grátis:** só com ≥ 1 dia registrado (`WEEKLY_REPORT_FREE_NOTIFY_MIN_LOGGED_DAYS`), com um texto próprio que não cita nada bloqueado: "Seu resumo da semana chegou: N de 7 dias registrados. Toque para ver."
- **Uma por semana:** a reserva no `NotificationLog` continua valendo, e regerar (staleAt ou leitura) nunca notifica.
- **Falha no envio:** se o envio quebra, a regeneração dos relatórios marcados `staleAt` roda mesmo assim (`dispatch` em try/catch).

## 6. Grátis (decisão 4)

- **O servidor corta na serialização:**
  - sem `dietMap`, `bestDayByGoals` e `supplementItems`;
  - em `days[]`: sem água, dieta e nível;
  - água, suplementos e gamificação vão **zerados**, com o mesmo formato. É de propósito: o app antigo lê esses campos como obrigatórios, e o zero evita a quebra sem mandar o número real;
  - `lockedSections` lista o que está bloqueado.
- **O que o grátis vê:** a capa e a Nutrição por dia. O resto aparece com `LockedOverlay` sobre um desenho de **exemplo** (`WEEKLY_REPORT_EXAMPLE`, com nomes genéricos) e o convite Pro (`openPaywall(…, 'pro_feature')`).
- **Compartilhar** é só do Pro: no grátis, o cadeado abre o paywall.
- **Semanas:** `/weekly-reports/dates` e `/latest` só mostram ao grátis as semanas **inteiras** dentro de `FREE_HISTORY_DAYS` (`planHistoryWindow`). Pedir uma semana mais antiga responde 403 `plan/pro-required`.

## 7. App

- **Peças novas do kit** (`components/charts`):
  - `SegmentedRing`, `StackedMacroBars`, `DietMapGrid` (com a `DietMapLegend`, que usa a mesma célula), `WaterDrops` e `ProgressRing`;
  - a geometria pura em `chartGeometry` (`arc`, `ringSegments`, `stackParts`, `stackedRect`, `dropOutline`, `clipBelow`, `polygon`), com testes;
  - nenhuma peça busca dado ou traduz: só usam tokens. O toque passa pelo `ChartTouchLayer`, e as barras sobem com `useRise` (respeita "Reduzir movimento").
- **`features/weeklyReport`:**
  - modelo puro (`weeklyReportModel`), exemplo e chaves;
  - o hook `useWeeklyReport`;
  - os ⓘ (`weeklyReportInfo`): os números vêm das constantes;
  - as seções a–h.
- **Tela:**
  - cabeçalho com voltar, título, compartilhar (com cadeado no grátis) e o período "21 – 27 de dezembro";
  - setas presas nas pontas e deslizar para trocar de semana (`swipeDirection`);
  - tocar numa coluna da nutrição abre o balão, e o 2º toque abre o Diário naquele dia (`AppFlow → Track → TrackMain`);
  - estados: carregando, erro com "tentar de novo", nenhum relatório, semana vazia (a capa mais uma mensagem gentil, pela mesma regra do `noLogs`) e offline (o relatório guardado, com aviso).
- **Cache:**
  - chave por semana **e** por plano (`['weeklyReport', plano, semana]`, `['weeklyReportDates', plano]`), com `WEEKLY_REPORT_TTL` de 30 min: trocar de semana e voltar não busca de novo;
  - as 4 semanas recentes e a lista vão para o aparelho, conferidas pelo schema do shared, com prazo de 14 dias;
  - `CACHE_SCHEMA_VERSION` foi de 8 para **9** (comentário em `cache.config.ts`), e o retrato do `cacheSchemaVersion.test.ts` foi atualizado.
- **Eventos:**
  - `weekly_report_opened { tier }` (estava como planejado, agora é enviado);
  - `weekly_report_week_changed { direction }` (novo);
  - o paywall sai com o `paywall_viewed { trigger }` de sempre;
  - nenhum evento leva data, meta ou valor.
- **Tutorial:** a âncora `me.weeklyReport` no Perfil continua igual, e o atalho "Relatório semanal" do Progresso continua.

## 8. O que saiu

- **Componentes:**
  - `components/history/HydrationBarChart.tsx` (só o relatório antigo usava);
  - `components/weeklyReport/HighlightRecipeCard.tsx` e a pasta dele.
- **Hook:** `features/targets/hooks/useHistoryTargets.ts`. O relatório agora recebe a meta de cada dia do servidor, e o teste do hook em `targetsModel.cpN34.test.ts` saiu junto.
- **Chaves i18n `weeklyReport.*` antigas:**
  - `emptyTitle`, `emptySubtitle`;
  - as `section*`;
  - `totalBlends`, `avgProtein`, `avgDaily`, `goalHitDays`, `totalHydration`;
  - `adherenceRate`, `perfectDays`, `topSupplement`, `bottomSupplement`;
  - `xpEarned`, `missionsCompleted`, `levelUpText`, `streakBroken`;
  - `shareLocked`, `comparisonUp/Down`, `paywallTitle/Subtitle/Button`;
  - `bestDay` (virou um grupo).
- **Outra chave i18n:** `history.loadError`, o namespace inteiro, que ficou sem uso.
- **Mantidas**, porque o card de compartilhar usa: `weeklyReport.title`, `weeklyReport.streakAsOf` e `weeklyReport.shareWeek`.
- **Comparação com a semana anterior:** a tela não mostra mais "+X% vs semana passada", porque o redesign não tem esse bloco. O campo `previousWeekComparison` continua na API.

## 9. Decisões tomadas no caminho

1. **Zero no lugar de "sem campo" para o grátis:** zerar água, suplementos e gamificação em vez de tirar os campos. Assim um build antigo não quebra (ele lia `hydration.totalMl` como obrigatório), e o número real não sai do servidor.
2. **Capa visível ao grátis:** a capa inclui XP e % da dieta. A frase, por outro lado, **não** cita mais água nem suplementos para o grátis: as regras `waterWeekendMissing`, `waterStrong` e `supplementsStrong` são puladas (seção 2). Ela é escolhida na leitura pelo plano de quem lê.
3. **Comparação só entre a mesma versão:** um relatório só se compara com outro da mesma versão do gerador (hoje a 4). A primeira semana depois do deploy pode ficar sem comparação até a anterior ser regerada.
4. **Frases no shared:** ficam em `weeklyHeadlines.ts`, não nos locales do app, porque a API usa as mesmas chaves e o teste de regras confere os textos junto com as regras.
5. **Altura das barras:** a altura é a kcal **registrada** do dia. Os macros dividem a barra pelas kcal deles, limitados ao total (normalizados se passarem), e o resto vira o bloco "sem macros". O ⓘ explica a regra (seção 2).
6. **Seed de demonstração:** passa a gerar relatório também para contas grátis.
7. **Texto do paywall:** o benefício "Relatório semanal personalizado em um próximo checkpoint" (texto de desenvolvimento que aparecia ao usuário) virou "Relatório semanal completo: mapa da dieta, melhor dia, água, suplementos e XP".
8. **Só contas ativas:** o job pula quem não tem atividade nos últimos 90 dias. A janela conta a partir do dia em que o job roda. Uma conta que volta depois de mais tempo parada recebe o relatório normalmente na segunda seguinte, porque a atividade da semana em que voltou entra na janela.
9. **Versão 4 do gerador:** a frase do grátis é gravada na geração. Por isso os relatórios v3 das últimas 13 semanas são regerados na leitura (uma vez cada, sem notificar).

## 10. Problemas relacionados (análise pedida) e riscos

**Corrigidos neste CP:**
- **Grátis sem relatório:** antes o grátis nunca tinha relatório, e o atalho do Progresso abria uma tela que dependia do paywall com borrão. Agora existe o resumo de verdade.
- **Dado que não devia sair:** o relatório do grátis mandava todos os números, e o borrão era só visual. Agora o corte acontece no servidor.
- **Relatórios velhos:** relatórios v2 recentes mostravam números de regras antigas (sem piso e sem tipo de dia). Agora são regerados na leitura.
- **Plano na chave do cache:** a chave do relatório não tinha o plano. Ao virar Pro, o app podia mostrar o corte do grátis guardado, e vice-versa.
- **Offline:** sem internet, o relatório não abria, porque não era persistido.
- **Semana vazia:** uma semana só com água seria mostrada como "nada registrado". Agora segue a regra `noLogs`.
- **Job interrompido:** uma falha no envio das notificações impedia a regeneração dos relatórios `staleAt` (agora fica isolada).
- **Contas novas:** contas criadas depois da semana ganhavam relatório vazio.
- **Paywall:** o texto prometia o relatório para "um próximo checkpoint".
- **Números soltos:** havia números soltos no comparador de semanas (agora `PERCENT_SCALE`/`DAYS_PER_WEEK`).
- **Registro rápido nas barras** (ajuste pós-análise): um dia só com kcal ficava invisível na Nutrição por dia. Agora a altura é a kcal registrada, com o bloco "sem macros".
- **Volume do job** (era o item 2 em aberto): o job só gera para contas com atividade nos últimos 90 dias, e quem está inativo não recebe relatório nem notificação.
- **Frase do grátis** (era o item 7 em aberto): as frases de água e suplementos não aparecem mais para o grátis.
- **Versão do gerador:** subiu para **4**. Os relatórios v3 das últimas 13 semanas são regerados na primeira leitura.

**Ainda em aberto (não mexi, fica para decidir):**
1. **Notificação perdida:** a notificação semanal reserva o `NotificationLog` **antes** de enviar (padrão antigo). Se o envio falhar, aquela semana não notifica mais. Trocar para "reserva → envia → confirma" pede mudar o fluxo do job inteiro.
2. **Custo da checagem de atividade:** são até 5 `exists` por conta, um por coleção. Isso usa os índices por `userId` e data local que já existem, mas o job continua percorrendo todos os usuários para fazer a checagem. Se a base crescer muito, um campo `lastActiveAt` no usuário resolveria com uma consulta só.
3. **Várias instâncias:** com mais de uma instância da API, o job roda em cada uma. A reserva do `NotificationLog` evita a notificação dupla, mas a geração roda duas vezes (item já conhecido).
4. **Builds antigos no grátis:** um build antigo aberto por um grátis agora mostra seções zeradas atrás do borrão antigo, porque antes ele não tinha relatório nenhum. Não quebra, mas pode confundir até a atualização.
5. **Escrita durante a geração:** gerar ou regerar o relatório chama `ensureStackAddedAt` (do N4.2), que pode gravar no usuário durante uma leitura. É idempotente, mas é uma escrita numa rota GET.
6. **Campos sem validação no banco:** os campos novos são `Mixed` no Mongoose, sem validação de formato no banco. O teste de contrato cobre a saída, mas um dado torto gravado à mão passaria.
7. **Gesto na rolagem:** o deslizar usa `PanResponder` dentro da `ScrollView`. O teste cobre só a regra (`swipeDirection`), então vale conferir no aparelho que rolar na diagonal não troca de semana sem querer.

## 11. Roteiro de aparelho (claro e escuro, pt-BR e en)

0. Rodar de novo o seed de demonstração (`apps/api/scripts/seed-demo-data.ts --apply`, contra o banco `test`) para ter as 13 semanas com relatórios v4, grátis e Pro.
1. Pro: Progresso → "Relatório semanal" abre na semana mais recente, com o período "15 – 21 de dezembro".
2. Capa: plum vivo, brilho embaixo à esquerda, frase de até 4 linhas, anel "6/7 dias" e 4 blocos.
3. ⓘ de cada seção abre a explicação.
4. Nutrição: barras empilhadas, risco da meta, dia sem registro tracejado; um dia só com registro rápido de kcal aparece inteiro no cinza "sem macros".
5. Tocar numa coluna mostra o balão; tocar de novo abre o Diário naquele dia.
6. Mapa: as 6 formas de célula, ½/≈ visíveis e "% da dieta seguida".
7. Melhor dia com o motivo, gotas de água, anéis de suplemento, streak, XP e missões.
8. Setas e deslizar trocam de semana e ficam desligadas nas pontas; voltar a uma semana não carrega de novo.
9. Compartilhar (Pro) gera o card de sempre.
10. Grátis: capa e nutrição abertas, o resto com cadeado sobre o exemplo; a frase da capa nunca fala de água nem de suplementos.
11. No grátis, tocar no cadeado ou em compartilhar abre o paywall.
12. Grátis: só aparecem as semanas dentro do limite do plano.
13. Semana sem registro: capa e mensagem gentil.
14. Modo avião: reabrir mostra o relatório guardado com o aviso.
15. VoiceOver/TalkBack: o gráfico de nutrição anda dia a dia, e cada célula do mapa é lida ("Almoço, terça-feira: comi metade").
16. "Reduzir movimento": as barras aparecem paradas.
17. Texto maior: números não estouram os blocos.
18. Notificação: segunda, conta grátis com 1 dia registrado recebe "Seu resumo da semana chegou"; conta grátis sem registro não recebe.

## 12. Arquivos

**Novos**
- `packages/shared/src/weeklyReport/` (constantes, frases, regras e testes)
- `apps/api/src/services/weeklyReportStore.service.ts`
- `apps/api/src/services/weeklyReport.cpN44.test.ts`
- `apps/mobile/src/components/charts/`:
  - `SegmentedRing.tsx`, `StackedMacroBars.tsx` (+ teste), `DietMapGrid.tsx`, `WaterDrops.tsx`, `ProgressRing.tsx`;
  - `chartGeometry.cpN44.test.ts`.
- `apps/mobile/src/features/weeklyReport/` (modelo, exemplo, chaves, hook, ⓘ, seções, fixture e teste)
- `apps/mobile/src/screens/WeeklyReportScreen.cpN44.test.tsx`

**Alterados**
- **Shared:**
  - `datavizTokens.ts` (+ teste);
  - `schemas/weeklyReport.ts`, `index.ts`;
  - `progress/progressSeries.ts`, `progress/progress.guard.test.ts`;
  - `analytics/events.ts` (+ teste).
- **API:**
  - `controllers/weeklyReport.controller.ts`;
  - `jobs/notifications.jobs.ts`;
  - `models/WeeklyReport.ts`;
  - `services/weeklyReportGenerator.service.ts`, `services/nutrition.service.ts`, `services/notificationContent.service.ts`;
  - `services/demoSeed/applyScenario.ts`;
  - `locales/notification-*.json`;
  - testes `weeklyReport.cpN14c.test.ts` e `logSafety.utils.test.ts`.
- **Mobile:**
  - `screens/WeeklyReportScreen.tsx` (reescrita);
  - `config/cache.config.ts`, `config/queryClient.ts`, `config/persistedQueryValidation.ts`, `config/cacheSchemaVersion.test.ts`;
  - `components/charts/chartGeometry.ts`, `components/ui/InfoButton.tsx` (cor opcional do ícone);
  - `utils/localDateFormat.ts` (mês por extenso, dia da semana curto, dia do mês);
  - `locales/en.json` e `pt-BR.json`;
  - `screens/CompleteProfileScreen.tsx` (só um comentário);
  - `features/targets/model/targetsModel.cpN34.test.ts`.
