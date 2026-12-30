# CP-R9 — Fechamento do redesign: listas de compras, folhas, avisos, tutorial, limpeza e guarda no app inteiro

A rodada é só visual, como as anteriores. Ficaram iguais:

- dados, navegação, API, banco, contrato e eventos;
- regras do Pro e do grátis, preferências de dieta, fila offline e limites;
- tempos e regras de quando cada aviso aparece ou some.

Nenhuma biblioteca nova entrou. Os cards de compartilhar e a ShareFormatSheet não foram tocados (decisão 8). O desenho do Progresso e do Relatório não mudou: só o fundo (decisão 2) e ícones trocados pelo mesmo desenho, vindo do mapa.

Base: commit `0244ce8` (CP-R3). Os ajustes pedidos na revisão estão na seção "Ajustes", no fim. Sem commit e sem `eas build`. `eas.json` e `app.json` não foram tocados.

## Portões

Ao fim de cada fase rodaram `pnpm typecheck`, `pnpm lint` e as três suítes. Nenhuma fase terminou com falha.

| Momento | typecheck | lint | shared | API | mobile |
|---|---|---|---|---|---|
| Base (0244ce8) | 0 | 0 | 684 | 2425 | 2635 (209 suítes) |
| Fase 1 — listas de compras | 0 | 0 | 684 | 2425 | 2651 (210) |
| Fase 2 — folhas, avisos, anéis, tutorial e navegadores | 0 | 0 | 688 | 2425 | 2661 (211) |
| Fase 3 — limpeza | 0 | 0 | 688 | 2425 | 2645 (211) |
| Fase 4 — guarda no app inteiro | 0 | 0 | 689 | 2425 | 2645 (211) |
| Fase 5 — fechamento | 0 | 0 | 689 | 2425 | 2668 (213) |
| Ajustes (seção no fim) | 0 | 0 | **691** | 2425 | **2673 (213)** |

A API não mudou: 2425 testes em todas as linhas.

As contas do mobile batem:

- **Fase 1:** +16 (`shoppingLists.cpR9.test.tsx`, 8 casos × 2 temas).
- **Fase 2:** +10 (`notices.cpR9.test.tsx`, 5 × 2).
- **Fase 3:** −19 do `AuthInput.test.tsx`, apagado junto com o componente; +3 do `proBenefits.cpR9.test.ts`.
- **Fase 5:** +15 (`tutorialAnchors.cpR9.test.tsx`) e +8 (`sheets.cpR9.test.tsx`, 4 × 2).

No shared:

- **Fase 2:** +4 de contraste (faixa de conexão, e toast com o balão, nos dois temas).
- **Fase 4:** +1. Saíram 3 testes da regra "AuthInput/AuthButton só onde já estavam" e 2 da lista de arquivos ("a lista aponta para arquivos que existem" e "quem importa o kit está na lista"). Entraram 3 de "peças apagadas não voltam" e 3 da cobertura por pasta ("pega o app inteiro", "nenhum arquivo fora das pastas cobertas" e "telas de teste só em teste").

---

## Mudanças por área

### Fase 1 — Listas de compras (decisão 1)

Seguem a linguagem de Minha dieta: título grande, um cartão por lista, itens na linha com check do kit (a mesma do Pantry), e botões, campos e folhas do kit. Criar, renomear, arquivar, apagar, marcar, importar dos favoritos e adicionar a partir da receita continuam iguais, assim como os limites grátis × Pro e a fila offline.

- **`ListsIndex`** (Diário → Listas): `ListGroup` de `ListRow` com ícone em quadrado e status. Mesmos testIDs, rótulos e a âncora `diet.listsEntries`.
- **`ShoppingListsScreen`:**
  - os cartões são `SurfaceCard` com o carrinho, o nome em Syne, a data e uma `Tag` com o número de itens;
  - o "…" ficou **irmão** do toque principal, e não mais aninhado nele, com rótulo `shoppingList.optionsA11y`;
  - a seção "Arquivadas" anuncia expandido/recolhido;
  - a folha do nome tem animação própria pelos tokens de movimento, `TextField` e `PrimaryButton`;
  - carregando, erro e vazio no kit;
  - no limite do grátis, o "+" leva ao paywall com `quota_exhausted`, como antes.
- **`ShoppingListDetailScreen`:**
  - `DietScreenHeader` com "Limpar comprados" e "Importar dos Favoritos" como `IconButton` com rótulo;
  - seções "Comprar" e "No Carrinho" em `ListGroup`;
  - cada item é um `CheckRow` (riscado quando comprado), com a lixeira como ação ao lado, fora do check;
  - o rodapé (item, quantidade, "+") mede a própria altura, e a lista ganha esse espaço embaixo;
  - o esqueleto pulsa pelos tokens.
- **`AddToListSheet` e `ImportFromFavoritesSheet`:** folhas do kit com animação própria e `ListRow`/`CheckRow`. A regra de "uma lista só → adiciona direto" continua igual.
- **Fundo:** saiu a Aurora; entrou o brilho do kit (`ScreenGlow`).
- **Kit (aditivo):**
  - `CheckRow` ganhou `struck` (título riscado) e `action` (ação ao lado do check, fora dele);
  - `ListRow` ganhou `detailTestID`;
  - o mapa de ícones ganhou `clearChecked` e `importFavorites`.

### Fase 2 — Folhas, passos, avisos, anéis, tutorial e navegadores

- **Folhas no kit:**
  - `CopyDayPickerSheet`: dias em `ListRow` e "Cancelar" em `LinkButton`;
  - `DailyRecipeDetailSheet`: no `SheetFrame`, com ingredientes em lista e passos numerados;
  - `TimeWheelSheet`: `PrimaryButton` no lugar do `AuthButton`, cores da folha, rodas e gestos iguais;
  - `DietSheet`: alça, título e ✕ do kit, com `useRunAfterSheetClose` intacto;
  - `DietMarkSheet`: ícones pelo mapa;
  - `useDiaryDietPlan`: tracejado e "Marcar" na paleta;
  - `SavedMealLogStep`: divisória da paleta.
- **Já estavam no visual novo e não precisaram de mudança:** `UserFoodLogStep`, `RegisterMealSlotPicker`, `UnitPicker`, `QuickLogForm`, `WaterForm`, `RegisterProvider`, `MissionCelebrationWatcher` e `RingArc`. Os quatro primeiros usam `useDietFormStyles` (R2) ou `useRegisterFormStyles` (R1). Todos passam na guarda do app inteiro.
- **`HowToUseSheetFrame`:** ficou sem uso quando a receita do dia passou ao `SheetFrame`, e foi apagado na Fase 3.
- **Avisos, com os mesmos tempos e regras:**
  - **toast** (`toast.utils`): cartão na cor da folha do tema, com borda e sombra, e a ação no `CompactButton`. Antes era um cartão avermelhado fixo para todo aviso, inclusive os de sucesso;
  - **toast da missão:** verde da paleta, ✓ do mapa, e agora **anunciado** ao leitor de tela ("+N XP — Missão Completa!"). Antes não era;
  - **faixa de conexão** (`OfflineBanner`): vermelho e verde sólidos da paleta com texto claro (contraste testado), `accessibilityRole="alert"` e anúncio da mudança. Antes era o texto do tema sobre vermelho ou verde translúcidos;
  - **dado antigo** (`StaleDataIndicator`): texto apagado da paleta, e âmbar legível depois de 1 dia;
  - **fila parada** (`PendingQueueNotice`): linha em bloco interno da paleta, borda âmbar quando algo não vai contar, ícones pelo mapa (os mesmos desenhos) e a folha com alça, título, `PrimaryButton` e `LinkButton`. `QUEUE_NOTICE` ficou igual;
  - **`SkeletonLoader`:** cor do trilho da paleta, que aparece sobre a tela e sobre o cartão nos dois temas. Medidas e pulso pelos tokens (`surface.skeleton`, mesmos valores) e mesmas props;
  - **`NumericKeyboardAccessory`:** cores da folha e o rosa do destaque;
  - **`ErrorBoundary`:** ícone de alerta em quadrado, mensagem como `alert` e `PrimaryButton` ("Tentar novamente" remonta a árvore, como antes). Era o último usuário do `AuthButton`.
- **Anéis e chips** (`GoalRing`, `MacroChips`, `GoalRingsPlaceholder`): só valores soltos trocados por tokens com o mesmo valor (`surface.goalRing`, `surface.macroChips`, `sizes`). Desenho igual.
- **Balão do tutorial** (`TutorialOverlay`):
  - folha da paleta com borda, sombra e canto do cartão;
  - título em Syne e contador em DM Mono apagado;
  - "Pular" e "Voltar" como `LinkButton`, "Próximo"/"Concluir" como `CompactButton`;
  - véu (`tutorialDim`) e contorno do recorte (`accentText`) pela paleta;
  - tempos, camada e foco do leitor pelos tokens, com os mesmos valores;
  - lógica, posições e testIDs iguais.
- **Navegadores:**
  - `PulseAINavigator` saiu da Aurora para o fundo do tema com o brilho do kit (decisão 2);
  - `RootNavigator`: o splash lê `common.appName` (era texto solto) e o indicador usa o rosa do tema;
  - os demais já passavam na guarda.
- **Diário:** a Aurora saiu e entrou o `ScreenGlow` (decisão 2). Vale para Dia, Progresso e Listas.

### Fase 3 — Limpeza

- **Apagados:** `AuthInput` (com o `AuthInput.test.tsx` e o `AUTH_INPUT_MAX_FONT_SIZE_MULTIPLIER`), `AuthButton`, `StatCard` (sem uso) e `HowToUseSheetFrame` (sem uso). O índice `components/ui/index.ts` deixou de exportá-los.
- **Decisão 3 — lista única de vantagens do Pro:** `apps/mobile/src/config/proBenefits.ts`.
  - `PRO_BENEFIT_KEYS` tem as 6 do paywall, na ordem.
  - `PROFILE_CARD_BENEFIT_KEYS` são as 3 primeiras, que cabem no card atual: Opções B e C, Metas por tipo de dia e Histórico completo.
  - O paywall e o card do Perfil leem daqui.
  - Saíram `me.upgrade.benefit1-3`.
- **Bloco 4:** ícones pelo mapa, com o mesmo desenho:
  - cadeado em `LockedOverlay`, `PeriodPills` e `WeeklyReportSections`;
  - alerta, brilho e sem-rede em `ProgressStates`;
  - voltar, compartilhar/cadeado e setas em `WeeklyReportScreen`.
  
  Entraram no mapa `shareOutline` e `lockOutline`, os desenhos de antes. Dois estilos de negrito (`weekdayStrong`, `captionStrong`) ganharam `fontFamily: fonts.body`, a mesma família que já herdavam, para a regra "peso só com família".
- **Tokens antigos sem leitor** (conferido em `apps/mobile/src`, `packages/shared/src` e `apps/api/src`, testes incluídos): veja "Componentes e tokens apagados".
- **Decisão 7 — telas de teste dos navegadores:** `ChatTestScreen`, `HomeTestScreen`, `FavoritesTestScreen`, `PantryTestScreen`, `PulseAIStackTest` e `PulseAITabsTest` só existem em `navigation/PulseAITabNavigator.test.tsx`. Nenhuma aparece no app, e um teste da guarda falha se alguma entrar.

### Fase 4 — Guarda no app inteiro (decisão 4)

`packages/shared/src/redesign/redesign.guard.test.ts` agora vale **por pasta**:

- **Cobertura:** todo `.ts`/`.tsx` de `apps/mobile/src`, menos `components/shareCards` (bloco 8, com a ShareFormatSheet), testes, `testUtils` e `__mocks__`. São 471 arquivos.
- **Regras:** as de antes.
  - O kit (`components/surface`) segue sem número além de 0, 1 e 2 e sem cor.
  - As telas seguem sem medida de layout nem cor.
  - Para todos: sem texto fora do i18n, ícone só pelo mapa, sem nome de chave de fonte, sem peso sem família e sem botão só com ícone e sem rótulo.
- **`REDESIGN_SCREEN_FILES` virou `REDESIGN_EXCEPTIONS`:** um objeto `arquivo → motivo`, vazio no fechamento. Nenhum arquivo do app precisou de exceção.
- **Arquivo fora das pastas cobertas:** `COVERED_DIRS` lista as pastas do topo de `apps/mobile/src`. Uma pasta nova, ou um arquivo solto na raiz, falha até entrar ali ou, com motivo, em `EXCLUDED_DIRS`.
- **Componentes apagados não voltam:** a regra "AuthInput/AuthButton só onde já estavam" virou esta. Os quatro arquivos não existem e ninguém importa os nomes.
- **Guarda do bloco 4** (`progress/progress.guard.test.ts`): ficou como estava, e o bloco 4 também passa pela geral.
- **A guarda pega de verdade:** testado com uma tela de mentira com `color: '#ff0000', padding: 12` e uma pasta nova no topo. As duas regras falharam, e os arquivos foram apagados depois.

### Fase 5 — Fechamento

- **Âncoras do tutorial** (`features/tutorial/tutorialAnchors.cpR9.test.tsx`, pela árvore do TypeScript):
  - toda âncora do roteiro (47) está marcada em algum arquivo;
  - nenhum arquivo marca âncora sem etapa;
  - cada âncora é marcada num arquivo só. A exceção é `me.plan`: card de upgrade no grátis ou linha do plano no Pro, nunca as duas;
  - os arquivos mexidos no R9 mantêm as âncoras de antes. Conferido com `git show HEAD`: só o `ListsIndex` marca uma, e ficou igual.
- **Dois temas:**
  - listas de compras, com telas e folha do nome (`shoppingLists.cpR9`);
  - toast, faixa de conexão, toast da missão, tela de erro e balão do tutorial (`notices.cpR9`);
  - copiar dia, roda da hora, folha da dieta e receita do dia (`sheets.cpR9`).
- **Acessibilidade:**
  - rótulos novos ("Opções da lista X", "Remover X", "Nome da lista", "Item", "Quantidade");
  - botões só com ícone com rótulo, pela guarda no app inteiro;
  - alvos de 44 pt (`sizes.touchTarget` e o `hitSlop` do `CompactButton`);
  - avisos anunciados (toast, faixa de conexão e missão por `announceForAccessibility`, faixa com papel `alert`);
  - contraste dos tokens novos testado.
- **Roteiro único:** `docs/design/redesign/ROTEIRO-TESTE-APARELHO.md`, com link no README da pasta.

---

## Componentes e tokens apagados

| O quê | Onde | Por quê |
|---|---|---|
| `AuthInput` + `AuthInput.test.tsx` + `AUTH_INPUT_MAX_FONT_SIZE_MULTIPLIER` | `components/ui` | trocado pelo `TextField` (R3 e R9) |
| `AuthButton` | `components/ui` | trocado pelo `PrimaryButton`/`SecondaryButton` (R3 e R9) |
| `StatCard` | `components/history` (a pasta sumiu) | sem uso |
| `HowToUseSheetFrame` | `components/ui` | sem uso depois do `SheetFrame` na receita do dia |
| `overlay.plum`/`overlay.white` (degraus 3, 7, 14, 18, 24, 25, 26, 28, 30, 35, 45, 50, 55, 60, 65, 82, 90, 92 e 95) | `tokens.ts` | sem leitor nas duas escalas. As duas trocam de lugar por tema, então um degrau só sai quando nenhuma das duas o lê |
| `overlay.pulse` (10, 12, 15, 20, 22, 35, 40, 50, 55, 65, 75, 92), `warning` (12, 14, 15, 16, 34, 45, 60, 70, 85, 95), `success` (10, 30, 70, 75, 92, 95), `error` (18, 20, 25, 70, 95), `info` (15, 70, 80), `black[30]`, `neutralGray[35]`, `pink[12]` | `tokens.ts` | sem leitor |
| `brand.light` | `tokens.ts` | sem leitor |
| `decorative.toastBorder`, `toastBackground`, `errorBubbleBackground`, `errorBubbleBorder`, `errorBubbleIcon` | `tokens.ts` | o toast novo usa a paleta. O balão de erro do chat já não os lia |

**Mantidos por dúvida:** sem leitor no app, mas são base do sistema de cores e não estavam no escopo de "overlay/brand".

- `neutral.50-900`;
- `premium.amberDeep`, `amberPale`, `gold`, `goldPale`, `textOnGold`;
- `badgeTier.*Glow`;
- `thirdParty.google`.

Vale um CP de limpeza de tokens, que decida também se `neutral` fica como escala de referência.

**Tokens novos (shared):**

- `surface.shoppingList`, `recipeDetail`, `layers`, `notice`, `skeleton`, `macroChips` e `goalRing`;
- em `surface.motion`: toast, faixa, toast da missão, esqueleto e tutorial;
- na paleta: `tutorialDim`, `bannerOffline`, `bannerOnline` e `bannerText`;
- `surfaceShadows.toast` e `layoutFractions.copySheetMaxHeight`.

Todos com os valores que já estavam soltos nos arquivos, menos as cores da faixa e o véu claro, que eram tokens antigos.

## Chaves i18n

- **Novas (pt-BR e en):** `common.appName`, `shoppingList.optionsA11y`, `shoppingList.listNameLabel`, `shoppingList.itemLabel`, `shoppingList.quantityLabel` e `shoppingList.deleteItemA11y`.
- **Apagadas:** `me.upgrade.benefit1`, `benefit2` e `benefit3`. Conferido pela chave literal e pela montagem dinâmica (nenhum `` `me.upgrade.${…}` `` nem concatenação), e um teste garante que não voltam.
- **Mantidas por dúvida:** nenhuma. As peças apagadas recebiam os textos prontos de quem as usava, então não deixaram chave órfã. O detalhe da lista deixou de chamar `common.actions.back` direto (o voltar agora vem do `DietScreenHeader`), mas a chave continua usada em outras telas.

## Testes alterados e por quê

| Arquivo | Mudança | Por quê |
|---|---|---|
| `features/diet/marking/DietMarkSheet.cpN33.test.tsx` | busca do cadeado com `{ includeHiddenElements: true }` | o ícone passou ao `AppIcon`, que fica oculto do leitor de tela (é decorativo; quem fala é o rótulo da opção). O comportamento conferido é o mesmo |
| `screens/WeeklyReportScreen.cpN44.test.tsx` | idem para `weekly-share-lock` | mesmo motivo |
| 11 testes com `jest.mock('…/AuthButton')` (PulseAIScreen cpB5, cpB6 e lockedPreview; AllergiesScreen; ProfileNameScreen; RecipeCard missingRequest, unmetTargets, allergies, cpB5 e capacityNotice; LockedRecipeCard) | o mock foi removido | as telas não usavam mais o `AuthButton` (mock morto), e `jest.mock` de um arquivo apagado quebra a suíte |
| `screens/NutritionGoalsScreen.adversarial.test.tsx` | só o comentário do cabeçalho | citava AuthInput, AuthButton e SelectionCard como "reais" |
| `packages/shared/src/redesign/redesign.guard.test.ts` | reescrita da cobertura (Fase 4) | decisão 4 |

Nenhum teste de comportamento mudou de expectativa.

---

## Análise de problemas futuros

A pedido do Gabriel, os riscos ligados a este contexto. Para cada um: o que pode quebrar e o que fazer. Na primeira entrega nada disto foi mudado, porque mudaria comportamento ou estava fora do escopo. Os itens 5, 6, 8 e 15 foram resolvidos depois, na seção "Ajustes". Os itens 1 a 4 merecem um CP próprio.

1. **Limite de itens da lista não é conferido no app.**
   - *Risco:* a API valida o array com `updateItemsSchema` (no máximo `SHOPPING_LIST_MAX_ITEMS`, 100) e recusa o 101º item com 400. O app trata qualquer erro do `updateItems` como falta de rede: aparece "salvo localmente" e a lista fica marcada como suja para sempre, tentando reenviar.
   - *Fazer:* tratar o 4xx de limite à parte (aviso e sem marcar a lista) e bloquear o "+" no 100º item.
2. **Apagar item offline é diferente de marcar.**
   - *Risco:* marcar sem internet salva localmente. Apagar sem internet dá erro e o item volta. A pessoa estranha a diferença.
   - *Fazer:* decidir se apagar entra na fila, como marcar.
3. **Ids temporários dos itens podem colidir.**
   - *Risco:* o item manual ganha `temp_${Date.now()}`, e os importados ganham `temp_${timestamp}${index}` (`utils/shoppingListAddItems.utils.ts`), com o índice colado ao número. `temp_1001` + índice 1 e `temp_100` + índice 11 dão o mesmo id, e um item manual pode coincidir com um importado. A lista troca um pelo outro até o servidor devolver os ids reais. O `isAdding` já impede o toque duplo no "+".
   - *Fazer:* usar o gerador de `clientRequestId` que a fila já usa.
4. **"Voltar" do Android nas folhas das listas.**
   - *Risco:* a folha do nome, "Adicionar à lista" e "Importar dos favoritos" não têm `onRequestClose`. O voltar do Android não as fecha (como antes; não acrescentei para não mudar comportamento).
   - *Fazer:* ligar o `onRequestClose` ao fechar, num CP de comportamento.
5. **O toast perdeu o vermelho de erro.** Resolvido nos ajustes: `tone` no toast, com os erros marcados.
6. **`StaleDataIndicator` acima de 48 h.** Resolvido nos ajustes: em dias a partir de 48 h.
   - Na mesma peça, a fonte subiu de 10 para 11 (o `fontSizes.xs` do sistema) e a altura de linha para 16. Conferir no aparelho que não encosta no conteúdo do cartão.
7. **A guarda é por linha, não pela árvore, para números e cores.**
   - *Risco:* `gap: isCompact ? spacing.sm : 6` passava (o número vem depois de `?`). Achei isso no `MacroChips` e corrigi à mão. Outros casos assim podem existir no app, invisíveis para a guarda.
   - *Fazer:* passar a regra de layout para a árvore do TypeScript (como a de acessibilidade), olhando todo literal numérico dentro de um objeto de estilo.
8. **`App.tsx` fica fora da guarda.** Resolvido nos ajustes: o arquivo entrou na cobertura.
9. **O shared roda pelo `dist/` só fora do Metro.** (Corrigido: a primeira versão deste item dizia que o Metro também lia o `dist/`, e estava errado.)
   - *Como é:* o Metro do Expo (SDK 54, `tsconfigPaths` ligado por padrão) resolve `@blendi/shared` pelo `paths` do `apps/mobile/tsconfig.json`, que aponta para `packages/shared/src/index.ts`. Por isso o app em desenvolvimento e os builds do EAS funcionam sem o `dist/` (que é gitignored), e um token novo aparece no app sem refazer nada.
   - *Risco que sobra:* quem lê o `dist/` é o Jest do mobile (o `moduleNameMapper` só mapeia `@/`; `@blendi/shared` vai pelo `main`/`exports` do pacote) e a API. `pnpm typecheck` e `pnpm test` da raiz refazem o `dist`. Rodar `npx jest` direto em `apps/mobile` depois de mudar um token do shared, sem refazer, testa contra o valor antigo: o teste passa ou falha pelo motivo errado.
   - *Fazer:* depois de mexer no shared, rodar `pnpm --filter @blendi/shared build` antes do Jest do mobile (ou usar os scripts da raiz). Se incomodar, mapear `@blendi/shared` para o `src` no `moduleNameMapper` do Jest, num CP de limpeza.
10. **Tokens base sem leitor.** `neutral`, `premium`, `badgeTier.*Glow` e `thirdParty.google` ficaram (veja acima). Sem decisão, o arquivo de tokens volta a crescer com coisa morta.
11. **`ErrorBoundary` depende do tema e do kit.**
    - *Risco:* a tela de erro usa `useColors` e o `PrimaryButton`, como o `AuthButton` usava. Um erro no provedor de tema ou nos tokens derruba também a tela de erro.
    - *Fazer:* se acontecer, um fallback mínimo sem hooks por baixo do atual.
12. **Botão "Próximo" do balão ficou menor por fora.**
    - *Risco:* o `CompactButton` tem altura visual menor que os 44 pt de antes. O toque continua com 44 pt pelo `hitSlop`, mas o alvo visível encolheu. O "Voltar" desligado também ficou um pouco mais visível (opacidade 0,45 do kit, antes 0,35).
    - *Fazer:* conferir no aparelho (está no roteiro).
13. **Fundo do Progresso.**
    - *Risco:* o Progresso (`HistoryScreen`) tem fundo opaco próprio, com o próprio `ScreenGlow`. O brilho do Diário só aparece atrás do cabeçalho. Se alguém tirar o fundo do Progresso, os dois brilhos se somam.
    - *Fazer:* manter um brilho só por tela, se mexer ali.
14. **Folha da fila sem área segura.**
    - *Risco:* a folha do `PendingQueueNotice` usa um espaço fixo embaixo (`spacing['4xl']`, maior que os 16 de antes). Não lê a área segura, porque isso mudaria o contrato do componente nos testes. Num iPhone sem botão Home dá certo; num aparelho com barra de gestos muito alta, pode encostar.
    - *Fazer:* conferir no roteiro.
15. **Mocks da Aurora nos testes.** Resolvido nos ajustes: os mocks saíram de todos os testes de tela.
16. **Promessas do paywall e do Perfil sem regra no servidor.** O card do Perfil agora mostra as mesmas 3 primeiras vantagens do paywall. As ressalvas do R3 continuam e passam a valer para o Perfil também: B e C pela posição, `PUT /diet-plan` sem `isPro` e histórico a confirmar. É o CP das regras do Pro.

---

## Ajustes (depois da revisão)

Quatro ajustes pequenos pedidos na revisão, com as mesmas regras do CP: nada fixo, sem mudar tempos, regras, API, banco, contrato ou eventos. O item 9 da análise também foi corrigido.

### 1. Tom do toast

- **`utils/toast.events.ts`:** `ToastTone = 'default' | 'error' | 'success'`. O `tone` é opcional em `ToastOptions` (aditivo) e sempre vem preenchido no `ToastPayload` (padrão `'default'`). `showPersistentToast` aceita `{ tone }` como terceiro argumento opcional.
- **`utils/toast.utils.tsx`:** no tom de erro, a borda e o ícone (`error`) ficam em `surface.tones.red.fg`. No de sucesso, a borda e o ícone (`checkCircle`) ficam em `surface.tones.green.fg`. Os dois ícones vêm do mapa (`sizes.iconSm`). O padrão continua igual: borda `sheetBorder` e nenhum ícone. Tempos, posição, camada e anúncio ao leitor de tela não mudaram.
- **Contraste:** um teste novo no shared confere o vermelho e o verde contra a folha (`palette.sheet`) nos dois temas, com mínimo de 3:1 (ícone e borda são marca, não texto).
- **Android:** sem `forceCustom`, o toast continua sendo o nativo (`ToastAndroid`), que não tem tom. Isso é igual a antes: o tom aparece só no toast do app (iOS, e Android com `forceCustom`).

**Marcados com `tone: 'error'`** (59 chamadas, todas de falha de uma operação: `catch`, `onError`, recusa do servidor ou desistência da fila):

| Arquivo | Linhas (antes do ajuste) |
|---|---|
| `features/diet/screens/DietPlanScreen.tsx` | 237, 321 |
| `features/diet/hooks/dietUndo.ts` | 104 |
| `features/diet/hooks/useRestoreArchivedFood.ts` | 52 |
| `features/diet/marking/useDietMealMarker.ts` | 132 |
| `features/register/WaterForm.tsx` | 80 |
| `features/register/QuickLogForm.tsx` | 119 |
| `features/register/RegisterSheet.tsx` | `onLateError` (pelo `toastFor(message, 'error')`) |
| `features/me/useProfilePhotoActions.ts` | 131, 139, 168, 179, 187, 202, 219, 235 |
| `features/me/useSettingEdit.ts` | 122 |
| `features/me/useWeeklyShare.ts` | 91 |
| `features/copy/useCopyLogs.ts` | 77 |
| `features/diary/diaryUndo.ts` | 141 |
| `navigation/TrackNavigator.tsx` | 71 |
| `utils/shareCard.utils.ts` | 40, 47, 55 |
| `utils/reconnectSync.utils.ts` | 444 (descarte permanente); 456 e 545 (`showPersistentToast`) |
| `screens/FavoritesListScreen.tsx` | 126 |
| `screens/PantryScannerScreen.tsx` | 430, 496, 544, 633, 665, 683, 804, 877, 889, 929 |
| `screens/ShoppingListsScreen.tsx` | 427, 430, 447, 458 |
| `screens/ShoppingListDetailScreen.tsx` | 314, 394 |
| `screens/ConversationHistoryScreen.tsx` | 110 |
| `screens/PulseAIScreen.tsx` | 727 |
| `screens/BlendScreen.tsx` | 432 |
| `screens/HomeScreen.tsx` | 261 |
| `screens/auth/VerifyOtpScreen.tsx` | 291 |
| `components/pulseAi/RecipeCard.tsx` | 288, 298, 311 |
| `components/shoppingList/AddToListSheet.tsx` | 159 |
| `components/shoppingList/ImportFromFavoritesSheet.tsx` | 172 |
| `components/diary/DiaryDayView.tsx` | 197, 258 |
| `hooks/useNotificationPreferences.ts` | 115, 139 |
| `hooks/usePulseProPurchase.ts` | 124 |

**Ficaram no padrão** (não são falha de uma operação):

- avisos de que a ação precisa de internet, dados antes de tentar: `useRequireOnline`, `needsInternet` no DietPlan (223 e 319), na cópia (51), e `actionRequiresConnection` em Favoritos (111), listas (503, 514, 601 e 613), ManageStack e RecipeCard (268);
- "salvo, falta confirmar" e "na fila": `saveUnconfirmed`, `register.queued`, `savedLocally` e `blend.savedLocally`;
- respostas válidas que não deram resultado: `noFoodDetected`/`noUsableIngredients` (Pantry 403), `freeTierLimit` e `diary.entry.pendingEditBlocked`;
- todos os toasts de sucesso. Nenhum foi marcado como `success` nesta rodada, para não mudar o que já aparece. O tom fica pronto para quando for decidido.

### 2. `App.tsx` na guarda

- A guarda (`redesign.guard.test.ts`) passou a cobrir `apps/mobile/App.tsx` (`APP_ENTRY`), além das pastas de `src`. O arquivo entrou também na amostra do teste de cobertura.
- Ela acusou um ponto só: `duration: 4000` no toast da notificação recebida com o app aberto. Ele foi trocado por `surface.motion.notificationToastMs` (4000, o mesmo valor). Nada mais no arquivo precisou mudar.

### 3. Mocks mortos da Aurora

O `AuroraBackground` só é usado nos três cards de compartilhar (bloco 8). Nenhuma tela coberta por estes testes renderiza um card real: onde aparecem, os cards já são mockados. O mock saiu de 21 arquivos:

- `PulseAIScreen.cpB5`, `cpB6` e `lockedPreview`;
- `PantryScannerScreen` (`test`, `camera`, `cpB6` e `lockedPreview`);
- `MeScreen` (`test` e `allergies`), `HomeScreen.cpN22`, `BlendScreen.cpN22a`, `DiaryScreen` (`test` e `segment.cpN23a`);
- `NutritionGoalsScreen` (`test`, `targets.cpN34` e `adversarial`), `ManageStackScreen`, `AllergiesScreen` e `ProfileNameScreen`;
- `tutorialBlockingSheets.cpN35` e `register.cpN22`.

Os comentários que ainda falavam da Aurora como fundo do Pulse AI foram corrigidos em `PulseAITabNavigator.test.tsx` e `PulseAITabBar.test.tsx`. Os 23 arquivos passam (455 testes).

### 4. "Atualizado há N dias"

- **`StaleDataIndicator`:** com 48 h ou mais, mostra `common.lastUpdatedDays` com `count` = horas ÷ 24, arredondado para baixo (48 a 71 h dá "2 dias"). Abaixo de 48 h, igual a antes: nada abaixo de 1 h, "Atualizado há Nh" de 1 a 23 h e "Atualizado ontem" de 24 a 47 h. A cor também não mudou: âmbar a partir de 24 h.
- **Chaves novas:**
  - `common.lastUpdatedDays_one`: "Atualizado há {{count}} dia" / "Updated {{count}} day ago";
  - `common.lastUpdatedDays_other`: "Atualizado há {{count}} dias" / "Updated {{count}} days ago".

### Testes alterados nos ajustes

- **`notices.cpR9.test.tsx`:**
  - +1 caso × 2 temas: toast com tom (borda e ícone de erro e de sucesso, padrão sem ícone, anúncio igual);
  - +3 casos: limites do indicador (0,5, 1, 23, 24, 47,9, 48, 71, 72 e 240 h) e chaves no plural nas duas línguas.
- **`surfaceTokens.test.ts`:** +2, contraste do tom do toast nos dois temas.
- **Expectativas do `showToast` com o tom** (mesmo texto, agora com `tone: 'error'`): `BlendScreen.cpN22a`, `HomeScreen.cpN22`, `MeScreen.test` (as de `photoError`), `PantryScannerScreen` (`test`, `camera` e `lockedPreview`) e `PulseAIScreen.lockedPreview`.
- **Mocks da Aurora:** saíram dos 21 arquivos listados acima.

### Portões dos ajustes

| Momento | typecheck | lint | shared | API | mobile |
|---|---|---|---|---|---|
| Fim da fase 5 | 0 | 0 | 689 | 2425 | 2668 (213 suítes) |
| Ajustes | 0 | 0 | **691** | 2425 | **2673 (213)** |

As contas:

- **Shared:** +2 (contraste do tom).
- **Mobile:** +5 em `notices.cpR9` (2 do toast com tom e 3 do indicador). O total de suítes é o mesmo, porque nenhum arquivo de teste novo entrou.

---

## Resumo do redesign (R0 → R9)

| Rodada | O que entrou | shared | API | mobile |
|---|---|---|---|---|
| R0 — fontes no Android | Syne, DM Sans e DM Mono embutidas por família e peso; guarda das fontes | 606 | 2425 | 2398 (192) |
| R1 — kit, Home, Diário e "+", Minha dieta, Editor, Metas | kit `components/surface`, `surfaceTokens` com contraste, guarda do redesign, tutorial v5 | 648 | 2425 | 2467 (198) |
| R2 — Perfil, Pulse AI, Pantry, Blend e vizinhas da dieta | MeScreen em seções, regra de botão só com ícone, tutorial v6 | 671 | 2425 | 2538 (203) |
| R3 — entrada, onboarding, paywall, conta e consentimento | TextField, StepHeader, FlowScreen, Apple/Google oficiais, paywall do mockup, hash do consentimento | 684 | 2425 | 2635 (209) |
| R9 — fechamento | listas de compras, folhas, avisos, balão do tutorial, um fundo só, limpeza e guarda no app inteiro | 689 | 2425 | 2668 (213) |

No total, o mobile foi de 2363 testes (antes do R0) para 2668, e o shared de 606 para 689. A API não mudou em nenhuma rodada.

Resultado do redesign:

- O app inteiro passa por uma guarda por pasta: nada de cor, medida ou texto escrito à mão, ícone só pelo mapa, fonte só pelos tokens e botão só com ícone sempre com rótulo.
- A Aurora ficou só nos cards de compartilhar.
- AuthInput, AuthButton e as peças antigas saíram.

### O que ficou para depois

1. **Cards de compartilhar e ShareFormatSheet** (bloco 8): ainda com a Aurora, os tokens `decorative.aurora*` e o visual fixo escuro, fora da guarda (`EXCLUDED_DIRS`).
2. **Regras do Pro no servidor:** B e C, tipos de dia, histórico de 30 dias e Pantry (ressalvas do R3, item 16 acima).
3. **Preferências de dieta:** CP próprio, sem mudança aqui.
4. Os itens 1 a 4 da análise acima (listas de compras), num CP de comportamento.
5. A guarda de layout pela árvore (item 7) e a limpeza dos tokens base (item 10).

## Arquivos novos

- `apps/mobile/src/config/proBenefits.ts`
- `apps/mobile/src/config/proBenefits.cpR9.test.ts`
- `apps/mobile/src/screens/shoppingLists.cpR9.test.tsx`
- `apps/mobile/src/components/ui/notices.cpR9.test.tsx`
- `apps/mobile/src/components/ui/sheets.cpR9.test.tsx`
- `apps/mobile/src/features/tutorial/tutorialAnchors.cpR9.test.tsx`
- `docs/design/redesign/ROTEIRO-TESTE-APARELHO.md`
- `docs/fixes/cp-r9-fechamento-redesign.md` (este)
