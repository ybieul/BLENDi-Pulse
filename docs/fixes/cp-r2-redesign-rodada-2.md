# CP-R2 — Redesign, rodada 2: Perfil, Pulse AI e Pantry, Blend e telas vizinhas da dieta

A rodada é só visual. Ficaram iguais:

- dados, navegação, API, banco, contrato e eventos de analytics;
- regras do grátis e do Pro;
- lógica da câmera.

Nenhuma biblioteca nova entrou. A única mudança de comportamento foi pedida pelo Gabriel: tocar no nível do Perfil abre a folha do nível (seção "Decisões", item 1).

Base: commit `e0c3d64` (CP-R1). Referência visual: `docs/design/redesign/*.dc.html`. Textos e números dos mockups são exemplo.

## Portões

Ao fim de cada fase rodaram `pnpm typecheck`, `pnpm lint` e as três suítes. Nenhuma fase terminou com falha.

| Momento | typecheck | lint | shared | API | mobile |
|---|---|---|---|---|---|
| Base (e0c3d64) | 0 | 0 | 648 | 2425 | 2467 (198 suítes) |
| Fase 0 — kit | 0 | 0 | 666 | 2425 | 2497 (199) |
| Fase 1 — Perfil | 0 | 0 | 668 | 2425 | 2497 (199) |
| Fase 2 — Pulse AI e Pantry | 0 | 0 | 668 | 2425 | 2497 (199) |
| Fase 3 — Blend | 0 | 0 | 668 | 2425 | 2497 (199) |
| Fase 4 — telas vizinhas da dieta | 0 | 0 | 668 | 2425 | 2497 (199) |
| Fase 5 — fechamento | 0 | 0 | 668 | 2425 | **2522 (201)** |

A API não mudou (2425 em todas as linhas). Os testes que entraram:

- **shared:** guarda e contraste dos tokens novos.
- **mobile:**
  - `surfaceKit.cpR2.test.tsx`, na Fase 0;
  - `tutorialAnchors.cpR2.test.tsx` (13) e `redesign.cpR2.themes.test.tsx` (12), na Fase 5.

---

## Fase 0: peças e tokens

### Peças novas do kit (`apps/mobile/src/components/surface/`)

Nenhuma peça busca dados ou traduz: todo texto chega pronto por prop. Todas estão no `index.ts` e na lista do kit da guarda.

| Arquivo | Exporta | Para quê |
|---|---|---|
| `IconButton.tsx` | `IconButton`, `Chip` | Botão só com ícone, sempre com 44 pt e `accessibilityLabel` obrigatório. Variantes `ghost`/`filled`, `selected` e tom. `Chip` é a sugestão em pílula |
| `ListGroup.tsx` | `ListGroup` | Título de seção com cartão de linhas (Perfil, histórico) |
| `SwitchRow.tsx` | `SwitchRow` | Linha com interruptor nas cores `switchOn`/`switchOff`/`switchThumb` |
| `CheckRow.tsx` | `CheckRow` | Linha com caixa de marcar, selo opcional (`tagTestID` vai no texto do selo) e divisória |
| `Notice.tsx` | `InlineNotice`, `NoticeCard` | Aviso em linha (props `title`, `accessibilityLabel`, `textTestID`) e cartão de aviso com ação |
| `SheetFrame.tsx` | `SheetFrame`, `SheetHandle`, `SheetTitle` | Moldura das folhas com alça, título e respiro do safe-area |
| `HeroStats.tsx` | `HeroStats`, `AvatarRing`, `PlanBadge` | Herói do Perfil: anel do avatar, selo do plano e números |
| `BadgeMedal.tsx` | `BadgeMedal`, `MedalArt` | Medalha das conquistas (desbloqueada ou bloqueada) |
| `ChatBubble.tsx` | `UserBubble`, `AiAvatar`, `AiMessage`, `AI_CARD_RADIUS` | Mensagens do Pulse AI |
| `RecipeArt.tsx` | `RecipeArt` | Arte da receita (copo em degradê), tamanhos `sm`/`lg` |
| `PhotoFrame.tsx` | `PhotoFrame` | Moldura da foto com rótulo e ação (Pantry) |
| `TimerRing.tsx` | `TimerRing`, `StepDots` | Anel do timer (tons running/done/idle) e pontos dos passos |

### Peças do R1 que ganharam opções (aditivas, padrão igual ao de antes)

- **OptionCard:** `role`.
- **PrimaryButton:** `tone`.
- **SegmentedControl:** ícone, selo, `size: 'touch'` (44 pt), `labelTestIDs` e `ownSlot`.
- **ListRow:** `detail`.
- **SettingRow:** `detail`.
- **APP_ICONS:** ícones novos, entre eles:
  - `newChat`, `expand`, `collapse`, `archive`;
  - `radioOn`, `radioOff`, `search`;
  - os das medalhas e dos controles do Blend.

### Tokens novos (`packages/shared/src/surfaceTokens.ts`)

Tudo aditivo: nenhum valor existente mudou, com uma exceção, `surface.recipe` (abaixo).

| Grupo | Tokens |
|---|---|
| `chat` | `welcomeLogo`, `countBadge`, `countBadgeInset`, `countBadgeFont`, `countBadgeFontOverflow`, `countBadgeMax` (o `chatEntryDistance` só mudou de lugar no arquivo) |
| `motion` | `takingLongerAfterSeconds` (8), `takingLongerFadeMs` (300), `countBadgeBounciness` (12), `cameraFocus*`, `timerDone*`, `timerPulse*`, `recipeHeaderEntry*`, `reminder*`, `star*`, `emptyEntryMs`, `emptyEntryScale` |
| `historySkeleton` | Medidas do esqueleto do histórico de conversas |
| `pantry` | `captureButton`, `captureBorder`, `captureIcon`, `galleryIcon`, `scansPillPaddingY`, `renewsShadowY`, `renewsShadowRadius`, `requestMinHeight`, `waitLogo`, `focusRing`, `focusRingBorder`, `noticeMaxWidth`, `noticeLineHeight` |
| `check` | `confidenceDot` |
| `timer` | `doneIconRatio` |
| `blend` | `ingredientCard`, `ingredientRadius`, `durationMinWidth`, `pulseMinWidth`, `star`, `stars`, `starGap` |
| `recipe` | Passou a `{ radius: 26, dot: 6, dotActive: 18 }`. As medidas do copo e o `photoHeight` foram para o `RecipeArt`, com os mesmos valores (o DailyRecipeCard do R1 ficou igual na tela) |

O contraste das cores usadas nesta rodada já é conferido pelo `surfaceTokens.test.ts`, nos dois temas:

- interruptor ligado e botão do interruptor;
- anel do timer, tom verde de concluído e tom vermelho com e sem fundo;
- aviso azul, rótulo sobre foto e medalhas;
- texto sobre o degradê principal, que cobre o selo de favoritos do Pulse AI.

---

## Mudanças por tela

### Fase 1: Perfil

#### Divisão do MeScreen

O `MeScreen.tsx` tinha 2387 linhas. Agora tem 537 e é só o orquestrador: busca, estado, folhas e ordem das seções. O resto foi para `apps/mobile/src/features/me/`:

| Arquivo | Linhas | Conteúdo |
|---|---|---|
| `meProfile.ts` | 114 | Tipos da resposta, `fetchUserProfile`, `pickReturnedTargets`, `formatDailyPulseTime`, `getGoalKey`, `getLanguageKey`, `getLocalDateKey` (funções puras, iguais às de antes) |
| `useProfilePhotoActions.ts` | 281 | Foto do perfil: câmera, galeria, envio e remoção |
| `useSettingEdit.ts` | 131 | Edição de uma configuração pela `EditSettingSheet` |
| `useWeeklyShare.ts` | 96 | Compartilhar o resumo semanal |
| `badgeIcons.ts` | 16 | `badgeIconOf`: nome do ícone salvo na conquista → chave do `APP_ICONS` |
| `sections/ProfileHeroSection.tsx` | 128 | Herói (avatar, nome, plano, números, nível). Âncora `me.level` |
| `sections/ProgressSections.tsx` | 74 | Linha do relatório semanal e conquistas. Âncoras `me.weeklyReport` e `me.badges` |
| `sections/SettingsSections.tsx` | 200 | Nutrição, app, conta e rodapé. Âncoras `me.nutritionGoals`, `me.allergies`, `me.modelGoal`, `me.preferences`, `me.replay` e `me.plan` (Pro) |
| `sections/PlanSections.tsx` | 116 | Convite para o Pro e avisos do perfil. Âncora `me.plan` (grátis) |

Saíram `components/me/BadgeCard.tsx` (trocado por `BadgeMedal`) e `screens/meScreen.layout.ts` (constantes de layout trocadas por tokens).

#### Telas e folhas do Perfil

- **Perfil:**
  - herói com anel do avatar, selo do plano e números;
  - seções em `ListGroup`;
  - conquistas em medalhas;
  - interruptores em `SwitchRow`.
- **LevelDetailSheet:**
  - passou para o kit;
  - corrigido (sem teste; ver "Análise de problemas futuros", item 13) o bug da barra de progresso, que elevava o progresso ao quadrado (progress²) e mostrava menos do que o real.
- **No kit:** LevelUpCelebration, BadgeDetailSheet, EditSettingSheet e DeleteAccountSheet.
- **ProfileNameScreen e AllergiesScreen:**
  - no kit;
  - o `AllergiesPicker` ganhou `appearance="surface"` e no onboarding continua como antes.
- **ManageStackScreen:**
  - no kit, com o interruptor nas cores da paleta;
  - o lixo é um `IconButton` com rótulo "Excluir · nome".
- **UnitSystemToggle:** só a pendência de fonte do R0 (seção "Decisões", item 8).

### Fase 2: Pulse AI e Pantry

#### Pulse AI

- **PulseAITabBar:** sobre o `SegmentedControl`.
- **PulseAIScreen:**
  - Cabeçalho:
    - rótulo "Conversa de hoje" (`pulseAi.todayConversation`, `pulse-ai-header-label`);
    - três `IconButton` ghost: nova conversa (`pulse-ai-new-conversation`), histórico (`pulse-ai-history-button`) e favoritos (`pulse-ai-favorites-button`).
  - Selo de favoritos:
    - animado pelos tokens `chat.countBadge*`;
    - acima de 9 mostra o texto de `pulseAi.favoritesBadgeOverflow`.
  - "Como usar" virou link em texto com 44 pt (`pulse-ai-how-to-use-button`).
  - O aviso do histórico virou `NoticeCard` com `CompactButton` (`pulse-ai-history-new-from-here`).
  - As sugestões das boas-vindas são `Chip` em linha com quebra (`pulse-ai-welcome-suggestion-N`).
  - O "está demorando" usa `motion.takingLonger*`, que antes eram números soltos.
- **ChatMessage, ChatInput, RecipeCard, UsageIndicator e ChatMessageSkeleton:** no kit.
- **HowToUseSheet e PantryHowToUseSheet:** `SheetFrame`.
- **AgeConfirmationSheet e AllergyConfirmationSheet:**
  - folha do kit com respiro do safe-area;
  - dois `SecondaryButton` iguais;
  - o véu continua sem fechar a folha;
  - a de alergia tem ícone de aviso vermelho e borda `tones.red.bg`;
  - testIDs mantidos.
- **ConversationHistoryScreen:**
  - `ScreenGlow` e `ScreenTitle` com voltar;
  - cada conversa é um `ListRow` (`conversation-history-{id}`) com:
    - ícone;
    - tempo no detalhe;
    - "N mensagens" no plural;
    - chevron;
  - esqueleto por `historySkeleton`;
  - vazio e erro com ícone e `SecondaryButton`.
- **FavoritesListScreen:**
  - no kit, `StaleDataIndicator` mantido;
  - entrada do vazio por `motion.emptyEntry*`.
- **FavoriteCard:**
  - `RecipeArt sm`, `MacroChips` e prévia dos ingredientes;
  - `PrimaryButton` (`favorite-start-blend-{id}`);
  - botões de carrinho, compartilhar e coração. O coração não tinha rótulo e agora tem: `favorites.removeA11y`.
- **DailyRecipeCard (R1):** usa `RecipeArt size="lg"` com as mesmas medidas. Nada muda na Home.

#### Pantry

O visual do `PantryScannerScreen` foi reescrito. A lógica ficou igual.

- **Permissão:**
  - ícone grande e aviso em linha;
  - `PrimaryButton` e `SecondaryButton`.
- **Câmera:**
  - o fundo escuro fixo continua, agora pelos tokens `pantry.*` e com `AppIcon`;
  - o fechar da última prévia passou de 36 para 44 pt.
- **Ingredientes:**
  - Cabeçalho com voltar, título e link "Como usar" (`pantry-how-to-use-button`).
  - `PhotoFrame` (`pantry-photo-frame`), cuja ação refazer (`pantry-retake`) chama o mesmo `handleScanAgain`.
  - Aviso do regenerar (`pantry-regenerate-notice`).
  - Contagens no plural (`pantry-found-count`, `pantry-checked-count`).
  - Lista:
    - cartão com `IngredientCheckItem`;
    - itens adicionados com caixa marcada e botão de remover;
    - "Outros itens" com os ícones de abrir e fechar.
  - Campos na cor `palette.field`, com `CompactButton` de adicionar e pílulas do líquido.
  - Botão de gerar (`pantry-generate-button`), com o aviso de scans à parte (`pantry-scan-notice`).
- **Receitas:** `SecondaryButton` para editar e para escanear de novo.
- **IngredientCheckItem:**
  - passou para o `CheckRow`, com divisória e ponto para a confiança média;
  - a animação de mola ao marcar saiu.
- **PantryCamera:**
  - só tokens:
    - botão da lente = `sizes.touchTarget`;
    - anel do foco = `pantry.focusRing`/`focusRingBorder`;
    - durações em `motion.cameraFocus*`;
  - `fontFamily` no `lensTextActive` (pendência do R0).

### Fase 3: Blend

- **TimerCircle:**
  - a contagem ficou igual, o desenho foi para o `TimerRing` (`blend-timer-ring`);
  - no fim, o anel fica verde cheio com ✓;
  - dígitos em `fonts.mono` 500.
- **TimerControls:**
  - −5 e +5 viraram `IconButton` com rótulo (`blend.adjustMinus`/`adjustPlus`, `blend-adjust-minus`/`-plus`). Antes não tinham rótulo;
  - duração em mono, com `blend.durationA11y` no leitor de tela;
  - `PrimaryButton` para iniciar (`blend-start`) e parar (`blend-stop`).
- **StepModeView:**
  - `StepDots` (`blend-step-dots`) e contador;
  - texto do passo como cabeçalho;
  - botão Pulsar (`blend-pulse`) com rótulo e `accessibilityValue` com o contador;
  - `SecondaryButton` Voltar e `PrimaryButton` Avançar.
- **ActiveRecipeHeader:**
  - `RecipeArt sm` com botão de remover sobre um círculo `photoLabel` (`blend-remove-recipe`, rótulo `blend.removeRecipe`);
  - macros, ingredientes em quadrinhos e instrução;
  - o título saiu do componente e foi para a tela.
- **RatingBottomSheet:**
  - folha do kit, título centralizado;
  - estrelas com 44 pt, cada uma com rótulo no plural (`blend.rateStar`, `blend-rate-N`). Antes não tinham;
  - pular: `blend-rate-skip`.
- **CleaningReminder:** `NoticeCard` de aviso com `CompactButton` âmbar (`blend-mark-cleaned`).
- **BlendScreen:**
  - `ScreenGlow`;
  - fileira do voltar com o nome da aba de origem (`blend-back`);
  - overline "modelo · volume" (`blend.overline`; só o modelo quando a posse é "nenhum" ou "outro");
  - título = nome da receita ou "Blend";
  - `SegmentedControl` do modo (`blend-mode`, 44 pt) na âncora `blend.modeToggle`;
  - erro com aviso vermelho e botão de tentar de novo.

### Fase 4: telas vizinhas da dieta

- **DietMealEditorScreen (R1) e DietMealPreviewScreen:** ✓ nos chips "Vale para" marcados e no "Todos os dias". O cadeado do Pro tem prioridade sobre o ✓.
- **As 9 telas** (DietTargets, DietDayTypes, SavedMealEditor, DietMealPreview, DietDeviation, SavedMeals, UserFoods, FoodPicker, UserFoodForm):
  - Ionicons → `AppIcon`;
  - `overlay.*` e `brand.pulse` → paleta (`divider`, `accentBg`, `accentText`, `pillOnText`).
- **UserFoodListParts e ProLockBadge:**
  - mesma troca;
  - são peças compartilhadas com o R1 e o fluxo de registro (seção "Decisões", item 9).
- Os botões só com ícone dessas telas já tinham rótulo e 44 pt (`form.iconButton`).

### Fase 5: fechamento

- `tutorialAnchors.cpR2.test.tsx`:
  - confere, pelo código, que cada âncora está no arquivo certo (seções do Perfil, PulseAIScreen, PulseAITabBar, Blend, DietMealPreview, DietItemsEditor);
  - confere que o `MeScreen` não tem âncora própria;
  - cruza o roteiro do tour com as telas;
  - monta de verdade a âncora `pulseAi.pantryTab`.
- `redesign.cpR2.themes.test.tsx` renderiza nos dois temas, conferindo rótulo, 44 pt e cor de borda certa, os seguintes componentes:
  - TimerControls e o Pulsar do StepModeView;
  - estrelas da avaliação e botões do FavoriteCard;
  - IngredientCheckItem;
  - confirmações de alergia e de idade.
- Acessibilidade conferida:
  - **botões só com ícone:** o `IconButton` exige rótulo no tipo. Os que faltavam (±5, estrelas, desfavoritar, remover receita) ganharam rótulo.
  - **44 pt:**
    - `IconButton`, `SegmentedControl size="touch"` e estrelas;
    - fechar da última prévia do Pantry;
    - link "Como usar".
  - **interruptores:** o `Switch` nativo informa ao leitor o papel e o estado (ligado/desligado). Os dois usos (`SwitchRow` e ManageStack) têm rótulo.
  - **contraste:** coberto pelo `surfaceTokens.test.ts` (seção "Tokens novos").
- Pendências de fonte do R0 (seção própria abaixo).

---

## Guarda (nada hardcoded)

`packages/shared/src/redesign/redesign.guard.test.ts` ganhou:

- as peças novas do kit;
- os blocos "Rodada 2 · Fase 1" a "Fase 4", com todo arquivo redesenhado.

Os blocos incluem, além das telas, as folhas, as seções do Perfil, os componentes do Blend e do Pulse AI, as peças compartilhadas da dieta e o `DietQuotaLine`.

Nas telas listadas a guarda reprova:

- número de layout, cor e texto JSX literal;
- `@expo/vector-icons` fora do `icons.tsx`;
- nome de chave de fonte;
- `fontWeight` sem `fontFamily`.

Ficaram de fora dos tokens, por serem lógica da câmera (decisão 7): `LENS_ANIMATION_MS` (220) e `TAP_MAX_DURATION_MS` (250), na `PantryCamera`.

## Testes alterados e por quê

Nenhum teste de comportamento mudou. Os quatro abaixo eram visuais ou dependiam da estrutura antiga.

| Teste | O que mudou | Por quê |
|---|---|---|
| `screens/MeScreen.test.tsx` | Ordem esperada das linhas | O Perfil segue a ordem das seções do mockup. As linhas e as ações são as mesmas |
| `components/surface/surfaceKit.cpR2.test.tsx` (CheckRow) | Confere o `tagTestID` no texto do selo (children e cor) | O testID foi do contêiner para o `Text`, para o `IngredientCheckItem` manter o testID antigo no texto |
| `components/blend/StepModeView.test.tsx` | O mock do `useColors` devolve `lightColors` | O mock tinha paleta parcial, sem as cores `surface.*` que o kit lê |
| `features/register/register.cpN22.test.tsx` | O mock do `ActiveRecipeHeader` devolve uma `View` vazia (`receita-ativa-cabecalho`) | O título da receita foi para a BlendScreen. Com o mock antigo, "Verde" aparecia duas vezes |

## Textos novos (pt-BR e en)

São 50 linhas novas em cada idioma, todas nos dois arquivos, nos grupos `blend`, `pulseAi`, `pantryScanner`, `favorites` e `me`. Os plurais usam `_one`/`_other` com `count` numérico:

- `blend.rateStar`;
- `pulseAi.historyMessages`;
- `pantryScanner.foundCount` e `checkedCount`.

Nenhum texto que já existia mudou de conteúdo.

## Decisões tomadas durante a rodada

1. **Nível abre a folha.** No Perfil, tocar no nível abre a `LevelDetailSheet`. Antes isso não acontecia: o prompt tratava como comportamento existente, e o Gabriel corrigiu isso na revisão. É a única mudança de comportamento da rodada, e o Gabriel aprovou.
2. **A foto do Pantry não aparece.** O mockup mostra a foto na moldura. O app apaga a foto depois de comprimir e enviar, por privacidade. O `PhotoFrame` mostra só o rótulo e a ação de refazer. Para mostrar a foto seria preciso guardá-la, e isso muda o comportamento.
3. **O aviso de scans fica fora do botão.** O botão "Gerar receitas" mostra só a ação. O "restam N scans" vai num aviso logo abaixo (`pantry-scan-notice`), para o texto do botão não quebrar em duas linhas com fonte grande.
4. **"Vai para o Diário" não entrou no Blend.** O mockup mostra a refeição de destino no topo. O `mealSlot` só é calculado quando o blend termina. Mostrar antes exigiria calcular a refeição mais cedo, o que muda a lógica.
5. **Pulsar só no modo Passos.** O mockup mostra o botão no timer também. No app, o pulso existe só no modo Passos e ficou assim.
6. **"Faltam N s" não foi feito.** Exigiria um texto que conta o tempo junto do timer. O anel e os dígitos já mostram isso.
7. **O RecipeCard mantém carrinho e compartilhar.** O mockup não tem esses botões. Tirá-los removeria funções.
8. **UnitSystemToggle fora do segmentado.** O prompt pedia o segmentado do kit. O componente só aparece no onboarding e no CompleteProfile, que são da rodada 3 e estão fora do escopo. Recebeu só a correção de fonte do R0.
9. **ProLockBadge e UserFoodListParts mudam um pouco no R1.** São peças compartilhadas. Nas telas do R1 e no fluxo de registro mudam só a cor do cadeado e a do indicador de carregando, que passaram de `brand.pulse`/`overlay` para a paleta. Medidas e textos ficaram iguais.
10. **DailyRecipeCard → RecipeArt.** O copo da Home passou a vir da peça nova, com as mesmas medidas. Assim existe um só desenho de copo.
11. **MacroChips compartilhado.** O FavoriteCard e o ActiveRecipeHeader usam o `MacroChips` que já existia. As pílulas compactas do mockup não viraram uma segunda peça.
12. **IngredientCheckItem sem a mola.** A animação de mola ao marcar saiu: o `CheckRow` marca na hora, como as outras listas do kit.

## Divergências do mockup

| Tela | Mockup | App | Motivo |
|---|---|---|---|
| Pantry, ingredientes | Foto na moldura | Moldura sem a foto | Decisão 2 |
| Pantry, botão | Contagem de scans no botão | Aviso abaixo do botão | Decisão 3 |
| Blend | Linha "Vai para o Diário" | Não existe | Decisão 4 |
| Blend, timer | Pulsar e "faltam N s" | Só no modo Passos, sem "faltam" | Decisões 5 e 6 |
| Pulse AI, receita | Sem carrinho e compartilhar | Mantidos | Decisão 7 |
| Pulse AI | Botões de continuação depois da receita | Não criados | Decisão 4 do prompt |
| Favoritos e Blend | Pílulas compactas de macro | `MacroChips` existente | Decisão 11 |
| Perfil | Linha "Preferências de dieta" | Não existe | Fora do escopo (seção seguinte) |
| Unidades | Segmentado | Toggle antigo | Decisão 8 |
| Textos e números | Exemplos | Vêm do i18n e dos dados | O prompt diz que são exemplo |

## Pendências de fonte do R0

- **Resolvidas nesta rodada:**
  - `fontFamily` que faltava no `lensTextActive` (PantryCamera) e no `UnitSystemToggle`;
  - as telas da rodada com `fontWeight` sem família, que agora a guarda barra.
- **Sobram 5 estilos com nome de chave de fonte** (`DMSans_400Regular`/`DMSans_500Medium`), todos em arquivos da rodada 3, que o prompt proíbe tocar:
  - `screens/auth/LoginScreen.tsx:258`;
  - `screens/auth/RegisterScreen.tsx:542`;
  - `components/ui/AuthInput.tsx:285`;
  - `components/ui/AuthButton.tsx:161`;
  - `components/ui/GoogleSignInButton.tsx:112`.

  Na rodada 3 trocar por `fonts.body` + `fontWeights.regular`/`medium`. Depois disso o `useFonts` vira só reserva (ver `cp-r0-fontes-android.md`, seção 6).

## Pendências para a rodada 3

- **Onboarding:** inclui o `UnitSystemToggle` no segmentado do kit e o `AllergiesPicker` com `appearance="surface"`.
- **Login, Cadastro, AuthInput, AuthButton e GoogleSignInButton:** inclui as 5 fontes acima e o `AuthInput` que o `PersonNameFields` ainda usa.
- **Paywall (UpgradeScreen):** o convite para o Pro no Perfil já está no kit e o paywall ainda não.

### Preferências de dieta (fora do escopo, a pedido do Gabriel)

O mockup do Perfil tem a linha "Preferências de dieta", que abre a escolha do estilo de alimentação. Hoje isso não existe fora do onboarding.

- **O que existe hoje:**
  - a escolha é feita uma vez, no `OnboardingDietScreen`, e salva no perfil do usuário;
  - o Perfil não mostra a preferência nem deixa mudá-la;
  - não há rota de edição fora do onboarding.
- **Por que ficou de fora:**
  - seria uma tela ou folha nova e uma linha nova no Perfil;
  - a gravação precisa ser conferida no servidor: se o `PATCH` do perfil aceita o campo fora do onboarding e o que muda nas recomendações e no Pulse AI quando ele muda;
  - é mudança de comportamento, e o prompt proíbe.
- **Proposta para um CP próprio, depois do redesign** (decisão do Gabriel na revisão):
  1. Linha "Preferências de dieta" no grupo Nutrição do Perfil (`SettingsSections`), com o valor atual no `detail`, como "Alergias".
  2. Folha com a mesma lista de opções do `OnboardingDietScreen`, em `OptionCard role="radio"`. A lista sai do onboarding para um arquivo comum, para não haver duas cópias.
  3. Gravar pelo mesmo caminho do onboarding, depois de confirmar no servidor que o campo pode ser alterado depois.
  4. Decidir com o produto se mudar a preferência:
     - invalida o cache das receitas do dia e as sugestões do Pulse AI;
     - deve gerar um evento de analytics. Hoje não há, e evento novo é mudança de contrato.
  5. Âncora do tutorial: se a linha entrar no tour, criar `me.dietPreferences` e subir a versão do tutorial, como no R1 (v5).
  6. Testes: a linha mostra o valor atual, a folha grava e o onboarding continua igual.

## Roteiro no aparelho

Fazer com **tema claro e escuro**, com o **app em inglês** e com a **fonte do sistema no maior tamanho**.

1. **Perfil:**
   - herói, nível (tocar abre a folha e a barra mostra o progresso certo) e conquistas (tocar abre o detalhe);
   - interruptores (o leitor de tela diz ligado/desligado);
   - editar nome, alergias e metas;
   - excluir conta: só abrir e cancelar;
   - grátis e Pro: o `me.plan` aparece no lugar certo em cada um.
2. **Tutorial do Perfil:**
   - "Rever tutorial" percorre todas as âncoras `me.*` sem pular nenhuma;
   - "Minhas metas" mostra o texto novo (card Seu dia, sem anéis);
   - quem já viu o tour v5 recebe "Minhas metas" no modo novidades (v6).
3. **Pulse AI:**
   - nova conversa, histórico e favoritos;
   - o selo mostra "9+" com 10 ou mais favoritos;
   - sugestões quebram linha com fonte grande;
   - confirmações de idade e alergia: o véu não fecha;
   - "Como usar";
   - aba Pantry.
4. **Pantry:**
   - permissão negada e concedida;
   - foco ao tocar;
   - fechar a última prévia (44 pt);
   - lista com "Outros itens", adicionar e remover;
   - gerar com e sem scans restantes; regenerar.
5. **Blend:**
   - abrir de cada aba e conferir o voltar;
   - overline com e sem liquidificador;
   - timer até o fim (anel verde + ✓);
   - ±5, modo Passos com Pulsar, avaliação com estrelas, lembrete de limpeza.
6. **Dieta:**
   - ✓ nos chips "Vale para" e o cadeado tem prioridade;
   - alimentos meus, refeições salvas, metas, tipos de dia e desvio;
   - no R1, o cadeado e o carregando na cor nova.
7. **Fonte grande:**
   - nenhum botão corta o texto;
   - o selo do favorito não estoura o círculo;
   - os dígitos do timer cabem no anel.

---

## Análise de problemas futuros

A obs. do Gabriel pedia para olhar, além do escopo, o que pode quebrar depois. Os itens estão em ordem de risco.

1. **A âncora `me.plan` está em dois arquivos.**
   - Está no `SettingsSections` (Pro) e no `PlanSections` (grátis).
   - São exclusivas: só uma é montada por vez.
   - **Risco:** uma mudança que mostre as duas (um banner do Pro para quem é grátis, por exemplo) registra a mesma âncora duas vezes, e o tour aponta para a errada.
   - **Defesa:** o teste de âncoras confere que existem as duas e só elas. Quem mudar a regra do plano precisa rever o teste.
2. **~~No teste de âncoras, o `id` precisa ser a primeira prop da `<TutorialAnchor>`.~~** Resolvido nos ajustes (A4): os testes do R1 e do R2 leem as âncoras pela árvore do TypeScript.
3. **A ordem do tour do Perfil depende da ordem das seções.** O `MeScreen` ficou só como orquestrador. Mudar a ordem das seções no JSX muda a ordem em que o tour rola a tela, sem quebrar teste.
4. **~~`me.goals` ainda fala em "anéis".~~** Resolvido nos ajustes (A5): roteiro v6, `me.myGoals` no lugar de `me.goals`. Nesta seção dizia que o R1 trocou os anéis da Home por "quadros", mas foi por barras, no card Seu dia. Os quadros ficam na tela Minhas metas.
5. **Testes de componentes com folha precisam do mock do safe-area.** O `SheetFrame` lê os insets, e sem o mock o render falha. Qualquer teste novo de folha precisa do mock, como nos testes desta rodada.
6. **Testes que importam o `auth.store` leem a configuração da API.** O FavoriteCard importa o `auth.store`. Sem mock, o teste tenta ler a URL da API e falha. O teste de temas simula o `../../store/auth.store`, e testes novos de componentes ligados ao login devem fazer o mesmo.
7. **~~Conquistas sem ícone escolhido.~~** Resolvido nos ajustes (A2): cada conquista de `BADGE_DEFINITIONS` tem ícone próprio, e um teste falha quando falta. Continua valendo: o dado da conquista ainda guarda o nome antigo do Ionicons em `icon`, que o redesign não lê. Remover o campo quando nenhuma tela antiga o usar.
8. **Durações da câmera fora dos tokens.** `LENS_ANIMATION_MS` e `TAP_MAX_DURATION_MS` ficaram no arquivo por serem lógica da câmera, e a guarda passa por estarem em constantes do módulo. Se a câmera for redesenhada, decidir se viram tokens.
9. **Constantes lidas em worklet.** Durações usadas dentro de worklet (anel do foco, timer) foram copiadas do token para constantes do módulo, porque o worklet não acessa o objeto `surface` inteiro. Quem mudar o token não precisa fazer nada, porque a cópia é feita ao carregar. Ler `surface.motion.x` direto dentro do worklet quebra no aparelho, e os testes não pegam.
10. **Aviso de `act()` na avaliação.** A animação de entrada das estrelas gera um aviso de `act()` no teste de temas. Não falha, mas polui a saída. Se o jest passar a tratar avisos como erro, simular o `Animated` nesse teste.
11. **Mocks parciais do `useColors`.** O `StepModeView.test` quebrou porque o mock tinha só parte da paleta. Mocks devem devolver `lightColors`/`darkColors` inteiros: toda peça nova do kit lê `colors.surface.*` e quebra um mock parcial.
12. **O `count` do i18next precisa ser número.** Com texto, o plural escolhe a forma errada sem erro. Os plurais novos recebem número, e uma prop `count` vinda da API como texto precisa de `Number()`.
13. **~~A correção da barra do nível não tem teste.~~** Resolvido nos ajustes (A1): a folha usa o `ProgressBar` do kit, e um teste confere a largura final.
14. **Rótulos que faltavam.** ±5, estrelas, desfavoritar e remover receita não tinham rótulo. O `IconButton` exige rótulo no tipo, e agora a guarda também barra `Pressable`/`Touchable*` só com `AppIcon` sem `accessibilityLabel` (A3).
15. **Peças compartilhadas mudam telas de outras rodadas.** ProLockBadge e UserFoodListParts mudaram de cor também nas telas do R1. Antes de mudar uma peça da dieta, procurar todos os usos (`grep -rn NomeDaPeca apps/mobile/src`) e anotar no relatório.

---

## Ajustes depois da revisão

Revisão do Gabriel: typecheck limpo, shared 668/668, mobile 2522/2522, e nenhuma função do Perfil sumiu. Ele corrigiu um ponto: o nível abrir a folha não era comportamento existente. Mesmo assim, a mudança ficou aprovada (seção "Decisões", item 1).

As regras dos ajustes são as mesmas da rodada:
- só visual e nada hardcoded;
- portão completo no fim;
- sem commit e sem eas.

### Portão dos ajustes

| typecheck | lint | shared | API | mobile |
|---|---|---|---|---|
| 0 | 0 | 671 (+3) | 2425 | 2538 (+16), 203 suítes (+2) |

- **shared (+3):**
  - +2 da regra nova da guarda (a amostra e os arquivos);
  - +1 de `me.myGoals` no roteiro.
- **mobile (+16):**
  - +4 da folha do nível;
  - +10 das conquistas;
  - +2 da leitura das âncoras pela árvore.

### A1. Folha do nível no `ProgressBar` do kit

- **`ProgressBar` (`components/surface/Progress.tsx`):**
  - ganhou a prop opcional `animationMs`. Com ela, a parte cheia cresce de 0 até a fração ao montar e acompanha quando a fração muda;
  - o valor animado é a própria fração, e a parte cheia e a vazia dividem o trilho por `flex`, como na versão estática;
  - sem a prop, a barra é a mesma do R1, então os outros usos não mudam.
- **`LevelDetailSheet`:**
  - a barra feita à mão e a animação própria saíram;
  - agora é `<ProgressBar fraction={levelInfo.progress} animationMs={motion.levelSheetBarMs} … testID="level-detail-progress">`, com a mesma cor (`accentText`), o mesmo trilho (`track`), a mesma altura (`levelSheet.barHeight`) e a mesma duração.
- **Teste novo `components/gamification/levelDetailSheet.cpR2.test.tsx`:**
  - com 25%, 50% e 75% de progresso, a barra começa vazia e, ao fim da animação (timers falsos), a parte cheia ocupa a mesma porcentagem;
  - também confere cor, trilho e altura;
  - foi conferido que o teste **falha** com o bug antigo: animando até progress², 50% aparece como 25%.
- **Outras barras animadas fora do kit:** procurei interpolações com `%` e larguras ou alturas animadas no app todo. Nenhuma outra tem o problema:

  | Arquivo | Como anima | Situação |
  |---|---|---|
  | `components/track/HydrationSection.tsx` (gráfico da água) | Anima a altura em px até o valor final. A interpolação só inverte o `y` (mesma escala) | Certo |
  | `screens/onboarding/OnboardingBuildingPlanScreen.tsx` (anel) | Anima de 0 a 1 e mapeia uma vez para o `dashOffset` | Certo (rodada 3) |
  | `components/ui/GoalRing.tsx` | Anima direto até o `dashOffset` final | Certo |
  | `components/gamification/LevelDetailSheet.tsx` | Era progress² | Corrigido (acima) |

  Nada para corrigir nas telas já redesenhadas, além da folha do nível.

### A2. Conquistas com ícone escolhido

- **Mapa (`features/me/badgeIcons.ts`):**
  - virou exportado (`BADGE_ICONS`) e cobre todas as conquistas de `BADGE_DEFINITIONS`;
  - as quatro de modelo ganharam ícone próprio no `APP_ICONS`:

    | Conquista | Chave | Ionicons |
    |---|---|---|
    | `blendi_model_burst` | `badgeModelBurst` | `flame-outline` |
    | `blendi_model_proplus` | `badgeModelProPlus` | `diamond-outline` |
    | `blendi_model_steel` | `badgeModelSteel` | `shield-outline` |
    | `blendi_model_lite` | `badgeModelLite` | `leaf-outline` |

- **Fallback:**
  - a chave `badgeModel` (`cafe-outline`), que as quatro dividiam, saiu;
  - no lugar entrou `badgeFallback` (`ribbon-outline`), só para um id que o servidor mande antes de o app conhecê-lo.
- **Teste novo `features/me/badgeIcons.cpR2.test.ts`:**
  - cada conquista de `BADGE_DEFINITIONS` está no mapa e não cai no fallback;
  - o mapa não guarda conquista que não existe;
  - não há duas conquistas com o mesmo desenho;
  - o fallback não é usado por nenhuma conquista conhecida.
- Os nomes dos ícones são tipados (`IoniconName`), então um nome errado falha no typecheck.

### A3. Guarda: botão só com ícone precisa de rótulo

Regra nova em `packages/shared/src/redesign/redesign.guard.test.ts` ("CP-R2 — guarda do redesign: acessibilidade"), pela árvore do TypeScript.

- **O que a regra barra:** nos arquivos listados (kit e telas), um `Pressable`, `TouchableOpacity`, `TouchableHighlight` ou `TouchableWithoutFeedback` sem `accessibilityLabel` não vazio, quando o conteúdo é só um `AppIcon`. Conta como conteúdo só um `AppIcon`:
  - o `AppIcon` direto;
  - o `AppIcon` dentro de um único invólucro;
  - um condicional em que os dois lados são `AppIcon`.
- **O que não conta como rótulo:** espalhar props (`{...rest}`). O rótulo tem de estar escrito no botão.
- **Teste da própria regra:**
  - a amostra pega os 5 casos errados: sem rótulo, com invólucro, condicional, rótulo vazio e só espalhado;
  - deixa passar os 3 certos: com rótulo, ícone com texto e só texto.
- **Resultado nos arquivos de hoje:** nenhum caso. Conferido que a regra tem alvo: os arquivos do app têm 30 botões com ícone, e todos já têm rótulo.

### A4. Testes de âncoras pela árvore do TypeScript

- **Ajudante novo `apps/mobile/src/testUtils/tutorialAnchorIds.ts`:**
  - lê as `<TutorialAnchor>` de um arquivo pela árvore do TypeScript, como o `fonts.guard.test.ts`;
  - aceita o `id` em qualquer posição e em várias linhas, como `id="x"`, `id={'x'}` ou `` id={`x`} ``;
  - ignora comentários;
  - um `id` que não dá para ler pelo código (variável, condicional) ou uma âncora sem `id` falha com o arquivo e a linha.
- Os testes `tutorialAnchors.cpR1.test.tsx` e `tutorialAnchors.cpR2.test.tsx` trocaram a busca por texto pelo ajudante. O que eles conferem não mudou.
- O cpR2 ganhou 2 testes do próprio ajudante: ordem das props, várias linhas, formas literais, comentário e erro com arquivo e linha.

### A5. Tutorial v6: "Minhas metas" sem os anéis

- **Roteiro:**
  - `contentVersion` 5 → 6;
  - `me.goals` foi para `TUTORIAL_RETIRED_STEP_IDS`, e a API continua aceitando esse id no PATCH do progresso, porque lê a lista do shared;
  - entrou `me.myGoals` (`addedInVersion: 6`) na mesma posição (`order` 650, tela Me, tema profile).
- **Texto novo:**
  - **pt-BR:** "Escolha como as metas do dia são definidas: o BLENDi calcula pelo seu corpo e objetivo, elas seguem a dieta de Minha dieta, ou você digita. O card Seu dia no Início, com as barras de proteína, carboidratos e gordura, segue essas metas, e Minhas metas mostra cada uma de hoje."
  - **en:** "Choose how your daily targets are set: BLENDi calculates them from your body and goal, they follow the diet in My Diet, or you type them yourself. The Your Day card on Home, with the bars for protein, carbs and fat, follows these targets, and My Goals shows each one for today."
- **Sobre "card do dia com barras e quadros":** as barras ficam no card Seu dia da Home. Os quadros (`GoalTile`) ficam na tela Minhas metas. O texto põe cada um no seu lugar.
- **A âncora continua `me.nutritionGoals`:**
  - O R1 trocou a âncora porque o elemento da Home mudou de forma (anéis → barras), seguindo a regra do CP-D2.
  - Aqui a linha do Perfil não mudou de forma. Uma âncora nova faria todo build anterior ao R2 pular "Minhas metas".
  - O custo: um build anterior ao R1, que ainda tem os anéis na Home, mostra o texto novo, que fala do card com barras.
  - Se o Gabriel preferir o comportamento do R1 (pular nesses builds), basta trocar a âncora da linha e a do passo por uma nova.
- **Modo novidades:** quem já viu o v5 recebe "Minhas metas" como novidade, como aconteceu com `home.goals` no R1.
- **Descrição do tema Início** (fora do roteiro, no i18n):
  - **pt-BR:** "Nível, água, anéis, sequência…" → "Nível, água, seu dia, sequência…"
  - **en:** "Level, water, rings, streak…" → "Level, water, your day, streak…"
- **Teste (`packages/shared/src/tutorial/tutorialContent.test.ts`):**
  - versão 6 e `V6_STEP_IDS`;
  - caso novo: `me.goals` aposentado, `me.myGoals` com a mesma âncora, posição e tela, o texto do card Seu dia, e nenhuma etapa da Home ou do Perfil falando em anéis.

### Testes alterados nos ajustes e por quê

| Teste | O que mudou | Por quê |
|---|---|---|
| `packages/shared/src/tutorial/tutorialContent.test.ts` | `contentVersion` 5 → 6. `me.myGoals` entra como versão 6 na conferência de `addedInVersion` | Pedido do Gabriel (A5). A regra de versão do roteiro é a mesma |
| `tutorialAnchors.cpR1.test.tsx` e `tutorialAnchors.cpR2.test.tsx` | Busca por texto → ajudante pela árvore | Pedido do Gabriel (A4). As âncoras esperadas são as mesmas |

Nenhum teste de comportamento mudou.

### Aceitos como estão (revisão)

- Foto do Pantry fora da moldura.
- Aviso de scans abaixo do botão.
- Sem "Vai para o Diário" e sem Pulsar no timer.
- Carrinho e compartilhar no card de receita.
- UnitSystemToggle para a rodada 3.
- Check do Pantry sem a mola.
- Cadeado e carregando do R1 na cor da paleta.
- Preferências de dieta num CP próprio, depois do redesign.
