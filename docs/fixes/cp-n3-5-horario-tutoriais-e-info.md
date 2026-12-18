# CP-N3.5 — Horário da refeição, tutorial dos blocos 2 e 3, página Tutoriais no Perfil e botões ⓘ (sem nada hardcoded)

Data: 18/12/2026 · Base: `1af24cd` (CP-N3.4) · Status: implementado, **não commitado**.

Fora do CP: nenhuma biblioteca nova, `eas.json` intocado, nenhum `eas build`, nenhum script no banco, nada do `.env` impresso. O relatório `cp-n3-4-metas-e-onboarding.md` não foi tocado. Nenhum dado do usuário vai para log ou PostHog: o evento novo leva só o tema e o número de etapas.

**`eas.json` da raiz.** Ele já aparecia como apagado e não commitado antes do CP. Por decisão do Gabriel, ficou como estava; `apps/mobile/eas.json` continua existindo.

Como foi feito:
1. Quatro agentes de análise levantaram problemas ligados ao contexto (seção 7).
2. A implementação foi feita em sequência, com os achados aplicados quando estavam no escopo.

---

## 0. Decisões tomadas durante o CP (para o Gabriel confirmar)

| # | Ponto | Decisão |
|---|---|---|
| D1 | Nome do componente da roda | `components/me/DailyPulseTimeSheet.tsx` → **`components/ui/TimeWheelSheet.tsx`** (removido com `git rm`). Ele já servia ao Daily Pulse e ao horário da refeição. |
| D2 | Prévia do editor | É uma **tela própria só de exemplo**, `DietMealPreview` na pilha do Diário. O editor de verdade não abre com uma flag de "modo prévia", porque ele lê e grava o rascunho a cada toque. A prévia reaproveita o `DietItemsEditor` desabilitado (`pointerEvents="none"`, handlers vazios) e não importa rascunho, React Query, API nem storage (há um teste que confere os imports). |
| D3 | Metas no tour | O tour **não** entra em Minhas metas nem no consentimento: são rotas da raiz e pausam o tour. O roteiro fala das metas na etapa `me.goals` (os 3 modos); dentro da tela ficam os ⓘ do piso de calorias e da base da meta. |
| D4 | Builds antigos | Negociação pelo cabeçalho `x-tutorial-schema` (seção 2), sua escolha. |
| D5 | PostHog | Evento novo `tutorial_topic_started {topic, steps}`, sua escolha. `tutorial_started` continua igual; o tour por tema também emite `tutorial_started` com `mode: 'topic'` (`'topic'` foi incluído em `TUTORIAL_MODES`). |
| D6 | O que o tour por tema grava | Ao concluir ou pular um tema, todos os ids que aquele tema sabe mostrar entram em `seenStepIds`, incluindo os de condição falsa, para não voltarem como novidade. **Sem `status` e sem `lastStepId`**: o tema não conclui nem dispensa o tour completo e não mexe no ponto de retomada. Ao fim, volta para o Perfil. |
| D7 | ⓘ trocando ícones soltos | Os `information-circle` que já existiam são todos decorativos (nenhum abre nada), então **nenhum foi trocado**: a troca mudaria o comportamento. |
| D8 | Etapas removidas | `home.dailyRecipe`, `pulseAi.pantry` e `pulseAi.pantryPro` já tinham saído no CP-D2. Agora estão em `TUTORIAL_RETIRED_STEP_IDS`: o PATCH continua aceitando esses ids e eles nunca voltam a ser usados. |

## 1. A roda de horário travava: causa e conserto (Tarefa 1)

**Sintoma.** Depois de alguns giros, a roda parava de responder ou voltava para outro número. No horário da refeição era pior que no Daily Pulse.

**Causa.** Eram duas, e as duas estavam no componente compartilhado:
1. **`scrollTo` animado dentro do gesto.** O `onScrollEndDrag` e o `onMomentumScrollEnd` chamavam `scrollTo({animated: true})` para "encaixar" o número. Isso brigava com o encaixe nativo (`snapToInterval`): o iOS cancelava a inércia, o Android disparava outro fim de rolagem, e a roda entrava num laço de correções e travava o toque.
2. **O efeito de abertura disparava de novo a cada renderização.** No editor da refeição, a hora inicial vinha de `new Date()` calculado no render. Como o valor mudava a cada render, o efeito "abriu a folha, posicione as rodas" rodava de novo e jogava a roda de volta no meio do giro.

**Conserto (`TimeWheelSheet.tsx`):**
- As rodas **só leem** a posição. `onScroll`, `onScrollEndDrag` e `onMomentumScrollEnd` só calculam o índice (`timeWheelIndexFromOffset`). Nenhum `scrollTo` acontece durante o gesto.
- A posição inicial é um `contentOffset` fixado em `useState`, com um único `scrollTo` não animado no `onLayout`. A foto do valor inicial é tirada só na transição fechada → aberta (`wasVisibleRef`), e um `openKey` remonta as rodas a cada abertura.
- No editor, `openTimeSheet()` calcula a hora no momento do toque e guarda em estado (`timeSheetInitial`). Assim o valor fica estável enquanto a folha está aberta.
- **Leitor de tela:** cada roda é `accessibilityRole="adjustable"`, com rótulo (Horas/Minutos), `accessibilityValue` e as ações incrementar/decrementar. Essas ações usam `scrollTo` animado, o que pode, porque acontecem fora do gesto.
- **Sem número solto:** os tokens novos `timeWheel` e `sheetMotion` ficam em `packages/shared/src/tokens.ts`. O arquivo entrou na trava de layout com regras extras do N3.5: `fontSize`, `letterSpacing` negativo, mola, `zIndex`, `scrollEventThrottle` e `snapToInterval`.

Testes: `TimeWheelSheet.test.tsx` (11) cobre giros seguidos nas duas rodas, confirmar no meio da inércia, nenhum `scrollTo` durante o gesto (espião no protótipo do `ScrollView`), render do pai, reabrir, bloqueio do tour e acessibilidade. `DietMealEditorMarks.cpN33.test.tsx` ganhou dois testes que conferem que a hora inicial não muda com a folha aberta, com e sem horário na refeição.

## 2. Compatibilidade com builds antigos (Tarefa 2)

O app até o CP-N3.4 valida o roteiro com `schemaVersion: 1` e uma **lista fechada** de condições (`isPro`, `notPro`, `hasBlendi`, `noBlendi`). O campo novo `topic` não é problema, porque o zod descarta chaves desconhecidas. O problema é que `hasDiet` e `noDiet` fariam o app antigo **recusar o roteiro inteiro**. Ele ficaria com a cópia embutida, sem quebrar, mas sem nenhuma correção de texto.

Como ficou:

| Quem pede | O que a API serve |
|---|---|
| App novo (`x-tutorial-schema: 2`) | Roteiro v4 inteiro: `schemaVersion: 2`, com `topic`, `fullTourOnly`, `hasDiet` e `noDiet`. |
| App antigo (sem cabeçalho, ou com valor menor que 2) | `toLegacyTutorialContent(v4)`: tira as etapas com condição nova, apaga `topic`/`fullTourOnly` e põe `schemaVersion: 1`. É **validado com o schema antigo** antes de sair; se não passar, dá 500 em vez de um roteiro que o app recusaria. |

- **ETag por variante** (`"tutorial-<schema>-<contentVersion>-<hash>"`) e `Vary: x-tutorial-schema`, para que nenhum cache entregue uma variante a quem pediu a outra. Se o app novo mandar o ETag antigo, recebe 200 com o roteiro novo.
- **PATCH de progresso:** aceita os ids atuais mais os aposentados. Assim a fila do app antigo, que pode guardar `home.dailyRecipe`, nunca trava em 400.
- O app antigo vê as etapas novas sem condição de dieta (Registrar, Diário, Listas, prévia, Blend). Telas e âncoras que ele não conhece são puladas sem ser marcadas como vistas e aparecem como novidade quando a pessoa atualizar.
- Testes: `tutorial.service.test.ts` (variante legada válida no schema 1, ETags diferentes) e `tutorial.controller.test.ts` (sem cabeçalho → formato 1, `Vary`, nenhum `topic`); no shared, o bloco "builds antigos" de `tutorialContent.test.ts`.

**Ordem de publicação:** API antes do app, ou junto com ele. Se o app novo sair antes, ele ainda não quebra:
- A API antiga entrega o roteiro v3, que o schema novo recusa (`topic` agora é obrigatório).
- A cópia v3 guardada no aparelho também é recusada, pelo mesmo motivo.
- `loadTutorialContent` então usa a cópia embutida v4, que já tem tudo.

O custo é ficar sem correção de texto pelo servidor até o deploy da API.

## 3. Motor do tutorial (Tarefa 2)

- **`topic` em toda etapa**, com lista fechada em `TUTORIAL_TOPICS` (home, register, diary, diet, blend, pulseAi, profile). O tour completo segue essa ordem (teste). `fullTourOnly` marca a abertura e o fechamento.
- **Tour por tema**, `controller.startTopic(topic)`: só as etapas do tema que se aplicam à pessoa. O que ele grava está na decisão D6.
- **Navegação dentro da pilha do Diário:** `TrackMain` (segmento Dia), `TrackLists` (segmento Listas), `DietPlan` e `DietMealPreview`, com `pop: true` (não empilha um segundo TrackMain) e `initial: false`.
  - Uma âncora em tela da pilha só vale com aquela rota em foco (`isTutorialScreenFocused`), porque o TrackMain continua montado embaixo de Minha dieta.
  - No fim do tour (`endTour`), a pilha do Diário volta como estava: a prévia sai sempre, e Minha dieta sai se a pilha estava na raiz quando o tour começou.
- **Condições `hasDiet` e `noDiet`:** vêm do `useDietPlan` no Provider. Dieta ainda carregando conta como "sem dieta". Quando a dieta muda, o plano é refeito e a página Tutoriais atualiza (`subscribePlan`).
- **Consertos que os agentes acharam:**
  - O botão voltar do Android ficava morto com o tour pausado (por exemplo, com uma folha aberta). Agora ele só é capturado com o tour na frente.
  - Abrir Minha dieta pelo tour apagava a dispensa do convite do card Hoje. Agora não apaga, por causa da flag `isTutorialTourActive`.

## 4. Roteiro contentVersion 4: etapas novas e revistas (Tarefa 4)

54 etapas no total. Nenhum id da v3 saiu (teste). As etapas novas têm `addedInVersion: 4`, então quem já viu o tour vê só elas no modo novidades, uma vez. As revistas mantêm o id, então quem já viu não as vê de novo.

| | id | tema | tela | condição | pt-BR |
|---|---|---|---|---|---|
| REVISTA | `home.welcome` | home | Home | — | **Boas-vindas ao BLENDi Pulse**: Este é um tour rápido pelo app. Vamos passar por Início, Registrar, Diário, Minha dieta, Blend, Pulse AI e Perfil e mostrar o que cada parte faz. Leva alguns minutos. Você pode pular quando quiser e rever qualquer parte depois em Perfil, em Tutoriais. |
| REVISTA | `home.rings` | home | Home | — | **Seus anéis do dia**: Os anéis comparam proteína, carboidratos, calorias e água com as suas metas do dia. Eles enchem conforme você registra refeições, blends e água e recomeçam todo dia. Os valores nutricionais são estimativas. Mude as metas em Perfil, em Minhas metas. |
| NOVA | `register.button` | register | Home | — | **Registre qualquer coisa**: Toque em Registrar para anotar o que você comeu ou bebeu. Ele abre uma refeição da dieta, o registro rápido com calorias e macros, os seus alimentos, as refeições salvas, a água e o blend com o timer. |
| NOVA | `blend.fromRegister` | blend | Home | — | **O Blend fica no Registrar**: Para fazer um shake com o timer, toque em Registrar e escolha Blend. O Blend rápido no Início também abre o timer. |
| REVISTA | `track.shoppingLists` | diary | TrackMain | — | **Listas**: Listas guarda a sua dieta, os seus alimentos, as refeições salvas e as listas de compras. Mande ingredientes de receitas e favoritos para uma lista de compras e marque no mercado. |
| NOVA | `diary.mealAdd` | diary | TrackMain | — | **Adicione a uma refeição**: Cada refeição do dia tem o seu botão de mais. Toque nele para registrar direto naquela refeição, pela dieta, pelos seus alimentos, por uma refeição salva ou pelo registro rápido. |
| NOVA | `diary.planned` | diary | TrackMain | hasDiet | **Planejado pela dieta**: Com uma dieta em Minha dieta, cada refeição do Dia mostra o que está planejado para ela, para você comparar com o que registrou. |
| NOVA | `diet.todayCard` | diet | Home | hasDiet | **Marque a refeição com um toque**: O card Hoje no Início mostra as refeições da sua dieta. Toque em uma refeição para marcar que comeu. Segure para escolher ¼, ½ ou ¾, trocar a opção, ou avisar que comeu diferente ou pulou. Logo depois aparece Desfazer. |
| NOVA | `diet.listsEntries` | diet | TrackLists | — | **Minha dieta e seus alimentos**: Em Listas ficam Minha dieta, Meus alimentos com o que você come sempre e Refeições salvas com as combinações que você repete. Tudo isso pode ser registrado pelo Registrar. |
| NOVA | `diet.empty` | diet | DietPlan | noDiet | **Dois jeitos de montar**: Só metas diárias: digite as calorias e os macros do dia. Montar refeições: cadastre cada refeição com os alimentos e as opções. Escolha o que combina com o seu plano, da nutricionista ou feito por você. |
| NOVA | `diet.plan` | diet | DietPlan | hasDiet | **A sua dieta**: Aqui você vê quem montou a dieta, desde quando ela vale e os tipos de dia, como treino e descanso. Cada tipo de dia pode ter as suas refeições. |
| NOVA | `diet.planTotals` | diet | DietPlan | hasDiet | **Total do dia e metas**: O total das refeições do tipo de dia escolhido, ao lado das metas da dieta, para você conferir se fecham. Os valores são estimativas. |
| NOVA | `diet.preview` | diet | DietMealPreview | — | **Prévia do editor de refeição**: É assim que uma refeição da dieta fica por dentro. Os dados aqui são só um exemplo e nada é salvo. Vamos passar por cada parte. |
| NOVA | `diet.previewNameTime` | diet | DietMealPreview | — | **Nome e horário**: Dê um nome à refeição e, se quiser, um horário. O horário deixa as refeições em ordem ao longo do dia. |
| NOVA | `diet.previewDayTypes` | diet | DietMealPreview | isPro | **Tipos de dia**: Escolha em quais tipos de dia esta refeição acontece, como treino ou descanso. Cada tipo de dia pode ter as suas refeições. |
| NOVA | `diet.previewDayTypesFree` | diet | DietMealPreview | notPro | **Tipos de dia**: Tipos de dia, como treino ou descanso, deixam cada dia com as suas refeições. O cadeado mostra que eles fazem parte do Pulse Pro. No plano grátis, toda refeição vale para todos os dias. |
| NOVA | `diet.previewMode` | diet | DietMealPreview | — | **Por totais ou por alimentos**: Preencha uma opção por totais, digitando as calorias e os macros, ou por alimentos, escolhendo cada alimento e a quantidade. Com alimentos, o total é somado para você. |
| NOVA | `diet.previewOptions` | diet | DietMealPreview | — | **Opções A, B e C**: Uma refeição pode ter mais de uma opção, como ovos ou iogurte no café da manhã. A estrela marca a opção usada nas metas. Opção com cadeado faz parte do Pulse Pro. |
| NOVA | `diet.previewFoods` | diet | DietMealPreview | — | **Alimentos e quantidades**: Cada alimento mostra a quantidade e a unidade, como gramas, mililitros ou unidades. Mude a quantidade e o total acompanha. |
| NOVA | `diet.previewTotal` | diet | DietMealPreview | — | **Total da refeição**: As calorias e os macros desta opção, somados a partir dos alimentos escolhidos. Os valores são estimativas. |
| NOVA | `diary.segments` | diary | TrackMain | — | **Dia, Progresso e Listas**: O Diário se divide em Dia, Progresso e Listas. Dia mostra o que você registrou hoje, Progresso mostra o histórico em gráficos e Listas guarda a sua dieta, os seus alimentos e as listas de compras. |
| REVISTA | `track.history` | diary | TrackMain | — | **Progresso e gráficos**: Progresso mostra as suas refeições, macros, água, blends e suplementos ao longo do tempo em gráficos, para enxergar os seus hábitos. |
| REVISTA | `me.goals` | profile | Me | — | **Minhas metas**: Escolha como as metas do dia são definidas: o BLENDi calcula pelo seu corpo e objetivo, elas seguem a dieta de Minha dieta, ou você digita. Os anéis do Início seguem essas metas. |
| REVISTA | `me.replay` | profile | Me | — | **Tutoriais**: Abra Tutoriais para ver o tour completo de novo ou só uma parte, como Minha dieta ou Registrar. Cada parte mostra quantas etapas tem para você. |
| REVISTA | `end.done` | home | Home | — | **Tudo pronto**: Esse foi o tour. Comece registrando a sua primeira refeição ou peça uma receita ao Pulse AI. Você pode rever qualquer parte deste tour em Perfil, em Tutoriais. |

**Regras de texto (Jon), conferidas pelo teste do shared:**
- Sem travessão e sem "!".
- Title Case nos títulos em inglês. Por isso o título de `diet.previewOptions` em inglês é "Meal Options": o "A" de "Options A, B and C" conta como palavra pequena.
- Valores nutricionais sempre ditos como estimativa (`home.rings`, `diet.planTotals`, `diet.previewTotal`).
- Nada de "seu BLENDi" fora de `hasBlendi`.
- Nenhum "3"/"três" solto.

Âncoras novas, todas no catálogo `tutorialAnchors.ts`; o teste de âncoras confere roteiro × catálogo × telas:

| Âncora | Onde |
|---|---|
| `register.button` | Botão Registrar da barra de abas |
| `diary.segments` | Seletor Dia/Progresso/Listas |
| `diary.mealAdd` | Cabeçalho do primeiro grupo de refeição |
| `diary.planned` | Primeiro bloco planejado |
| `diet.todayCard` | Card Hoje |
| `diet.listsEntries` | Entradas de Listas |
| `diet.planEmpty`, `diet.planOverview`, `diet.planTotals` | Minha dieta |
| `dietPreview.banner`, `.nameTime`, `.dayTypes`, `.mode`, `.options`, `.foods`, `.total` | Prévia |

## 5. Página Tutoriais no Perfil (Tarefa 5)

A linha `me.replay` do Perfil, que agora se chama "Tutoriais", abre a rota de raiz `Tutorials` (`features/tutorial/TutorialsScreen.tsx`):
- **"Tutorial completo"** mostra o total de etapas desta pessoa, contando abertura e fechamento. Ao tocar, apaga o progresso e recomeça, como o antigo "Ver tutorial de novo".
- **"Por tema"** tem um item por tema de `TUTORIAL_TOPICS`, com título, descrição e "N etapas". Ao tocar, a página fecha e o tema roda.
- **A lista sai do plano** (roteiro + condições da pessoa). Tema sem etapa aplicável não aparece, e a contagem muda com Pro e com dieta.
- **Sem rede**, a lista sai da cópia embutida ou da última baixada (teste). Enquanto o roteiro não carrega, aparece o aviso "Carregando…".
- **Leitor de tela:** cada item é um botão com "título. descrição. N etapas". Usa os tokens de cor, então funciona no claro e no escuro, e o texto está em en/pt-BR no namespace `tutorials.*`.

## 6. Botões ⓘ (Tarefa 6)

`components/ui/InfoButton.tsx` tem três peças:
- **`InfoButton`**: ícone `information-circle-outline` em `sizes.iconMd`, com `hitSlop` calculado para chegar a `sizes.touchTarget`. O leitor de tela lê "Saiba mais sobre <tema>".
- **`InfoSheet`**: folha no mesmo padrão das folhas da dieta. Pausa o tour enquanto aberta (`useTutorialBlockingSurface`) e fecha pelo X, pelo fundo e pelo voltar do Android.
- **`WithInfo`**: põe o rótulo da seção com o ⓘ ao lado.

Os temas estão numa lista só, `components/ui/infoTopics.tsx` (`INFO_TOPICS`), e o texto fica em `info.<tema>.{topic,title,body}`.

No máximo um ⓘ por seção, e nunca dentro de outra folha ou Modal:

| Tela | Seção | Tema | O que explica |
|---|---|---|---|
| Minha dieta (sem dieta) | Título do estado vazio | `dietFormats` | Só metas diárias × montar refeições |
| Minha dieta | Tipos de dia | `dayTypes` | Treino/descanso, dias da semana; Pro |
| Minha dieta | Total do dia | `declaredTargets` | Total somado × metas escritas na dieta; estimativa |
| Editor da refeição | Horário | `mealTime` | Opcional; ordena as refeições |
| Editor da refeição | Opções | `mealOptions` | Alternativas; a estrela vale para as metas |
| Editor da refeição | Modo (por totais / por alimentos) | `mealMode` | Quando usar cada um; estimativa |
| Novo alimento | Base | `userFoodBase` | 100 g × 100 ml × unidade; a base não muda depois |
| Novo alimento | Porções | `userFoodServings` | Porções e quando a densidade é preciso |
| Minhas metas | Modo da meta | `calorieFloor` | Mínimo de calorias e orientação profissional |
| Minhas metas → dieta | Base da meta | `targetsBasis` | Totais declarados × soma calculada; estimativa |

O ⓘ do modo fica no `DietItemsEditor` por uma prop nova, `modeLabelAccessory`. Só o editor passa essa prop; a prévia não tem ⓘ.

## 7. Riscos e problemas relacionados (análise dos agentes)

**Consertados neste CP, porque estavam no contexto:**
- Botão voltar do Android morto com o tour pausado (seção 3).
- Tour empilhando um segundo TrackMain (agora `pop: true`).
- Abrir Minha dieta pelo tour reabria o convite do card Hoje (seção 3).
- A roda de horário, inclusive a do Daily Pulse (seção 1).
- Comentários em `tutorial.content.ts` e `tutorial.service.ts` apontavam para um teste que não existe.
- Não havia teste de paridade global en × pt-BR. Agora há `locales/localesN35.test.ts`: as 2.838 chaves batem.
- **Folhas que não pausavam o tour** (ajuste pedido depois da primeira entrega). Agora chamam `useTutorialBlockingSurface` no mesmo padrão das outras folhas:

  | Folha | Valor passado ao hook |
  |---|---|
  | `CopyDayPickerSheet` | `visible` |
  | `PendingQueueNotice` | `open && hasItems` |
  | Folha do nome da lista em `ShoppingListsScreen` | `isMounted` |
  | Folha do suplemento em `ManageStackScreen` | `sheetMounted` |

  - Folha com animação de saída usa o estado de montada, então o tour segue pausado até ela sumir.
  - No `PendingQueueNotice`, se a fila esvazia com a folha aberta, o componente some com o Modal e `open` continua `true`. Por isso o hook usa `open && hasItems`: sem isso o tour ficaria pausado sem nada na tela.
  - Um teste por folha (aberta pausa, fechada libera), mais um para a fila que esvazia. Estão em `features/copy/copyAndQueue.cpN23.test.tsx` e `screens/tutorialBlockingSheets.cpN35.test.tsx`.
  - A folha do nome da lista ganhou `testID="shopping-list-name-sheet-backdrop"` no fundo, para o teste.

**Não consertados (fora do escopo; vale abrir um CP de limpeza):**
1. **Fila de progresso pode travar.** `updateTutorialProgressSchema` é `.strict()` e a fila para no primeiro 4xx, com a operação recusada presa no começo. Um campo novo no PATCH publicado no app antes da API travaria a fila. A regra "campo novo no PATCH sai primeiro na API" está anotada em `docs/tutorial/README.md`; o mecanismo continua igual.
2. **Âncora conhecida que nunca monta** deixa o tour 5 s escurecido e sem Pular antes de seguir. Hoje só acontece quando a tela fica sem dados.
3. **`EditSettingSheet` zera o valor quando `currentValue` muda** com a folha aberta. É a mesma classe de bug do efeito de abertura da roda.
4. **i18n antigo** tem 32 travessões e 6 "!" por idioma, fora dos namespaces do N3.5. O teste novo cobre só `info`, `tutorials`, `diet.preview`, `timeWheel` e `tutorial.replayRow`.
5. **Folhas do Registrar e da marcação de refeição** (`RegisterSheet`, `DietMarkSheet`) são Modals, então o tour não consegue apontar para dentro delas. As etapas apontam para o botão e o card e explicam no texto.
6. **Minha dieta com rascunho sujo:** se o tour sair de Minha dieta com um rascunho não salvo, o `beforeRemove` mostra o Alert de descartar. O `restoreTutorialStacks` só tira Minha dieta se a pilha estava na raiz, que é o caso comum de quem não estava editando.

**Riscos do próprio CP:**
- **App antigo com a API nova** perde as etapas `hasDiet`/`noDiet`, que somem na conversão. É o comportamento esperado.
- **App novo com a API antiga** fica com a cópia embutida (seção 2).
- **`TrackLists`** depende do parâmetro `segment: 'lists'` do TrackMain (tipo `DiarySegment`). Nenhum teste automático abre o segmento de verdade. Se o seletor do Diário mudar, confira `tutorialScreens.ts` e o passo 4 do teste no aparelho.
- **A prévia é uma rota da pilha do Diário com `gestureEnabled: false`.** Se o tour travar nela, a saída é o voltar do cabeçalho; ela também fecha sozinha quando o tour acaba.

## 8. Testes e verificação (Tarefa 8)

Tudo rodado no fim, depois de `pnpm build` no shared (o `@blendi/shared` é lido do `dist`):

| Verificação | Resultado |
|---|---|
| Typecheck shared (`pnpm typecheck`, as duas tsconfigs) | limpo |
| Typecheck API (`npx tsc --noEmit`) | limpo |
| Typecheck mobile (`npx tsc --noEmit -p .`) | limpo |
| Lint (`pnpm -r lint`; o mobile roda com `--max-warnings 0`) | limpo, depois de 3 ajustes: `useMemo` de estilos no `TimeWheelSheet`, que a regra `no-unused-styles` não enxerga, e 2 asserções de tipo desnecessárias |
| Testes do shared | **500/500** |
| Testes da API | **2289/2289** |
| Testes do mobile (`npx jest`) | **2220/2220** em 176 suítes |

**Nova rodada, depois do ajuste das 4 folhas:**

| Verificação | Resultado |
|---|---|
| Build do shared | ok |
| Typecheck (shared, API, mobile) | limpo |
| Testes do shared | **500/500** |
| Testes da API | **2289/2289** |
| Testes do mobile | **2225/2225** em 177 suítes |
| Lint | limpo, depois de trocar uma leitura de `accessibilityState` no teste novo por `toBeEnabled()`; o lint completo do mobile e o teste rodaram de novo depois disso |

Também confirmei que os testes novos pegam a regressão: tirando o hook da `CopyDayPickerSheet` e do `ManageStackScreen`, os 2 testes correspondentes falham; com o hook de volta, passam.

Na primeira rodada, depois dos ajustes de lint, foram rodados de novo: lint completo do mobile, typecheck do mobile, as suítes de `components/ui`, `features/tutorial` e `locales` (202/202) e a trava de layout do shared.

Testes novos ou alterados neste CP:
- **Shared:**
  - `tutorialContent.test.ts`: roteiro v4, temas, ordem, `fullTourOnly`, ids da v3 que nunca saem, aposentados, condições de dieta, conversão legada e resolução do cabeçalho.
  - `events.test.ts`: evento novo.
  - `dietConstants.guard.test.ts`: arquivos do N3.5 e regras extras.
- **API:**
  - `tutorial.service.test.ts`: variante legada e ETag por variante.
  - `tutorial.controller.test.ts`: GET sem cabeçalho, `Vary`, ETag cruzado.
- **Mobile:**
  - `components/ui`:
    - `TimeWheelSheet.test.tsx` (11)
    - `InfoButton.test.tsx` (6): abre, fecha pelo X e pelo fundo, pausa o tour, acessibilidade, `WithInfo`, todos os temas.
  - `locales/localesN35.test.ts` (6): paridade global en × pt-BR, regras de texto dos namespaces novos, temas do ⓘ completos, "estimativa".
  - `features/tutorial`:
    - `TutorialController.cpN35.test.ts` (11): tema, gravação sem status, pular, condição falsa no "visto", tema vazio, sem rede, beginTour/endTour, hasDiet/noDiet, total do tour completo.
    - `tutorialTopics.cpN35.test.tsx` (15): resumo por tema com o roteiro real nas 4 combinações de Pro × dieta, página Tutoriais, pilha do Diário, foco de rota.
    - `TutorialProvider.test.tsx`: temas e `startTopic` pelo contexto, `tutorial_topic_started`.
    - `tutorialAnchors.test.ts`: telas novas, combinações de Pro × dieta.
  - `features/diet`:
    - `DietMealPreviewScreen.cpN35.test.tsx` (7): faixa, âncoras do roteiro, grátis × Pro, nada gravado, imports proibidos, sai sem tour, ids do exemplo.
    - `DietMealEditorMarks.cpN33.test.tsx`: hora inicial estável.
  - `MeScreen.test.tsx`: a linha Tutoriais abre a página.

## 9. Teste no aparelho (uma linha por etapa)

1. **Roda (Daily Pulse):** Perfil → horário do Daily Pulse → girar horas e minutos 5 vezes cada, rápido e devagar → Confirmar → reabrir: abre no valor salvo e não trava.
2. **Roda (refeição):** Minha dieta → uma refeição → Horário → girar várias vezes → confirmar no meio da inércia: grava o número do centro.
3. **Roda com leitor de tela:** VoiceOver/TalkBack na roda → deslizar para cima e para baixo muda hora e minuto e lê o valor.
4. **Tour completo (conta nova, sem dieta):** abre na Home → Registrar → Diário (Dia, mais da refeição, Progresso, Listas) → Minha dieta vazia → prévia com a faixa "Exemplo" → Blend → Pulse AI → Perfil → Tudo pronto.
5. **Tour completo com dieta:** aparecem card Hoje, planejado no Diário, Minha dieta e Total do dia; não aparece "Dois jeitos de montar".
6. **Plano grátis × Pro na prévia:** grátis mostra a etapa do cadeado nos tipos de dia; Pro mostra a outra.
7. **Fim do tour:** voltar ao Diário → a pilha está na raiz, sem prévia nem Minha dieta sobrando; se Minha dieta já estava aberta antes, ela continua.
8. **A prévia não grava:** depois do tour, abrir Minha dieta → nenhuma refeição de exemplo, rascunho igual ao de antes.
9. **Pular no meio da prévia:** a prévia fecha sozinha.
10. **Modo novidades:** conta que já concluiu o tour v3 → abrir a Home após atualizar → só as etapas novas, uma vez; fechar e abrir de novo: não volta.
11. **Página Tutoriais:** Perfil → Tutoriais → "Tutorial completo" com o total e um item por tema com "N etapas"; o tema Dieta muda de contagem com e sem dieta.
12. **Um tema:** Tutoriais → Diário → só as etapas do Diário → Concluir → volta ao Perfil; a Home não reabre o tour completo.
13. **Tutoriais sem rede:** modo avião → Perfil → Tutoriais → a lista aparece e o tema roda.
14. **Idioma e tema:** trocar para inglês e para o modo escuro → Tutoriais, ⓘ e prévia com texto e cores certos.
15. **Voltar do Android:** com o tour na frente, volta uma etapa; com uma folha aberta e o tour pausado (ex.: Registrar), o voltar fecha a folha em vez de não fazer nada.
16. **Cada ⓘ** (seção 6): tocar → abre a folha com o texto → fechar pelo X, pelo fundo e pelo voltar.
17. **ⓘ com leitor de tela:** lê "Saiba mais sobre <tema>, botão".
18. **Convite do card Hoje:** dispensar o convite → rodar o tema Dieta → o convite continua dispensado.
19. **App antigo (build do N3.4) com a API nova:** o tour abre normal, sem as etapas de dieta, e o progresso sincroniza sem erro.

## 10. Correções depois do teste no aparelho (18/12/2026)

O teste no aparelho mostrou 4 problemas. Os 4 prints eram do modo novidades: 17 etapas para uma conta com dieta e sem Pro.

| # | Sintoma | Causa | Correção |
|---|---|---|---|
| 1 | Página Tutoriais em "Carregando os tutoriais." para sempre; "Tutorial completo" sem efeito | A rota `Tutorials` é da raiz (ao lado de `AppFlow`), e o `TutorialProvider` ficava só dentro do `AppNavigator`. A página lia o valor padrão do contexto: `topics: []`, `replay`/`startTopic` vazios. O teste da página simulava o `useTutorial` e não pegou. | O `TutorialProvider` envolve o stack raiz no `RootNavigator`, sempre o mesmo nó, para trocar de ramo não remontar a navegação. A prop nova `active` só liga o motor no ramo do app; fora dele não há motor, balão nem busca da dieta (`useDietPlan({ enabled })`). O `AppNavigator` não monta mais o Provider. |
| 2 | Registrar (etapas `register.button` e `blend.fromRegister`): destaque deslocado para baixo, com o topo do círculo fora do recorte | A âncora embrulhava o item inteiro da barra, e o círculo do "+" sobe para fora dele (margem negativa de cerca de −28 pt, `tabBarMetrics.ts`). `measureInWindow` não inclui o que transborda. | A âncora vai no círculo (`tab-register-shell`, no `tabBarIcon` do `AppNavigator`), só na cópia `focused: false`, porque a barra desenha o ícone duas vezes. O `RegisterTabButton` voltou a ser só o botão. |
| 3 | Prévia, etapa dos alimentos: destaque até o fim da tela, cobrindo a barra de abas, e a tela não rolava | Duas causas. (a) Âncora mais alta que a área visível contava como visível com o topo em qualquer ponto, mesmo no fim, então não rolava. (b) O recorte só era limitado pela janela, não pela área da rolagem. | (a) Âncora alta só conta como visível com o topo na parte de cima (a 20%). (b) A âncora dentro da rolagem é recortada pela área visível (`clipRectToViewport`), tanto na primeira medida quanto nas re-medidas (`measureAnchor` recebe a tela). (c) `dietPreview.foods` passou a ser só a primeira linha de alimento: a lista inteira passa da tela e o balão não teria lugar. |
| 4 | Home rolada nas etapas do Registrar ("Hoj" embaixo do relógio) | A âncora da barra está fora da rolagem da Home. `measureLayout` falhava e o plano B voltava ao topo e rolava até a altura da barra, cerca de 80% de uma tela, sem trazer nada à vista. | Sem `measureLayout` (âncora fora do conteúdo), não rola. O plano B saiu. |

Testes novos ou alterados:
- **Página Tutoriais com o Provider real** (`TutorialsScreen.provider.cpN35.test.tsx`, 3): sai do "Carregando", lista os temas, o tema roda; com o Provider desligado, fica no aviso.
- **RootNavigator** (`healthDataConsent.cpN34.test.tsx`, +4): tutorial ligado no ramo do app com `Tutorials` dentro; desligado no consentimento, no onboarding e sem login.
- **Geometria** (`tutorialMeasure.cpN35.test.ts`, 12): âncora alta, recorte, rolagem até 20%, âncora fora da rolagem não rola nem recorta.
- **Registrar** (`register.cpN22.test.tsx`, +1): a âncora embrulha só o círculo, não o rótulo.

Ficou como estava:
- O destaque continua um quadrado arredondado em volta do círculo do "+". Torná-lo redondo exigiria um campo de forma da âncora passando pelo motor; o problema era a posição.
- Na prévia, o tipo de dia selecionado no exemplo é "Treino", que aparece com cadeado para quem não é Pro.

Teste no aparelho destas correções:
20. **Tutoriais:** Perfil → Tutoriais: a lista aparece na hora com "Tutorial completo" e os temas; um tema roda; "Tutorial completo" recomeça o tour.
21. **Registrar:** na etapa do Registrar, o destaque fica centrado no círculo do "+" e a Home não rola.
22. **Alimentos na prévia:** a tela rola, o destaque fica na primeira linha de alimento, não cobre a barra de abas, e o balão não fica por cima.
23. **Outras etapas em listas** (Diário, Minha dieta): o destaque nunca passa por trás da barra de abas.

**Verificação destas correções:**

| Verificação | Resultado |
|---|---|
| Build do shared | ok |
| Typecheck (shared, API, mobile) | limpo |
| Testes do shared | **500/500** |
| Testes da API | **2289/2289** |
| Testes do mobile | **2245/2245** em 179 suítes |
| Lint | limpo, depois de trocar `'on'`/`'off'` por `String(active)` no simulado do teste de consentimento (regra de texto literal do i18n). O lint completo do mobile e esse teste (20/20) rodaram de novo depois disso. |
