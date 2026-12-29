# CP-R1 — Redesign, rodada 1: kit visual + Home + Diário e "+" + Minha dieta, Editor e Metas

Só visual. Comportamento, dados, navegação, API, regras do grátis e do Pro, analytics e textos que já existiam ficam iguais. Não há mudança no backend, no banco nem no contrato. Nenhuma biblioteca nova entrou: o kit usa só `expo-linear-gradient`, `react-native-svg` e `@expo/vector-icons`, que o app já tinha.

Referência: `docs/design/redesign/*.dc.html` (Home, Diario, Registrar, Dieta, Editor, Metas) e os PNGs em `docs/design/redesign/png/`.

## Portões

Ao fim de cada fase rodaram `pnpm typecheck`, `pnpm lint` e `pnpm test` (shared, API e mobile). Nenhuma fase foi encerrada com falha.

| Momento | typecheck | lint | shared | API | mobile |
|---|---|---|---|---|---|
| Linha de base (antes de mudar) | 0 | 0 | 606 | 2425 | 2398 (192 suítes) |
| Fim da Fase 1 | 0 | 0 | 636 | 2425 | 2425 |
| Fim da Fase 2 | 0 | 0 | 638 | 2425 | 2432 (194) |
| Fim da Fase 3 | 0 | 0 | 638 | 2425 | 2432 (194) |
| Fim da Fase 4 | 0 | 0 | 640 | 2425 | 2452 (196) |
| Ajustes · Fase A (itens 4, 5, 7, 8, 9) | 0 | 0 | 641 | 2425 | 2452 (196) |
| Ajustes · Fase B (itens 1 e 3) | 0 | 0 | 643 | 2425 | 2463 (198) |
| Ajustes · Fase C (item 2) | 0 | 0 | 645 | 2425 | 2467 (198) |
| Ajustes · Fase D (itens 6 e 10, final) | 0 | 0 | 648 | 2425 | 2467 (198) |

O número da API não mudou porque não houve mudança na API.

## Fase 0: kit visual

### Tokens (packages/shared)

| Arquivo | O que entrou |
|---|---|
| `surfaceTokens.ts` | `SurfacePalette` escura e clara (superfícies, hero, pílulas, segmentado, botão primário, destaque da dieta, opção com rádio, marcado/parcial, nível, avatar, PRO, sequência, missão, XP, geladeira, Quick Start, receita, aviso, tons dos quadrados de ícone, barra de abas). Medidas em `surface` (screen, type, card, hero, glow, inner, segmented, pill, button, square, stroke, radio, option, field, list, ring, bar, avatar, week, streak, protocol, recipe, capsule, water, register, editor, tabBar, bottomBar, motion). Sombras em `surfaceShadows` (glowButton, tabCenter, streakToday, sheet). |
| `tokens.ts` / `index.ts` | `Colors.surface` nos dois temas e a exportação. |
| `dates/streak.ts` | `streakWeekDays` (semana da sequência no cartão da Home). |
| `surfaceTokens.test.ts` | Contraste nos dois temas: texto do hero em todas as paradas do degradê, botão principal, destaque da dieta, pílulas, folha do "+", barra de abas, ícones dos quadrados de tom, rádio, Quick Start e Minhas metas (na Fase 4). Também cobre os mínimos de toque e a posição das paradas. |
| `redesign/redesign.guard.test.ts` | Guarda do redesign (ver "Guarda" abaixo). |

### Componentes (`apps/mobile/src/components/surface/`)

| Componente | Uso |
|---|---|
| `icons.tsx` (`APP_ICONS`, `AppIcon`) | Mapa único ação → ícone (decisão 3). O ícone fica oculto do leitor de tela. |
| `SurfaceCard`, `InnerBlock` | Cartão padrão do tema e bloco interno. |
| `SurfaceHero`, `Overline`, `HeroHeader` | Card de destaque plum (escuro nos dois temas), nos tamanhos lg/md/sm, com brilho opcional. |
| `ScreenTitle`, `SectionHeader` | Título de tela com voltar ("‹ Perfil"), subtítulo e acessório, nas variantes screen e editor. |
| `SegmentedControl` | Segmentado único (tablist ou radiogroup), com `renderSlot` para envolver um segmento em âncora do tutorial. |
| `PrimaryButton`, `SecondaryButton`, `CompactButton`, `DashedButton` | Botões. O compacto usa hitSlop para chegar a 44 pt. |
| `Pill`, `Tag`, `OptionTag` | Pílulas, etiqueta e letra da opção (A/B/C). |
| `IconSquare` | Quadrado de ícone com tom (blue, water, amber, green, pink, plum) e versão tracejada. |
| `ListRow`, `ListRowTime` | Linha de lista e coluna de hora. |
| `OptionCard`, `Radio` | Cartão de opção com rádio. |
| `ProgressBar`, `ProgressRing` | Barras e anel. |

Os componentes do kit não buscam dados nem traduzem: recebem textos já traduzidos.

Outras peças da Fase 0: `GoalRing` ganhou a prop `appearance`, e `utils/initials.utils.ts` (`getInitials`) agora é usado pelo `ProfilePhoto`.

## Mudanças por tela

### Fase 1: Home e barra de abas

- **HomeScreen e HomeGreetingHeader**: saudação em duas linhas ("Boa tarde," + nome), avatar com anel e nível com barra degradê. O rótulo do nível no leitor de tela é `home.levelA11y`.
- **GoalRingsSection**: anel de kcal no hero. Proteína, carboidrato e gordura viraram barras e mantêm os testIDs `home-{protein,carbs,fat}-ring`, o rótulo e o `accessibilityValue` do anel antigo. A água virou gota com texto. `getGoalRingSize` dimensiona o anel (no máximo 150) para larguras de 320 a 430.
- **StreakBadge**: semana em bolinhas, com o dia de hoje em brilho (`surfaceShadows.streakToday`).
- **MissionCard, QuickProtocolCards, DailyRecipeCard, PantryFridgeCard, TodayCard, QuickActionTrigger**: redesenhados com o kit e ícones pelo mapa.
- **Barra de abas (AppNavigator + tabBarMetrics)**: ordem Início, Diário, "+ Registrar" (centro), Pulse AI, Perfil. O centro tem círculo degradê, anel e sombra `tabCenter`, com a casca de 72 pt calculada dos tokens. `tab-register-shell` e a âncora `register.button` continuam montados.

### Fase 2: Diário (aba Dia) e painel do "+"

- **Painel do "+" (RegisterMenu / RegisterSheet)**: alça e título; "Seguir a minha dieta" em destaque (`dietHighlight`); grade de 2 colunas com quadrados de tom; a cota "12 de 50" e "1 de 5" (`dietLists.quotaFree`, mesma conta das Listas, que desconta Desfazer pendente) aparece só no grátis com contagem. Também entrou o bloco tracejado **"Copiar de outro dia"** (`register-copy-day`):
  - no grátis, mostra o cadeado e abre o paywall `pro_feature`, o mesmo do Diário (`openCopyPaywall` no `RegisterProvider`), sem chamar a API e sem evento;
  - no Pro, abre o MESMO `CopyDayPickerSheet` com o título novo "Copiar de qual dia?" (`copy.pickSourceTitle`) e chama o mesmo `POST /food-logs/copy` pela mesma `useCopyLogs`. O evento é o existente `meal_logged` com `source: 'copy'`; nenhum evento novo foi criado;
  - o seletor só é montado quando está aberto (evita um segundo Modal montado).
- **DiaryScreen**: `ScreenTitle`. O botão Relatório usa o ícone pelo mapa e a aurora foi mantida, porque é compartilhada com o Progresso.
- **DiarySegmentedControl**: passa pelo segmentado do kit. As âncoras `diary.segments`, `track.history` e `track.shoppingLists` entram por `renderSlot`.
- **DiaryDateNavigator**: compacto.
- **DiarySummaryCard**: hero md com número grande, "de X kcal" (`diary.hero.ofTarget`), pílula faltam/acima (`diary-summary-chip`) e macros em barras.
- **DiaryMealsSection**: uma `SurfaceCard` por refeição, kcal do grupo (`diary-meal-kcal-{slot}`), "+" quadrado de 44 pt e ícone de origem.
- **SameAsYesterdayCard**: tracejado. **SwipeToDeleteRow**: frente na cor do cartão, com a distância e a duração em `surface.motion`.
- **HydrationSection**: 10 copos (`hydration-drops`), "+250 ml" (`hydration-log-water`) com a mesma animação e a mesma fila offline, e gráfico de 7 dias menor. A lista de registros de água fica dentro do cartão.
- **MyStackSection / SupplementCheckItem**: cartão do kit e check quadrado (`markedBg`), com o mesmo comportamento offline.
- **Formulários do "+"** (`useRegisterFormStyles`, `DiaryEditSheet`): estilos do kit, com os mesmos campos e a mesma validação.
- **Progresso e Listas**: só passaram a usar o segmentado novo, sem nenhuma outra mudança (bloco 4 intocado).

### Fase 3: Minha dieta, Editor de refeição e Minhas metas

- **DietScreenHeader**: passa a usar `ScreenTitle` e ganhou as props opcionais `backLabel`, `subtitle` e `variant`. O testID `${testID}-back` foi mantido.
- **useDietFormStyles**: mantém os mesmos nomes de estilo, agora com tokens do kit.
- **DietPlanScreen (Minha dieta)**: voltar "‹ Listas"; hero md (`diet-plan-day-totals`) com totais, barras de macro e a diferença para a meta; cada refeição numa `SurfaceCard` com hora (`ListRowTime`), letras de opção (`OptionTag`) e menu "…" de 44 pt; "+ Adicionar refeição" tracejado; Salvar com `PrimaryButton`.
- **DietItemsEditor**: o modo (Total / Por alimentos) passa a usar `SegmentedControl` em radiogroup, com o mesmo testID de prefixo e as mesmas âncoras `dietPreview.mode` e `dietPreview.foods`; "+ Adicionar alimento" ficou tracejado.
- **DietMealEditorScreen (Editor)**: nome e horário lado a lado (o `TimeWheelSheet` continua); abas de opção com estrela e "usada na meta" na opção de referência; total em hero sm; ⓘ nos mesmos campos; Salvar fixo embaixo (`diet-meal-done`).
- **NutritionGoalsScreen (Minhas metas)**:
  - voltar "‹ Perfil" (`navigation.me`; só o Perfil abre essa rota), título e subtítulo pelo `ScreenTitle`;
  - fundo liso como o das telas da dieta (a aurora saiu desta tela);
  - os avisos dos campos usam a mesma caixa âmbar (`TargetWarningBox`);
  - Salvar passou a `PrimaryButton`, com o mesmo `disabled`/`busy`, o mesmo rótulo e o mesmo lugar fora do ScrollView.
- **TargetModeSelector**: os 3 modos ficaram em `OptionCard` com rádio. Os testIDs `targets-mode-*`, o rótulo `targets.modeA11y` e o estado checked/disabled são os mesmos.
- **DietTargetsPanel ("Base da meta")**: duas opções lado a lado com rádio, nome, número grande em DM Mono e a dica, com o mesmo degradê da opção marcada. Os testIDs `targets-diet-basis-*` e os rótulos são os mesmos. Os cartões passaram a `SurfaceCard` e "Criar minha dieta" a `PrimaryButton`.
- **TargetWarningBox**: usa `warningBg`, `warningBorder` e `warningIcon`, com o mesmo papel de leitor de tela (alert ou text).
- **ManualTargetsPanel**: campo com `surface.field`. **TargetNoticeBanner** (aparece na Home): só o ícone mudou, passando pelo mapa.
- **Telas vizinhas** (DietTargetsScreen, DietDayTypesScreen, SavedMealEditorScreen, DietMealPreviewScreen, DietDeviationScreen, SavedMeals, UserFoods, FoodPicker, UserFoodForm): mudaram só pelo `DietScreenHeader` e pelo `useDietFormStyles` compartilhados. O conteúdo próprio de cada uma fica para a rodada 2.

### Fase 4: fechamento

- **Âncoras do tutorial**: novo `features/tutorial/tutorialAnchors.cpR1.test.tsx`. O teste fixa, arquivo por arquivo, as âncoras que cada tela redesenhada marcava antes da rodada; confere que toda etapa do roteiro de Home, Diário e Minha dieta aponta para uma delas; e renderiza o segmentado do kit para provar que as três âncoras do Diário são montadas de verdade. Também foi conferido com `git show HEAD`: nenhuma âncora sumiu nem mudou de arquivo.
- **Dois temas renderizados**: novo `components/surface/redesignThemes.cpR1.test.tsx`. Nos dois temas, renderiza Minhas metas (degradê e borda do tema), o aviso do piso (âmbar do tema), a Base da meta (cartão do tema), o hero do Diário (texto claro do hero nos dois temas) e o cabeçalho da dieta (voltar com rótulo e 44 pt). Somam-se o `surfaceKit.test.tsx` (Fase 0) e o `registerCopy.cpR1.test.tsx` (Fase 2), que também rodam os dois temas.
- **Acessibilidade**:
  - varri todo `Pressable` dos arquivos da guarda e do kit: nenhum botão só com ícone ficou sem `accessibilityLabel`;
  - toques pequenos têm 44 pt ou hitSlop (botão compacto, pílulas, segmentado, "+" das refeições, menus "…", lixeira, voltar);
  - números grandes do hero e da Base da meta usam `maxFontSizeMultiplier` (`surface.type.maxFontScale`).
- **Contraste**: a verificação nova de Minhas metas achou um problema real. No tema claro, o texto apagado (`textMuted`) sobre a opção marcada ficava abaixo de 4,5:1. A dica da opção marcada da Base da meta agora usa `text.secondary`, como o `OptionCard` já fazia.

## Guarda (nada hardcoded)

`packages/shared/src/redesign/redesign.guard.test.ts` cobre os diretórios do kit (`REDESIGN_KIT_DIRS`) e a lista `REDESIGN_SCREEN_FILES` com os arquivos das Fases 1, 2 e 3. Nesses arquivos a guarda proíbe:

- número de layout solto;
- cor literal;
- texto literal em JSX e em props de texto;
- import de `@expo/vector-icons`;
- nome de chave de fonte;
- `fontWeight` sem `fontFamily` no mesmo estilo.

A guarda da dieta (`dietConstants.guard.test.ts`) também pegou um `numberOfLines={1}` no Editor, trocado por `textLines.single`.

## Testes alterados e por quê

Só testes visuais mudaram. Nenhum teste de comportamento mudou.

| Teste | Mudança | Motivo |
|---|---|---|
| `GoalRing.a11y.test` | P/C/G conferidos como barras (mesmo testID, rótulo e `accessibilityValue`); cores do arco pelos tokens do hero; `getGoalRingSizes` → `getGoalRingSize` | Os anéis de macro viraram barras (mockup). |
| `GoalRingsSection.test` | Água conferida na gota; mock simples de `AppIcon` | A água virou gota; a fonte do ícone carrega de forma assíncrona no jest. |
| `GoalRingsSection.cpN34.test` | Só as cores esperadas | Mesma regra de meta batida/passou, com cores do hero. |
| `HomeGreetingHeader.test` | Props `greetingLine` e `name`; rótulo `home.levelA11y` | A saudação ficou em duas linhas. |
| `QuickProtocolCards.test` | Ícone pelo `APP_ICONS`; tema real | Ícones pelo mapa único. |
| `registerDiet.cpN33.test` | Compara só as 5 opções da grade | "Seguir a minha dieta" saiu da grade e virou destaque. |
| `DiaryScreen.test` | `diary.summary.kcalOf` → `diary.hero.ofTarget` | Texto novo do hero, com a mesma meta do dia. |
| Teste de "mesmo tamanho" do painel (Fase 2) | Atualizado | A dieta em destaque não tem o tamanho das opções da grade. |

Testes novos: `surfaceTokens.test.ts`, `redesign.guard.test.ts`, `streakWeek.cpR1.test.ts`, `surfaceKit.test.tsx`, `registerCopy.cpR1.test.tsx` (7 casos), `tutorialAnchors.cpR1.test.tsx` (10) e `redesignThemes.cpR1.test.tsx` (10).

## Textos novos (pt-BR e en)

- `register.copy.title` e `register.copy.a11y`
- `copy.pickSourceTitle`
- `diary.hero.{overline, ofTarget, remaining, over, macroOf}`

Todos os outros textos são os que já existiam.

## Decisões tomadas durante a rodada

1. **Cores do mockup ajustadas por contraste**: primário, macros sobre o hero e aba ativa no claro. O teste de contraste fixa os valores.
2. **"Copiar de outro dia" no "+"** usa o mesmo seletor no sentido inverso: a pessoa escolhe a ORIGEM e o destino é o dia da folha. Por isso o seletor ganhou um título opcional. Trava Pro no app (paywall) e no servidor (`403 plan/pro-required` já existente).
3. **A aurora continua no Diário** (é compartilhada com o Progresso, que não pode mudar) e saiu de Minhas metas, que ficou com fundo liso como as telas da dieta.
4. **Com a tela travada** (sem internet ou carregando), o `OptionCard` esmaece também o modo marcado. Antes só os não marcados ficavam esmaecidos. O modo escolhido continua visível e anunciado. *(Resolvido nos ajustes, item 5.)*
5. **`AuthInput` não foi trocado** nos campos de Minhas metas, porque é o mesmo componente do Login e do Cadastro (rodada 3).

## Divergências do mockup

- **Home**:
  - a data do cabeçalho saiu (o mockup não a mostra);
  - não há ⓘ no hero; *(Resolvido nos ajustes, item 3.)*
  - o overline não diz "Treino"; *(Resolvido nos ajustes, item 3.)*
  - o Quick Start não mostra "N receitas"; *(Fora do escopo: era só ilustração do mockup, decidido na revisão. Ver o item 3 dos ajustes.)*
  - o chip da receita diz "Blend de hoje";
  - os pontos do carrossel ficam fora do card;
  - as animações do `MissionCard` foram retiradas. *(Resolvido nos ajustes, item 1.)*
- **Painel do "+"**:
  - os subtítulos continuam em 1 linha (teste B-1), então o texto longo corta com reticências na grade; *(Resolvido nos ajustes, item 4.)*
  - não existe o texto "Vai para hoje, no Lanche da tarde".
- **Diário**:
  - a data continua abaixo do segmentado (o estado vive no `DiaryDayView`; subir exige refatorar);
  - a refeição não tem hora (o dado não existe no Diário);
  - o gráfico de 7 dias da água foi mantido (o mockup não tem, mas tirá-lo removeria informação).
- **Minha dieta e Editor**:
  - os itens "Por alimentos" continuam em cards separados;
  - os chips "Vale para" não têm ✓.
- **Minhas metas**:
  - **"Metas de hoje" em 4 quadros não foi feito**. Os valores de hoje são campos editáveis (`goal-field-*`), e virá-los quadros mudaria o comportamento. Isso pede uma decisão de produto: quadros só leitura com edição numa folha?; *(Resolvido nos ajustes, item 2.)*
  - "2.300 / kcal no treino" continua como um texto só (`targets.diet.kcalValue`).

## Pendências de fonte do R0

- **Resolvidas nesta rodada**: `DiaryEditSheet`, `DiarySegmentedControl`, `useDietFormStyles` e `useRegisterFormStyles`. Todos os arquivos da guarda passam a usar família + peso válidos.
- **Peso sem família, fora desta rodada**:
  - `EditSettingSheet`, `PantryCamera`, `PulseAITabBar`, `UnitSystemToggle`, `CompleteProfileScreen`, `PantryScannerScreen` e `OnboardingBodyScreen` (rodadas 2/3);
  - `ProgressSections` e `WeeklyReportSections` (bloco 4, intocado).
- **Nome de chave de fonte, fora desta rodada**: `LoginScreen`, `RegisterScreen`, `AuthInput`, `AuthButton`, `GoogleSignInButton` e `IngredientCheckItem` (rodada 3).

## Pendências para as rodadas 2 e 3

- **Rodada 2**:
  - conteúdo próprio das telas vizinhas da dieta;
  - data do Diário no cabeçalho;
  - itens "Por alimentos" em lista única;
  - ✓ nos chips.
- **Rodada 3**: Perfil, Pulse AI, Pantry, Blend, onboarding, paywall, `AuthInput` e `AuthButton`, e as pendências de fonte acima.

## Análise de problemas futuros

Pedida junto com a rodada. Cada item diz o risco e o que evita o problema.

1. **Texto do tutorial desatualizado.** A etapa `home.rings` ainda fala em "anéis", mas os macros agora são barras. Pela regra do CP-D2, uma âncora que muda de forma deveria se aposentar: o roteiro vem do servidor também para o app antigo, e reaproveitar o id mostraria o texto novo sobre a tela antiga. **Ação:** na próxima versão do roteiro, criar um id novo (ex.: `home.goals`) com o texto novo e aposentar `home.rings` no teste de aposentadas. *(Resolvido nos ajustes, item 6.)*
2. **Bug já existente no tutorial.** A etapa `home.streak` diz que a sequência conta "blends", mas a regra conta qualquer registro. **Ação:** corrigir o texto junto com o item 1. *(Resolvido nos ajustes, item 6.)*
3. **A guarda é uma lista.** Uma tela nova, ou um arquivo novo extraído de uma tela redesenhada, fica fora da guarda até alguém acrescentá-la. **Ação:** nas próximas rodadas, trocar a lista por diretórios inteiros (como o kit) ou fazer a guarda falhar quando um arquivo importa `components/surface` sem estar na lista. *(Resolvido nos ajustes, item 7.)*
4. **Dois sistemas visuais convivendo.** `AuthButton`, `AuthInput`, `InfoButton` e as cores `overlay.*` ainda servem as telas não redesenhadas. Mexer neles agora muda telas das rodadas 2 e 3 sem querer. **Ação:** não "consertar" esses componentes por fora. Trocá-los tela a tela pela peça do kit, e apagar o antigo quando a última tela migrar.
5. **Contraste depende do uso, não só do token.** O teste de tokens confere pares conhecidos, mas o problema achado na Fase 4 (texto apagado sobre a opção marcada) nasceu no uso. **Ação:** regra do kit: dentro de opção marcada e do hero, só `text.primary`, `text.secondary` ou `hero*`. Peça nova com fundo próprio entra com um par no `surfaceTokens.test.ts`.
6. **Textos em inglês são mais longos.** Os subtítulos de 1 linha do "+" e os dois cartões lado a lado da Base da meta podem cortar ou quebrar em telas de 320 pt. **Ação:** no roteiro do aparelho, testar em inglês na menor tela. Se cortar, decidir entre 2 linhas (mudando o teste B-1, que é de comportamento e precisa de aprovação) ou textos mais curtos.
7. **Fonte grande do sistema.** O hero e os números grandes limitam a escala (`maxFontScale` 1.4), mas o resto do texto cresce. Os cartões de 2 colunas são os primeiros a apertar. **Ação:** incluir "tamanho de fonte máximo" no roteiro do aparelho.
8. **A origem da cópia não aparece no analytics.** A cópia feita pelo "+" e a feita pelo Diário geram o mesmo `meal_logged {source: 'copy'}`. Se produto quiser medir o atalho novo, precisa de uma propriedade nova. Isso não foi feito, por ser mudança de analytics. *(Resolvido nos ajustes, item 10.)*
9. **Sentido invertido do seletor de cópia.** O mesmo `CopyDayPickerSheet` serve "copiar ESTE dia para…" (Diário) e "copiar DE qual dia" (painel). Quem mexer nele depois pode trocar `fromDate` e `toDate`. **Ação:** o `registerCopy.cpR1.test.tsx` fixa o sentido (ontem → hoje). Manter esse teste ao mexer no seletor.
10. **Fonte dos ícones assíncrona nos testes.** O `AppIcon` carrega a fonte depois, o que gera aviso de `act()`. **Ação:** em testes novos de tela, mockar `components/surface/icons` como já fazem `GoalRingsSection.test` e `redesignThemes.cpR1.test`.
11. **Degradês em lista no Android fraco.** O hero e a opção marcada usam `LinearGradient`. Os cartões das listas (refeições, Diário) são sólidos de propósito. **Ação:** não pôr degradê em item de lista longa.
12. **Âncoras dentro do kit.** As âncoras do Diário passam pelo `renderSlot` do segmentado. Se alguém trocar o `SegmentedControl` sem `renderSlot`, as âncoras somem só em tempo de execução. O teste de render do `tutorialAnchors.cpR1.test.tsx` pega esse caso.
13. **Teste instável no Relatório semanal (bloco 4, já existia).** No portão final, `WeeklyReportScreen.cpN44.test.tsx` › "erro: aviso com tentar de novo" falhou uma vez com a suíte inteira rodando (`weekly-error` não apareceu a tempo). Isolado, passou 5 de 5, e a suíte inteira passou nas duas rodadas seguintes. Nenhum arquivo do relatório foi alterado nesta rodada. Provável causa: o teste checa logo depois de `open()`, sem esperar o estado de erro, que depende do tempo da consulta. **Ação** (no CP do bloco 4, não aqui): trocar por `await screen.findByTestId('weekly-error')` ou desligar o retry da consulta no teste. *(Resolvido nos ajustes, item 8.)*

## Ajustes depois da revisão

Pedidos na revisão do CP-R1, com as mesmas regras: só visual (salvo onde o pedido disse outra coisa), nada hardcoded, fases com typecheck, lint e as três suítes. Os números de cada fase estão na tabela de portões.

| # | Pedido | Feito | Onde |
|---|---|---|---|
| 1 | Animação de conclusão da missão | Sim | `MissionCard.tsx` |
| 2 | "Metas de hoje" em quadros | Sim | `NutritionGoalsScreen.tsx`, `components/surface/GoalTile.tsx` |
| 3 | Home: ⓘ no hero, tipo de dia no overline, "N receitas" | ⓘ e overline sim; "N receitas" fora (só ilustração do mockup) | `GoalRingsSection.tsx`, `homeDayInfo.tsx`, `features/diet/today/` |
| 4 | Subtítulos do "+" em até 2 linhas | Sim | `RegisterMenu.tsx` |
| 5 | Opção marcada nítida com a tela travada | Sim | `OptionCard.tsx` |
| 6 | Tutorial: `home.goals`, aposentar `home.rings`, texto de `home.streak` | Sim | `tutorial.content.ts`, `tutorialAnchors.ts`, `HomeScreen.tsx` |
| 7 | Guarda falha com importador do kit fora da lista | Sim | `redesign.guard.test.ts` |
| 8 | Teste instável do Relatório | Sim (só o teste) | `WeeklyReportScreen.cpN44.test.tsx` |
| 9 | InfoButton pelo mapa de ícones | Sim | `InfoButton.tsx` |
| 10 | `entry` no `meal_logged` da cópia | Sim | `events.ts`, `calorieCounter.ts`, `useCopyLogs.ts` |

### 1. Animação de conclusão da missão

- Voltaram as três animações de antes, agora no visual novo:
  - o bloco muda de `inner` para `missionDoneBg`, em `surface.motion.missionMs` (300 ms);
  - o ícone dentro do anel troca de alvo para ✓, em `surface.motion.missionIconMs` (200 ms, token novo);
  - o anel anda até o progresso novo, em `missionMs`.
- O anel é SVG, então o valor animado vira estado a cada quadro, só enquanto anda.
- Missão que já abre feita não anima.
- Tokens novos: `missionDoneBg` (claro e escuro), `surface.motion.missionIconMs` e `surface.ring.missionIcon`.
- **Contraste**: a verificação nova mostrou que o título da missão feita no tema escuro (`missionDoneText` `#a888a5`) já estava a 3,99:1 sobre o bloco, desde a Fase 1. Passou para `#b496b1` (4,7:1).
- Teste novo: `MissionCard.cpR1.test.tsx` (pendente, animação no meio e no fim, já feita ao abrir; dois temas).

### 2. Minhas metas: "Metas de hoje"

- **Componente do kit** `GoalTile` (só leitura) e `GoalTileInput` (o mesmo quadro com o número editável): rótulo curto, número grande em DM Mono na cor da série (proteína, carboidrato, gordura, água; calorias no texto principal) e a unidade.
  - O `GoalTileInput` repassa todas as props do campo: ref, teclado, foco, `returnKeyType`, `submitBehavior`, acessório do teclado e `editable`.
  - Tocar em qualquer lugar do quadro foca o campo.
  - O teto de fonte continua 1,3 (`surface.type.fieldMaxFontScale`, o mesmo do campo de antes).
  - O rótulo visível e a unidade ficam fora do leitor de tela, porque o campo fala o rótulo completo de antes ("Proteína diária (g)").
- **Modo "O BLENDi calcula"**: os mesmos 4 campos (`goal-field-*`), com a mesma validação, os mesmos erros e avisos, a mesma ordem do teclado e o mesmo salvar. Ficam numa grade 2×2 dentro do cartão "Metas de hoje".
  - A ordem continua Proteína, Carboidratos, Calorias e Água, porque é a ordem em que o teclado avança.
  - A rolagem até o campo focado agora soma a posição do cartão (`fieldsCardTopRef`), para não errar o alvo.
- **Modos "Seguir minha dieta" e "Manual"**: cartão `targets-today` com 4 quadros só de leitura (kcal, P, C, G), título "Metas de hoje" ou "Metas de hoje · <tipo de dia>" e "vale a partir de hoje".
  - Os dados são os que a tela já carrega (GET /users/me/targets), **sem consulta nova**.
  - Na dieta, os valores vêm da prévia da base escolhida (trocar a base troca os quadros), e o tipo de dia vem de `todayDayTypeId`. O padrão "Todos os dias" não aparece no título.
  - No manual, os quadros acompanham o que a pessoa digita (kcal calculado pelos macros) e, sem nada digitado, mostram a prévia salva.
  - Sem meta naquela base, aparece "Sem meta".
  - A água continua o único campo editável nesses modos.
- O aviso do piso e os outros avisos do modo passaram para baixo das metas, como no mockup.
- Textos novos: `targets.today.*`.
- Contraste: as cores das séries e o texto apagado sobre o quadro passam de 4,5:1 nos dois temas (`surfaceTokens.test.ts`).

### 3. Home

- **ⓘ no hero** (`info-homeDay`, `InfoButton` com guia). Explica:
  - o que o card mostra;
  - a conta das calorias que faltam (meta do dia menos o registrado; se passar, quanto passou);
  - de onde vem a meta do dia (Minhas metas: BLENDi, dieta ou manual, e o tipo de dia de hoje);
  - como cada barra é calculada (registrado ÷ meta do macro, cheia na meta);
  - a ressalva de estimativa.
  - Textos em `info.homeDay.*`.
- **Overline**: "Seu dia · Treino" (`home.hero.overlineDayType`) quando há tipo de dia hoje; sem tipo de dia, sem dieta ou carregando, só "Seu dia".
  - O nome vem do mesmo `useDietDayView(hoje)` que o card "Hoje" da Home já usa sempre (mesmas chaves do React Query), então **não há consulta nova**.
  - A função pura `dayTypeNameOf` fica em `todayDayType.ts`, e o hook em `useTodayDayTypeName.ts`.
- **"N receitas" no Quick Start: não feito.** A contagem não existe nos dados. Os quatro cartões (Academia & Proteína, Mães Ativas, Praia e Refrescos, Viagem) só mandam um prompt para o Pulse AI, e nem o app, nem o shared, nem a API têm uma lista de receitas por protocolo. **Decisão da revisão:** o número era só ilustração do mockup e fica fora. Nada a fazer.
- Teste novo: `homeDay.cpR1.test.tsx` (overline com e sem tipo de dia, ⓘ com rótulo e guia completo, `dayTypeNameOf`).
- **Testes antigos do hero** (`GoalRingsSection.test`, `GoalRingsSection.cpN34.test`, `GoalRing.a11y.test`): ganharam um mock do ⓘ. A folha do ⓘ pede `SafeAreaProvider`, que esses testes não montam. Nenhuma checagem mudou.

### 4. Subtítulos do "+"

- Subtítulos com até 2 linhas (`textLines.double`), no destaque da dieta e na grade.
- As duas opções da mesma fileira continuam com a mesma altura, porque a fileira estica as duas.
- **Teste B-1 atualizado** (aprovado na revisão): agora espera `textLines.double` e reticências. O rótulo falado continua com o texto inteiro.

### 5. OptionCard com a tela travada

Voltou o comportamento de antes: só as opções não marcadas esmaecem, e a marcada fica nítida. O estado `disabled` para o leitor de tela continua em todas.

### 6. Tutorial

- **Roteiro `contentVersion` 5**:
  - `home.rings` saiu e foi para `TUTORIAL_RETIRED_STEP_IDS`;
  - entrou `home.goals` (mesma posição, `addedInVersion` 5, âncora nova `home.goals`) com o texto do card do dia: calorias que faltam, barras de proteína, carboidratos e gordura, e água;
  - o texto de `home.streak` foi corrigido. A sequência conta qualquer registro do dia (refeição, blend, água ou suplemento, a regra de `dates/streak.ts`), não só blend.
- **App**: o catálogo de âncoras trocou `home.rings` por `home.goals`, e a âncora da Home também. O teste de âncoras aposentadas agora inclui `home.rings`.
- **Compatibilidade com builds antigos**:
  - a API continua aceitando `home.rings` no PATCH do progresso (os aposentados entram em `knownStepIds`), então quem viu a etapa não perde o "visto";
  - o build antigo não conhece a âncora `home.goals` e pula a etapa em silêncio, em vez de mostrar o texto novo sobre os anéis;
  - o build antigo também deixa de ver a etapa dos anéis (como aconteceu com `home.dailyRecipe` no CP-D2);
  - a conversão para `schemaVersion` 1 continua igual;
  - os testes da API que usam `home.rings` como id conhecido continuam passando sem mudança.
- **Testes do roteiro atualizados**:
  - versão 4 → 5;
  - "nenhum id do v3 sumiu" aceita os aposentados;
  - etapa nova entra na 5;
  - a conversão legada não leva os aposentados;
  - a lista de etapas que falam de estimativa troca `home.rings` por `home.goals`.
  - Novos: `home.goals` com o texto do card do dia, e `home.streak` sem "só blend".
- **Âncora no teste de ambiente** (`tutorialEnvironment.test`): trocou para `home.goals`, porque o id antigo não existe mais no tipo.

### 7. Guarda do redesign

- Teste novo: todo `.ts`/`.tsx` do app (menos testes) que importa `components/surface`, pelo índice ou por um arquivo do kit, precisa estar em `REDESIGN_SCREEN_FILES` ou no kit.
- Ao entrar, a guarda já pegou o `InfoButton` (que passou a importar o mapa de ícones no item 9). Ele entrou na lista com o `homeDayInfo.tsx`, e os dois passam por todas as regras.
- O `node-test-shim.d.ts` do shared ganhou `dirname` e `normalize`.

### 8. Teste instável do Relatório

Em "erro: aviso com tentar de novo", a checagem imediata virou `await screen.findByTestId('weekly-error')`. Nenhum arquivo do Relatório foi mexido.

### 9. InfoButton

O ⓘ, o fechar e o aviso da folha passam pelo `AppIcon` (`info`, `close` e `alert` no mapa, que apontam para os mesmos glifos de antes: `information-circle-outline`, `close` e `alert-circle-outline`). Mesmos glifos, tamanhos e cores, sem mudança visual. O ícone fica oculto dentro do botão, que já tem rótulo.

### 10. `entry` no `meal_logged` da cópia

- Lista fechada `MEAL_COPY_ENTRIES = ['register', 'diary']` no `calorieCounter.ts`, e `meal_logged` ganhou a propriedade `entry`.
- Nenhum evento novo.
- A propriedade é nova e opcional: os envios de antes (`source` só) continuam iguais e válidos. A regra do catálogo ("nenhuma propriedade existente muda") foi respeitada.
- `entry` é obrigatório no `runCopy` e no `useCopyLogs`, para nenhum ponto de origem esquecer: o painel "+" manda `'register'`, e o Diário manda `'diary'`.
- Testes: `registerCopy.cpR1.test` (`entry: 'register'`), `copyAndQueue.cpN23.test` (`entry: 'diary'`, com `entry` no utilitário `deps`), `events.test` (lista de propriedades e um teste novo de valores aceitos e descartados).

### Testes alterados nos ajustes e por quê

| Teste | Mudança | Motivo |
|---|---|---|
| `registerDiet.cpN33.test` (B-1) | `textLines.single` → `textLines.double` | Item 4, aprovado. |
| `NutritionGoalsScreen.test` | Texto visível do campo: rótulo curto e unidade em vez do rótulo antigo com unidade, buscados com `includeHiddenElements` porque ficam fora do leitor; `AuthInput` → `GoalTileInput` na checagem da prop `error`; títulos que citavam o AuthInput | Item 2: o rótulo falado, a validação, os erros e o comportamento continuam conferidos como antes. |
| `NutritionGoalsScreen.targets.cpN34.test` | 4 testes novos ("Metas de hoje") e import de `within` | Item 2. |
| `GoalRingsSection.test`, `GoalRingsSection.cpN34.test`, `GoalRing.a11y.test` | Mock do ⓘ | Item 3: só a montagem do teste. |
| `tutorialContent.test`, `tutorialAnchors.test`, `tutorialAnchors.cpR1.test`, `tutorialEnvironment.test` | Ver item 6 | Item 6. |
| `WeeklyReportScreen.cpN44.test` | `findByTestId` | Item 8. |
| `copyAndQueue.cpN23.test`, `registerCopy.cpR1.test`, `events.test` | `entry` | Item 10. |
| `redesign.guard.test` | Teste novo do importador do kit | Item 7. |
| `surfaceTokens.test` | Contraste da missão feita e dos quadros de meta | Itens 1 e 2. |

### Problemas futuros ligados aos ajustes

- **Quadro editável em meia largura**: os avisos de cada campo (`goal-field-*`) continuam dentro do campo, porque os testes os procuram ali. Por isso ocupam meia largura e quebram em mais linhas. Se ficarem apertados em 320 pt, a saída é levar o aviso para baixo da grade mantendo o vínculo com o campo, o que muda teste de comportamento e pede aprovação.
- **O tipo de dia do hero depende do card "Hoje"**: o hero não abre consulta porque o card "Hoje" já busca o dia da dieta. Se um dia o card sair da Home, o hook do hero passa a ser quem busca. Nada quebra, mas aparece uma requisição a mais.
- **O build antigo sem a etapa do hero**: até atualizar, quem está no build antigo faz o tour sem a etapa dos anéis. O modo novidades mostra `home.goals` depois da atualização.

## Roteiro de teste no aparelho (claro e escuro)

Repetir tudo nos dois temas (Ajustes do sistema → aparência). Fazer uma passada em inglês e outra com a fonte do sistema no máximo.

1. **Barra de abas**: o "+" no centro, com anel e sombra. A aba ativa fica legível nos dois temas. Tocar o "+" abre o painel.
2. **Home**: saudação em 2 linhas; o hero com kcal, barras de macro e gota de água muda ao registrar; a semana da sequência com hoje em destaque; missões, Quick Start, receita, geladeira e o banner de metas (se houver) aparecem.
3. **Painel do "+"**: "Seguir a minha dieta" em destaque; grade 2×N; cota "N de M" só no grátis.
   - Grátis: "Copiar de outro dia" com cadeado abre o paywall.
   - Pro: abre "Copiar de qual dia?", e escolher ontem copia para hoje.
   - Cancelar fecha sem copiar.
4. **Diário, aba Dia**:
   - segmentado Dia | Progresso | Listas; hero com "de X kcal" e a pílula faltam/acima;
   - refeições em cartões com kcal; "+" da refeição; arrastar para apagar;
   - água: 10 copos, "+250 ml" offline e online;
   - stack: check quadrado.
5. **Progresso e Listas**: só o segmentado mudou. Conferir que o resto continua igual.
6. **Minha dieta**: "‹ Listas"; hero com totais e diferença; cartões das refeições com hora e A/B/C; menu "…"; "+ Adicionar refeição"; Salvar.
7. **Editor de refeição**: nome e hora lado a lado; a roda de horário abre; abas de opção com a estrela na referência; Total/Por alimentos; ⓘ; o Salvar continua visível com o teclado aberto.
8. **Minhas metas** (Perfil → Metas):
   - "‹ Perfil" e os 3 modos em cartões com rádio;
   - Seguir a minha dieta: Base da meta lado a lado, trocar a base, aviso do piso âmbar, tipos de dia (Pro) e cadeado (grátis);
   - Manual: campos;
   - sem internet: modos travados e esmaecidos;
   - Salvar no rodapé.
9. **Tutorial**: rever o tour (Perfil → Rever tutorial). Os balões apontam para os mesmos elementos na Home, na barra, no Diário e em Minha dieta.
10. **Ajustes**:
    - **Missão**: concluir uma missão na Home e ver o bloco ficar verde, o ✓ aparecer e o anel completar.
    - **Hero da Home**: o ⓘ abre o guia. Com dieta Pro e tipo de dia hoje, o overline mostra "Seu dia · <tipo>"; sem tipo, só "Seu dia".
    - **Painel do "+"**: subtítulos em até 2 linhas, em pt-BR e en.
    - **Minhas metas, modo BLENDi**: grade 2×2 editável; tocar no quadro abre o teclado; "Próximo" avança na ordem; erro embaixo do quadro.
    - **Minhas metas, modos dieta e manual**: 4 quadros só de leitura que mudam com a base ou com o que se digita.
    - **Tela travada** (sem internet): o modo marcado fica nítido.
    - **Tutorial**: rever o tour e conferir a etapa "Seu dia" sobre o card do dia e o texto novo da sequência.
11. **Leitor de tela** (VoiceOver/TalkBack): voltar, "+", menus "…", lixeira, Relatório e rádios anunciam nome e estado.

## Não feito, conforme o pedido

Sem commit, sem `eas build` e sem mudanças em `eas.json` ou `app.json`. Nenhum valor de `.env` foi impresso.
