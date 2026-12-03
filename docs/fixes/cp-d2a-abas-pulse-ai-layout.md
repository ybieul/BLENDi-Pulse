# CP-D2a — Abas do Pulse AI: layout corrigido, fundo sem emenda e topo mais limpo

**Data:** 03/12/2026 · **Base:** `1b32609` · **Sem commit** (como pedido)

> Nota de contexto: o prompt diz "CP-D2 (sem commit)", mas o CP-D2 já está commitado (`1b32609`). Isso não muda nada no trabalho; esta correção ficou como alteração local sobre esse commit.

## Resumo

| Entrega | Como ficou |
|---|---|
| Seletor | Ícone, nome e selo visíveis; linha com **50 pt** de altura mínima (aba de **44 pt** + padding 2 + borda 1, em cima e embaixo); destaque da aba selecionada inteiro dentro da linha. A altura cresce com a fonte; o nome corta com "…". |
| Fundo | **Uma** Aurora atrás do navegador inteiro (seletor + chat + Pantry). Seletor, chat e Pantry transparentes. Sem emenda, e a troca de aba não remonta o fundo. |
| Topo | Cabeçalho do chat sem o título "Pulse AI"; os 4 ícones numa linha de 44 pt (`toolbar`). Espaços menores entre a status bar, o seletor e o conteúdo. |
| Achado relacionado (corrigido) | Na etapa de ingredientes do Pantry, o **teclado cobria o fim da lista e o botão de gerar** desde o CP-D2. Explicação em "Problemas relacionados". |

## Tarefa 1 — Layout do seletor

### Causa (confirmada)

`PulseAITabBar.tsx` (CP-D2):

```
tabList (row, sem altura)
 └ tabSlot (flex: 1, coluna, sem altura)
    └ Pressable (flex: 1, minHeight: 44)
```

No React Native, `flex: 1` significa `flexGrow: 1, flexShrink: 1, flexBasis: 0`. O slot é uma **coluna**, então para o botão o eixo principal é o vertical. Com `flexBasis: 0`, a altura do botão que entra no cálculo do slot é **0**. O slot não tem altura própria e fica com 0. A linha (`alignItems: stretch`) fica com a altura dos slots, 0, mais o padding (2 + 2) e a borda (1 + 1): **~6 a 8 pt**, a "linha fina" dos prints. O `minHeight: 44` só vale **depois**, quando o Yoga resolve o filho dentro de um slot que já mediu 0. Por isso o botão é desenhado com 44 pt **transbordando** a linha (`overflow` visível) e fica embaixo das telas, que vêm depois na árvore e são desenhadas por cima. É o "destaque vazando para baixo" e a "etapa do tutorial contornando a linha achatada": a âncora `pulseAi.pantryTab` é o slot, que tinha ~0 pt.

O `flex: 1` no slot está certo: na **linha** ele divide a largura por igual. O erro era repetir `flex: 1` no botão, num eixo onde o pai não tem tamanho.

### Correção

- Aba: `flexGrow: 1` no lugar de `flex: 1`. A base volta a ser o conteúdo (`minHeight: 44`), e a altura da aba entra no slot e na linha. O `flexGrow` faz a aba preencher o slot quando o outro slot for mais alto (ex.: fonte grande com o selo).
- Linha: `minHeight` = `PULSE_AI_TAB_LIST_MIN_HEIGHT` (50), `alignItems: 'stretch'` explícito.
- Slot: `flex: 1` + `minWidth: 0` (só no eixo da linha: larguras iguais).
- Nome: `numberOfLines={1}` + `flexShrink: 1`. O ícone (18) e o selo (`flexShrink: 0`) não encolhem. Como a parte fixa da aba do Pantry soma ~64 pt e cada aba tem ≥ 144 pt mesmo a 320 pt, sobram ≥ 80 pt para o nome: ele pode cortar, mas não some.
- Fonte grande: `maxFontSizeMultiplier = 1.4` no nome e no selo. A altura cresce com a fonte (só `minHeight`, nenhuma `height` fixa; o selo passou de `height: 20` para `minHeight: 20`). Teto de 1.4 porque, num seletor de duas posições com 144 pt por aba, uma escala maior viraria "P…". O conteúdo do resto da tela continua com a escala completa.
- Espaços: `paddingHorizontal` do seletor 24 → 12 (mais largura para o nome em telas estreitas); padding interno da aba 8 pt, gap 4.

### Teste de regressão e o limite dele

`components/pulseAi/PulseAITabBar.test.tsx` (6 testes):
- nas duas abas: sem `flex`, `flexBasis` ≠ 0, sem `height`, `minHeight` ≥ 44;
- linha: `minHeight` = aba + 2 × (padding + borda), sem `height` e sem `overflow: hidden`; seletor sem `backgroundColor`;
- nome com `numberOfLines 1`, `flexShrink 1` e teto de escala; selo sem altura fixa e sem encolher;
- a âncora do tutorial embrulha a aba inteira (`collapsable={false}`, `flex: 1`, sem altura);
- papéis, seleção e toque como no CP-D2.

**Conferido:** com `flex: 1` de volta na aba, os 2 primeiros testes falham.

**Limite:** o Jest não tem Yoga, então não mede altura desenhada. O teste trava as **regras** que evitam este bug, não o resultado visual. Uma regressão por outro caminho (ex.: `height` fixa num invólucro novo, `position: absolute`, um pai novo com `flex: 1` sem altura) só aparece no aparelho: daí o checklist abaixo.

## Tarefa 2 — Fundo sem emenda

**Solução:** o `PulseAITabNavigator` ganhou `renderBackground`. O `PulseAINavigator` passa `<AuroraBackground intensity="reduced" />`, desenhada **uma vez** em `absoluteFill` atrás do seletor e das telas (`pointerEvents="none"`). O seletor perdeu o `backgroundColor`. As telas do chat e do Pantry perderam o `backgroundColor` e as Auroras próprias.

**Por que não manter a Aurora em cada tela e só deixar o seletor transparente:** o gradiente base da Aurora (`primary → secondary → primary`) é calculado na altura de quem o desenha. Uma Aurora só na área das telas começa em `primary` logo abaixo do seletor, e a de cima (se houvesse) estaria em outro ponto do gradiente: a emenda continuaria. Com um fundo só, o gradiente é contínuo. Ele também fica **fora** das rotas, então a troca de aba não o remonta e o fundo não pisca (testado: o fundo monta 1 vez em 3 trocas).

**Claro e escuro:** a Aurora já usa `useColors()` (base do tema ao vivo). Nada novo de cor.

**Efeitos colaterais conhecidos:**
- As etapas "lendo a foto" e "gerando receitas" do Pantry usavam a Aurora `full` (mais intensa). Agora usam a `reduced` comum. Uma Aurora `full` só na área da tela traria a emenda de volta. Se quiser a ênfase, dá para passar a intensidade para o navegador por contexto (fica para depois, se valer).
- A câmera tem fundo próprio opaco (`PREVIEW_BG`). A área abaixo do seletor é a câmera, como antes.
- Favoritos e Histórico (na pilha, por cima das abas) não mudam.

## Tarefa 3 — Topo mais limpo

- Cabeçalho do chat: **sem título**. Esquerda: nova conversa, histórico. Direita: "Como usar", favoritos. Todos com 44 × 44 e rótulo de acessibilidade (os mesmos de antes). A linha tem `accessibilityRole="toolbar"`. O "Como usar" passou de 32 × 44 com `hitSlop` e ícone de 18 para **44 × 44 com ícone de 24**, igual aos outros.
- Textos: nenhum texto novo. A chave `navigation.pulseAI` continua em uso na barra de abas do app.

### Medidas finais

| Trecho | Antes (CP-D2, como foi desenhado) | Agora |
|---|---|---|
| Status bar → linha do seletor | `insets.top` + 8 | `insets.top` + **4** |
| Linha do seletor | 50 (desenhada com ~8 pelo bug) | **50 mín.** (aba 44) |
| Seletor → ícones do chat | 4 + 8 | **4** |
| Linha de ícones do chat | 8 + 44 + 12 = 64 | **44 + 2 = 46** |
| **Total do topo** (iPhone com Dynamic Island, `insets.top` 59) | 59 + 8 + 50 + 4 + 64 = **185** | 59 + 4 + 50 + 4 + 46 = **163** (−22 pt) |
| Laterais do seletor | 24 | **12** |

**Dynamic Island/notch:** o seletor começa em `insets.top + 4`. No iPhone com Dynamic Island, o `insets.top` (59) já fica abaixo da ilha (que termina por volta de 48 pt). Nada encosta.

### Âncoras do tutorial

| Âncora | Onde estava | Onde está | Roteiro |
|---|---|---|---|
| `pulseAi.history` | cabeçalho, esquerda | igual | `below`, sem mudança |
| `pulseAi.howToUse` | ao lado do título (centro) | cabeçalho, direita (antes de favoritos) | `below`. O texto ("Toque aqui…") não fala de posição |
| `pulseAi.favorites` | cabeçalho, direita | igual | `below` |
| `pulseAi.pantryTab` | slot da aba (achatado) | slot da aba (inteiro, ≥ 50 pt) | `below`. O destaque agora pega a aba inteira |
| `pulseAi.usage`, `pulseAi.input` | sem mudança | — | — |

Os ids não mudaram e as âncoras continuam no mesmo componente. O teste do catálogo (`tutorialAnchors.test.ts`) passa sem alteração. A única mudança no `TutorialAnchor` é uma prop opcional `testID` (só para teste).

## Problemas relacionados (além do escopo pedido)

Procurei o que o mesmo tipo de mudança do CP-D2 (telas que passaram a ficar **abaixo** de um seletor, num navegador novo) poderia quebrar além do visual.

### 1. Teclado cobrindo a etapa de ingredientes do Pantry (corrigido)

O `KeyboardAvoidingView` do React Native calcula a sobreposição do teclado com a posição da própria View **em relação ao pai** (`onLayout`), não à janela (conferido no código do RN 0.81: `frame.y + frame.height - keyboardScreenY`). Antes do CP-D2, o Pantry começava no topo da tela e as duas medidas coincidiam. Agora o pai começa abaixo do seletor (~117 pt no iPhone com Dynamic Island). O cálculo fica curto exatamente nessa medida, e o teclado cobre o fim da lista de ingredientes, o campo "adicionar" e o botão de gerar.

**Correção:** o navegador mede o seletor (`onLayout`) e passa a altura para as telas pelo contexto `PulseAITabsSceneTopContext` (`navigation/pulseAiTabsLayout.ts`). O Pantry usa `keyboardVerticalOffset={usePulseAITabsSceneTop()}`. Fora do navegador, o valor é 0 (como antes). No Android (janela que encolhe), a conta com o offset dá sobreposição ~0, o mesmo que o `ChatInput` já assume.
**Testes:** o navegador entrega a altura medida às telas (0 antes da medida); o Pantry usa o valor no KAV (117 dentro da aba, 0 fora).

O chat **não** tinha o problema: o `ChatInput` mede a tela na janela (`measureInWindow`). Os outros KAVs do app estão na raiz da tela ou dentro de `Modal` (o pai começa no topo da janela), então não têm o problema.

**Regra para o futuro:** qualquer `KeyboardAvoidingView` dentro de uma aba do Pulse AI usa `usePulseAITabsSceneTop()` como offset. Está documentado no topo de `pulseAiTabsLayout.ts`.

### 2. O mesmo padrão de `flex` em outras âncoras (verificado, sem bug)

O padrão "âncora do tutorial como slot com `flex: 1`" aparece também em `QuickActionTrigger` (`home.logWater`, `home.quickBlend`) e no `BlendScreen` (`blend.modeToggle`). Conferi: nesses casos o filho tem `height` fixa ou altura de conteúdo, sem `flex: 1` no eixo vertical. Não há o mesmo bug.

**Regra:** ao embrulhar um elemento numa `TutorialAnchor` com `style={{ flex: 1 }}`, o filho **não** pode ter `flex: 1` (use `flexGrow: 1`), a não ser que o pai da âncora tenha altura definida.

### 3. Riscos que ficaram registrados (não corrigidos, fora do escopo)

- **Selo de favoritos no cabeçalho do chat:** círculo de 16 pt com texto de 10 pt sem teto de escala. Com fonte muito grande, o número pode ser cortado. Antes de mexer: decidir se o número vai para o rótulo de acessibilidade do botão (hoje ele só diz "Favoritos").
- **Aurora com glows fixos:** as três luzes da Aurora usam cores estáticas do `@blendi/shared` (iguais no claro e no escuro). Só a base segue o tema. Já era assim e não muda aqui, mas vale olhar no aparelho, no claro, agora que a Aurora fica também atrás do seletor.
- **Nome da aba em 320 pt com selo:** "Pantry Scanner" (~88 pt a 13 pt) tem ~80 pt disponíveis no iPhone SE de 1ª geração ou num Android de 320 pt com o selo visível. Pode aparecer "Pantry Scann…". A 375 pt (SE 2/3) cabe inteiro.

## Tarefa 4 — Verificação

| Verificação | Resultado |
|---|---|
| Typecheck (shared, API, mobile) | limpo |
| Lint (3 workspaces, `--max-warnings 0` no mobile) | limpo |
| Shared | 33/33 |
| API | 1644/1644 |
| Mobile | 1327/1327 (92 suítes; eram 1317 + 10 novos) |

Testes novos: `PulseAITabBar.test.tsx` (6), `PulseAITabNavigator.test.tsx` (+2), `PantryScannerScreen.test.tsx` (+2).

### Checklist do aparelho

| Item | Expo Go? |
|---|---|
| Seletor com ícone, nome e selo; altura ~50 pt; destaque da aba selecionada inteiro, dentro da linha (claro e escuro) | Sim |
| Sem faixa/emenda de cor entre o seletor e o chat; nem entre o seletor e as telas do Pantry (permissão, ingredientes, receitas, "lendo") | Sim (a câmera mostra o aviso da galeria no lugar da prévia) |
| Trocar de aba várias vezes: o fundo não pisca | Sim |
| Cabeçalho do chat sem título; 4 ícones com 44 pt; VoiceOver/TalkBack lê os rótulos | Sim |
| iPhone com Dynamic Island: seletor abaixo da ilha, com respiro | Sim, num iPhone com DI |
| Tela pequena (iPhone SE / 320 pt): nome corta com "…", selo dentro da aba | Sim (Expo Go no aparelho pequeno, ou simulador) |
| Fonte grande (Ajustes › Acessibilidade › Tamanho do texto, máximo): a aba cresce, nada cortado na vertical | Sim |
| Selo de leituras (conta grátis com saldo conhecido) | Sim (precisa da API respondendo `pantryScans`) |
| Tutorial: etapa `pulseAi.pantryTab` destaca a aba inteira; `howToUse`, `history`, `favorites` apontam para os ícones | Sim (Me › rever tutorial) |
| **Pantry › ingredientes › tocar em "adicionar ingrediente":** o teclado não cobre o campo nem o botão de gerar (iOS e Android) | Sim, usando "Escolher da galeria" para chegar aos ingredientes |
| Câmera ligada só com a aba do Pantry visível | **Não** (só em build com câmera: dev client/EAS) |

## Arquivos

- `apps/mobile/src/components/pulseAi/PulseAITabBar.tsx`: layout, transparência, teto da fonte, testIDs
- `apps/mobile/src/components/pulseAi/PulseAITabBar.test.tsx` (novo)
- `apps/mobile/src/navigation/PulseAITabNavigator.tsx`: `renderBackground`, medida do seletor, contexto
- `apps/mobile/src/navigation/pulseAiTabsLayout.ts` (novo): `PulseAITabsSceneTopContext`, `usePulseAITabsSceneTop`
- `apps/mobile/src/navigation/PulseAINavigator.tsx`: Aurora atrás do navegador
- `apps/mobile/src/navigation/PulseAITabNavigator.test.tsx`: +2 testes
- `apps/mobile/src/screens/PulseAIScreen.tsx`: cabeçalho sem título, tela transparente
- `apps/mobile/src/screens/PantryScannerScreen.tsx`: tela transparente, sem Auroras por etapa, offset do teclado
- `apps/mobile/src/screens/PantryScannerScreen.test.tsx`: +2 testes
- `apps/mobile/src/features/tutorial/TutorialAnchor.tsx`: prop opcional `testID`

Sem biblioteca nova, sem mudança em `eas.json`, EAS, regras, textos de IA, limites ou pagamentos.
