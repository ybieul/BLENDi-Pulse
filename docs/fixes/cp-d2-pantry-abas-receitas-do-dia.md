# CP-D2 — Pantry em aba, card da geladeira, 3 receitas do dia, tutorial, splash e ícone Android brancos

**Data:** 02/12/2026 · **Base:** `a425751` (CP-D1 commitado) · **Sem commit** (como pedido)

Feedback do Jon (01-02/12): ver os ingredientes antes do Blend, ter algumas opções, e o Pantry "not intuitive". Decisões do Gabriel (02/12): abas "Pulse AI" | "Pantry Scanner", card da geladeira na Home, 3 receitas do dia que abrem, tutorial acompanhando, splash e ícone Android brancos.

## Resumo

| Entrega | Como ficou |
|---|---|
| Pantry como aba | Seletor "Pulse AI" \| "Pantry Scanner" no topo do Pulse AI (44 pt, `tablist`/`tab`, selecionado). Navegador próprio com o `TabRouter` do React Navigation (já instalado). Estado das duas abas preservado; o Pantry só monta na primeira abertura; câmera desliga pelo blur, inclusive ao sair da aba Pulse AI do app. Ícone do cabeçalho removido. |
| Saldo do Pantry | Badge na aba (grátis, quando o saldo é conhecido) e pílula na captura. **Fonte nova:** `pantryScans` (só leitura) no `GET /users/me`. |
| Card da geladeira | "O que tem na sua geladeira?" logo abaixo das receitas do dia. Grátis: scans restantes; sem scans: convite ao Pro; Pro: sem contador. |
| Receitas do dia | Até 3 (`DAILY_RECIPE_OPTIONS_PER_DAY`), mesmas regras, determinísticas, sem repetir; a 1ª é a de sempre. Carrossel com pontos; tocar abre uma folha com macros, ingredientes (na unidade da conta), passos, "Iniciar blend" e "Não tem esses ingredientes? Fotografe sua geladeira". |
| Tutorial | `contentVersion` 3; etapas novas `home.dailyRecipes`, `home.pantryCard`, `pulseAi.pantryTab`, `pulseAi.pantryTabPro`; âncoras novas `home.dailyRecipes`, `home.pantryCard`, `pulseAi.pantryTab`. |
| Splash e ícone | `#2b1429` → `#ffffff` na raiz, `splash`, plugin `expo-splash-screen` e `android.adaptiveIcon`. Imagens já tinham fundo transparente; não foi preciso trocar imagem. |

## Divergências encontradas no prompt (decididas com você durante o trabalho)

1. **"Pelo status que o app já busca":** o app não buscava esse status. O saldo só existia depois de uma leitura na sessão (cache em memória). Por isso o badge do cabeçalho mostrava "3" mesmo para quem já tinha usado tudo, e a pílula da câmera só aparecia depois da primeira foto. **Decisão:** campo `pantryScans` no `/users/me`.
2. **Evento de abertura do Pantry:** na pergunta, eu disse que não existia evento de abertura. **Estava errado:** existe o `screen_viewed` com `screen_name: 'PantryScanner'`, do listener central do `App.tsx` (eu tinha procurado só por `trackEvent` com "pantry"). Você aprovou criar `pantry_scanner_opened`, mas, como existe evento, fiz o que o prompt pedia: **o mesmo `screen_viewed`, agora com `source`**. Nenhum evento novo. Se você ainda quiser o evento separado, ele cabe em `screenViewTracking.ts`.
3. **Quantidades "na unidade da conta":** as 100 receitas têm quantidades fixas em métrico, e nada convertia, nem no Blend. **Decisão:** na conta imperial, só "Nml" vira fl oz (mesmo formatador do copo de água). Gramas, xícaras, colheres e scoops ficam como estão.
4. **"Perguntar ao Pulse AI continua":** no card atual, esse botão só aparece quando nenhuma receita é compatível (atalho). Ele continua igual. Não acrescentei "perguntar" no detalhe.

## Tarefa 1 — Abas no Pulse AI

**Estrutura:** `PulseAINavigator` (pilha) → `PulseAITabs` (navegador novo, `navigation/PulseAITabNavigator.tsx`) → `PulseAIChat` | `PantryScanner`. Favoritos e Histórico continuam na pilha, abrindo por cima das abas.

**Por que um navegador e não um seletor dentro de uma tela:**
- cada aba continua sendo uma **rota**: deep link, notificação, Home e tutorial chegam pela rota, sem estado paralelo;
- o foco e o desfoque são reais, então o Pantry mantém a lógica do CP-C3 (`isActive = foco && app ativo`) sem nenhuma mudança. O blur também chega quando a pessoa sai da aba Pulse AI do app (testado);
- o voltar do Android na aba do Pantry vai para o chat (`backBehavior: firstRoute`);
- **sem biblioteca nova**: o `material-top-tabs` pediria `react-native-pager-view` (módulo nativo) só para um seletor de duas posições.

**Estado preservado:** a tela da aba monta na primeira vez que fica focada e depois só é escondida (`display: none`, fora da árvore de acessibilidade). Leitura em andamento, ingredientes confirmados, receitas e conversa continuam lá.

**Mudanças no Pantry por ser aba:** o "fechar" (X) saiu da permissão e da captura, porque o seletor substitui. A pílula de saldo ficou centralizada no topo da câmera. Sem saldo para mostrar (Pro), a barra não aparece e nada cobre a câmera. O inset do topo agora fica no seletor: o chat e o Pantry não aplicam mais o `top`.

**Navegações antigas:**

| Origem | Antes | Agora |
|---|---|---|
| Ícone do cabeçalho | `push('PantryScanner')` | removido (a aba substitui) |
| Notificação `pulse-ai/pantry-scanner` | `PulseAI → PantryScanner` | `pantryScannerRoute('deep_link')` |
| Notificação `pulse-ai/chat`, Daily Pulse | `PulseAI → PulseAIChat` | `pulseAiChatRoute(...)` |
| Home (protocolos, atalho da receita) | `PulseAI → PulseAIChat` | `pulseAiChatRoute()` |
| Tutorial (tela `PulseAIChat`) | idem | `pulseAiChatRoute()`: também tira a pessoa da aba do Pantry, senão as âncoras do chat não apareceriam |
| Histórico → conversa | `navigate('PulseAIChat', …)` | `navigate('PulseAITabs', { screen: 'PulseAIChat', … })` |

Os caminhos ficam num lugar só (`navigation/pulseAiRoutes.ts`).

**Analytics:** `screen_viewed { screen_name: 'PantryScanner', source }`, com `source` ∈ `tab`, `home_card`, `daily_recipe`, `deep_link`. A origem vai no param da rota e é de uso único: o `App.tsx` limpa depois de registrar, para a volta à aba não repetir a origem antiga. Sem origem (ex.: voltar à aba Pulse AI do app com o Pantry aberto), o evento sai sem `source`. Não existe `tutorial`: o tour só destaca a aba, não abre o Pantry. Nenhum dado pessoal.

## Tarefa 2 — Card da geladeira

- `components/home/PantryFridgeCard.tsx`, logo **depois** do carrossel de receitas. O fluxo da Home termina em "o que eu faço hoje": quem não tem os ingredientes das receitas tem o próximo passo ali mesmo, e o detalhe da receita leva ao mesmo lugar.
- Saldo por `usePantryScanStatus` (abaixo). Grátis com scans: "N scans grátis restantes este mês" (plural certo). Sem scans: "Seus scans grátis do mês acabaram. Com o Pulse Pro, não há limite mensal." + "Conhecer o Pulse Pro". O botão principal continua abrindo o Pantry, porque o ciclo ainda tem a prévia. Pro ou saldo desconhecido: sem número (nunca um número chutado).

**`pantryScans` no `/users/me`** (`apps/api/src/utils/pantryScanCycle.utils.ts`): `{ scansUsed, scansLimit, resetDate }` para o grátis e `null` no Pro. Ciclo vencido que ainda não foi zerado no banco aparece zerado, igual ao que a próxima leitura faz. `getNextScanResetDate` saiu do controller sem mudança. Nenhuma regra de limite mudou. Documentado em `docs/api/endpoints.md`.

**`usePantryScanStatus`** junta três fontes e escolhe a mais nova pelo `dataUpdatedAt`: a última leitura da sessão (`QUERY_KEYS.pantryScans`), o `/users/me` da Home e o usuário salvo. Aba, card e Pantry leem a mesma coisa.

## Tarefa 3 — Receitas do dia

- `selectDailyRecipes(input, dia)` em `dailyRecipeSelection.ts`: mesma lista filtrada e mesmo fallback de `selectDailyRecipe`. A 1ª é **a mesma de hoje**. As outras ficam espaçadas na lista (passo = tamanho ÷ 3), então o dia seguinte não repete as de hoje enquanto houver opções. Lista com menos de 3 mostra 1 ou 2, sem completar com repetição nem com outros goals (como o prompt pede).
- **Detalhe numa folha, não expandindo no lugar:** num carrossel horizontal os cards têm a mesma altura. Crescer um card mudaria a altura do carrossel inteiro e empurraria a Home a cada toque. A folha tem rolagem própria, fecha pelo X, pelo fundo e pelo voltar, e bloqueia o tutorial enquanto aberta (mesma moldura das folhas "Como usar").
- O detalhe e o Blend recebem **o mesmo objeto** (`buildDailyPulseAiRecipe`), então o que a pessoa leu é exatamente o que o timer mostra.
- Acessibilidade: o toque no card anuncia "Receita X de 3: nome" e tem `expanded` (aberto/fechado). O selo "1/3" tem rótulo próprio. Os pontos ficam fora do leitor de tela, porque a posição já é anunciada. "Iniciar blend" fica fora da área de toque do card (botão dentro de botão confunde o leitor de tela).

## Tarefa 4 — Tutorial

| Etapa | Antes | Agora |
|---|---|---|
| Receitas do dia | `home.dailyRecipe` (v1), âncora `home.dailyRecipe` | `home.dailyRecipes` (v3), **âncora nova** `home.dailyRecipes`: explica opções, deslizar e tocar para abrir |
| Card da geladeira | — | `home.pantryCard` (v3) |
| Pantry (grátis) | `pulseAi.pantry`, ícone do cabeçalho | `pulseAi.pantryTab` (v3), aba do seletor, `{{freeScansPerMonth}}` |
| Pantry (Pro) | `pulseAi.pantryPro` | `pulseAi.pantryTabPro` (v3) |

Com ids novos, quem já viu o tour recebe as quatro no modo novidades. Os textos seguem as regras do Jon (o teste pegou um "With" maiúsculo, já corrigido). Não há número escrito à mão: "três receitas" saiu porque o teste proíbe número por extenso, e o texto fala em "opções".

**Por que âncora nova também nas receitas:** o servidor entrega o roteiro novo também a quem ainda está no app antigo (o servidor vence a cópia embutida). Com a âncora antiga, o app antigo mostraria "deslize e toque para abrir os ingredientes" em cima do card antigo, de uma receita só. Com âncora nova, o app antigo pula a etapa sem marcá-la como vista, e ela aparece depois da atualização. A regra foi para `docs/tutorial/README.md` e um teste impede as âncoras aposentadas de voltarem.

## Tarefa 5 — Splash e ícone

- `app.json`: os 4 `backgroundColor` para `#ffffff`. O `app.config.ts` não sobrescreve cores, e `npx expo config` resolve tudo em branco. O projeto é managed (sem `ios/`/`android/`), então vale no próximo build.
- `splash-icon.png`: 95% transparente, logo "BLENDi" em gradiente roxo→coral, com contraste bom no branco. O plugin não pede imagem própria para fundo claro.
- `adaptive-icon.png`: 93% transparente (fundo transparente ✔), swirl dentro da área segura. Fica igual ao iOS.
- `icon.png` (iOS) e `notification-icon.png` não foram tocados.

## Tarefa 6 — Testes e verificação

**Testes novos:**
- `navigation/PulseAITabNavigator.test.tsx` (container real): estado preservado ao alternar, montagem tardia do Pantry, blur ao trocar de aba e ao sair da aba do app, caminhos antigos chegando na aba certa com a origem, Favoritos por cima, toque na aba focada sem efeito, helpers de ancestrais.
- `components/home/dailyRecipeSelection.options.test.tsx` (100 receitas reais): 3 diferentes, a 1ª igual à de sempre, determinismo, sem repetir no dia seguinte, dia negativo, dieta × modelo × alergia em **todas** as opções.
- `dailyRecipeSelection.synthetic.test.tsx`: filtro deixando 1 e 2 receitas (sem pontos com 1).
- `components/home/DailyRecipeCard.cpD2.test.tsx`: "receita X de 3", expandido/recolhido, detalhe com ingredientes, passos e macros, botões, conversão imperial de ponta a ponta com os textos reais.
- `components/home/PantryFridgeCard.test.tsx`: grátis com e sem scans, Pro, saldo desconhecido, seletor de abas (`tab`, selecionado, 44 pt, badge e rótulo).
- `hooks/usePantryScanStatus.test.ts` e `apps/api/src/utils/pantryScanCycle.utils.test.ts`.
- Pantry: o saldo aparece antes da primeira leitura; Pro sem saldo; sem "fechar". Tutorial: âncoras aposentadas.

**Testes ajustados:** os do Pantry usavam o "X" como sinal de que a câmera abriu (trocado pelo botão de captura) e um contava 3 botões na captura (agora 2). Os do card ganharam o tema real, safe area e `useUnits` mockados. O mapa da fonte única (`planLimits.test.ts`) foi atualizado: o PulseAIScreen não usa mais o limite do Pantry, e o utilitário da API usa.

**Comandos (todos limpos):**

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, api, mobile) | ✔ |
| `pnpm lint` (shared, api, mobile `--max-warnings 0`) | ✔ |
| `pnpm --filter @blendi/shared test` | 33/33 |
| `pnpm --filter @blendi/api test` | 1644/1644 |
| `pnpm --filter @blendi/mobile test` | 91 suítes, 1317/1317 |

## Checklist do aparelho (claro e escuro)

**Abas**
- [ ] Seletor no topo, abaixo da status bar, sem sobrepor; a aba selecionada fica destacada nos dois temas.
- [ ] Digitar algo no chat → Pantry → voltar: o texto continua. No Pantry, confirmar ingredientes → chat → Pantry: continua na confirmação.
- [ ] Câmera: indicador de câmera do iOS/Android **apaga** ao ir para o chat, para a Home e com o app em segundo plano; volta na aba do Pantry.
- [ ] Grátis: número na aba e pílula "N scans restantes" na câmera **antes** da primeira foto (exige a API nova). Pro: nenhum dos dois.
- [ ] Android: voltar na aba do Pantry vai para o chat.
- [ ] Favoritos e Histórico abrem e voltam normalmente; abrir uma conversa do histórico cai na aba do chat.
- [ ] Notificação com `pulse-ai/pantry-scanner` abre a aba do Pantry.

**Home**
- [ ] Carrossel: 3 cards, o próximo aparecendo na borda, pontos acompanhando o deslize. Com dieta/alergia que restringe muito, 1 ou 2 cards sem quebrar.
- [ ] Tocar no card abre a folha: macros, ingredientes, passos, "Iniciar blend" (vai para o Blend com a mesma receita) e "Fotografe sua geladeira" (abre a aba do Pantry).
- [ ] Conta imperial: quantidades em ml aparecem em fl oz no detalhe e no Blend.
- [ ] VoiceOver/TalkBack: "Receita 1 de 3: …", estado aberto/fechado.
- [ ] Card da geladeira: grátis com scans, grátis sem scans (convite ao Pro) e Pro.

**Tutorial**
- [ ] Me → "Ver tutorial de novo": etapas das receitas e do card da geladeira na Home; no Pulse AI, a aba "Pantry Scanner" destacada.
- [ ] Modo novidades numa conta que já concluiu o tour (API local com o roteiro novo): aparecem só as 4 etapas novas (3 conforme o plano), com a abertura "Novidades".

**Abertura e ícone**
- [ ] Splash branca com o logo visível, no claro e no escuro.
- [ ] Ícone do Android: swirl sobre branco, em launcher com máscara redonda e quadrada.

## Problemas relacionados encontrados (prevenção)

**Corrigidos neste CP:**
1. **Cadeias fixas de `getParent()`** ("pai do pai") no PulseAIScreen, PantryScannerScreen e ChatInput. Com o nível novo, a do Upgrade cairia nas abas do app e a do Blend na pilha. Hoje funcionaria por acaso, porque o `navigate` sobe procurando a rota, mas isso é frágil e falha em silêncio por causa do `?.`. Trocadas por `getRootNavigation`/`getAppTabsNavigation` (`navigation/navigationAncestors.ts`), que procuram pelo nome da rota.
2. **Badge de scans falso** ("3" para quem já tinha usado tudo) e **pílula escondida** até a primeira foto: resolvidos pelo `pantryScans` do `/users/me`.
3. **"1 scans remaining"**: `pantryScanner.scansRemaining` ganhou `_one`/`_other` (en e pt-BR).
4. **Quantidades métricas para conta imperial** no Blend das receitas do dia.
5. **Etapa nova do tutorial aparecendo errada no app antigo** (âncora reaproveitada): âncora nova, regra no README e teste.

**Ficam como risco (não mexi, fora do escopo):**
1. **Ordem de deploy:** publique a **API antes (ou junto) do app**. Sem a API nova, o app novo não tem `pantryScans` (fica sem contador até a primeira foto, sem quebrar) e recebe o roteiro antigo do servidor. Nesse caso as etapas do Pantry e da receita são puladas (âncoras aposentadas) e as novas só aparecem depois do deploy.
2. **App antigo com a API nova:** perde a etapa antiga do Pantry e a da receita (removidas do roteiro). As novas aparecem quando atualizar. É o comportamento previsto pelo motor.
3. **Splash branca no tema escuro:** quem usa escuro vê branco na abertura e depois o app escuro. Foi a decisão; se incomodar, o plugin `expo-splash-screen` aceita `dark: { backgroundColor, image }`.
4. **Outras cadeias de `getParent()`** ainda existem fora do Pulse AI (MeScreen, ShoppingListsScreen, FavoritesListScreen, AddToListSheet). Hoje estão na profundidade certa; vale migrar para os helpers quando essas telas mudarem de navegador.
5. **Estado do Pantry agora sobrevive a sair e voltar** (antes o `goBack` zerava). A leitura vencida já é tratada (pede foto nova sem gerar), mas uma confirmação deixada aberta reaparece horas depois. Se o Jon estranhar, dá para voltar à câmera quando a leitura vencer ao focar.
6. **Botões de 36 pt** ("Iniciar blend", "Fotografar geladeira"), no padrão do card antigo, com `hitSlop` no do carrossel. Abaixo de 44 pt no visual. Vale revisar o padrão do card na Home inteira.
7. **`HowToUseSheetFrame`** virou moldura genérica (usada também pelo detalhe da receita). O nome ficou antigo; renomear é cosmético.
8. **Rótulos das abas em pt-BR:** "Pulse AI" e "Pantry Scanner" ficaram em inglês nos dois idiomas, como na decisão. O tutorial em pt-BR antes chamava de "Scanner da despensa"; agora usa "Pantry Scanner" para bater com a aba.

## Arquivos

- **API:** `utils/pantryScanCycle.utils.ts` (+ teste), `utils/userProfile.utils.ts`, `controllers/pantryScanner.controller.ts` (só importa a função movida).
- **Shared:** `planLimits.ts` (+ teste), `tutorial/tutorial.content.ts` (+ teste).
- **Mobile, navegação:** `PulseAITabNavigator.tsx` (+ teste), `PulseAINavigator.tsx`, `pulseAiRoutes.ts`, `navigationAncestors.ts`, `screenViewTracking.ts`, `types.ts`, `App.tsx`, `services/notifications.service.ts`, `features/tutorial/tutorialScreens.ts`.
- **Mobile, telas e componentes:** `PulseAIScreen.tsx`, `PantryScannerScreen.tsx`, `ConversationHistoryScreen.tsx`, `HomeScreen.tsx`, `components/pulseAi/PulseAITabBar.tsx`, `components/pulseAi/ChatInput.tsx`, `components/home/{DailyRecipeCard, DailyRecipeDetailSheet, PantryFridgeCard}.tsx`, `components/home/{dailyRecipeSelection, dailyRecipeView}.ts`, `hooks/usePantryScanStatus.ts`, `services/auth.service.ts`.
- **Mobile, dados:** `locales/en.json`, `locales/pt-BR.json`, `features/tutorial/tutorialAnchors.ts`, `app.json`.
- **Docs:** `docs/api/endpoints.md`, `docs/tutorial/README.md`, este relatório.
