# CP-D1 — Tema claro branco (sem bege) e tema "Automático"

Pedido do Jon (02/12): tirar o bege e poder alternar claro/escuro. Decisões do Gabriel (02/12): fundo branco puro, cards com o mesmo aspecto cinza de hoje e opção "Automático".

Não houve mudança de regra, IA, Pantry, pagamentos ou navegação. O único texto novo é a opção do tema. A única biblioteca nova é o `expo-system-ui` (~6.0.9, SDK 54), aprovada pelo Gabriel em 02/12. `eas.json` e as variáveis do EAS ficaram como estavam, não rodei `eas build` e não houve commit.

**Decisões do Gabriel (02/12, depois da 1ª entrega):** (1) manter a correção do paywall do Relatório Semanal, inclusive no escuro; (2) quem nunca abriu o seletor de tema vai para Automático (ainda não há usuários reais); (3) instalar o `expo-system-ui` para o fundo da janela seguir o tema.

## Resumo

| # | Item | Situação |
|---|---|---|
| 1 | Paleta clara branca, sem bege | Feito. `#ffffff` / `#f5f5f7` / `#ececef`, com os mesmos degraus de contraste do bege |
| 2 | Contraste AA | Todos os pares passam. Um par que **falhava** no bege (`text.tertiary` sobre `tertiary`, 4,14) passou a 4,79 |
| 3 | Revisão tela por tela | 2 ajustes de tema (degradês do chat e da lista de compras) e 1 bug antigo corrigido (paywall do Relatório Semanal ilegível nos dois temas; correção aprovada) |
| 4 | Tema Automático | Feito. Padrão nas instalações novas; quem escolheu claro ou escuro continua com a escolha |
| 5 | Teclado e barra de status | Seguem o tema efetivo, inclusive o teclado, alertas e action sheets nativos |
| 6 | `expo-system-ui` | Instalado (aprovado). O fundo da janela nativa segue o tema efetivo no iOS e no Android, sem flash plum no claro |
| 8 | Plum fixo no app | Analisado ponto a ponto (seção "Plum fixo no app"). Corrigido só o fundo da janela/transições; o resto vai como recomendação para o Jon |
| 7 | Prevenção | Teste que barra qualquer leitura crua de `mode` fora dos 3 pontos permitidos, e teste que barra a volta dos hex do bege em qualquer código-fonte do repo |

Verificação: typecheck nos 3 workspaces e lint limpos. Suítes: shared **33/33**, API **1639/1639**, mobile **1279/1279** (86 suítes).

---

## Tarefa 1 — Paleta

### Antes e depois

| Token (claro) | Antes | Depois |
|---|---|---|
| `background.primary` (fundo) | `#f5ede4` Manila | `#ffffff` branco |
| `background.secondary` (cards, listas) | `#efe4d8` Manila Mid | `#f5f5f7` cinza claro |
| `background.tertiary` (inputs, sheets) | `#e8dbc9` Manila Deep | `#ececef` cinza médio claro |
| `background.primaryTransparent` (novo) | — | `rgba(255,255,255,0)`. No escuro continua `'transparent'` (ver Tarefa 2) |
| `text.*`, `overlay.*`, tema escuro | — | sem mudança |

Os cinzas são neutros, levemente frios (o azul fica 2 pontos acima de R e G), sem tom bege ou amarelado. Os valores sugeridos no prompt já reproduziam os degraus do bege, então mantive os dois.

### Degraus entre superfícies (razão de contraste)

| Par | Bege | Branco |
|---|---|---|
| fundo → secondary | 1,081 | 1,089 |
| fundo → tertiary | 1,176 | 1,179 |
| secondary → tertiary | 1,088 | 1,083 |
| fundo → card `overlay.plum[8]` | 1,167 | 1,175 |

Os cards translúcidos (`overlay.plum[N]`) mantêm sobre o branco o mesmo destaque que tinham no bege. Por isso continuam com o aspecto cinza.

### Texto (WCAG AA ≥ 4,5 para texto normal)

| Texto | Sobre fundo (bege → branco) | Sobre secondary | Sobre tertiary |
|---|---|---|---|
| `primary` `#2b1429` | 14,67 → **17,01** | 13,57 → **15,62** | 12,48 → **14,42** |
| `secondary` `#6b4a67` | 6,47 → **7,50** | 5,98 → **6,89** | 5,50 → **6,36** |
| `tertiary` `#9a4893` | 4,87 → **5,64** | 4,50 → **5,18** | ❌ 4,14 → ✅ **4,79** |

Não precisei ajustar nenhuma cor de texto. Todas melhoraram, e o único par abaixo de AA (que já existia no bege) passou a atender.

Ficou abaixo de AA, como já era antes: `text.tertiary` sobre cards com `overlay.plum` a partir de 12% (12%: 3,84 → 4,43; 15%: 3,59 → 4,15). O branco melhorou, mas não chegou a 4,5. Só é problema se esse par aparecer em texto pequeno. Veja "Riscos que ficam".

`tokens.ts`: comentários sem "manila", com os números acima e o link para este relatório.

## Tarefa 2 — Revisão tela por tela

| Área | O que achei | O que fiz |
|---|---|---|
| **Fade acima do campo do chat** (ChatInput) e **rodapé da lista de compras** (ShoppingListDetail) | `['transparent', background.primary]`. No iOS, `'transparent'` é preto com alpha 0 e o degradê passa por cinza no meio. No bege quase não aparecia; no branco vira uma faixa suja acima do campo | Novo token `background.primaryTransparent` (branco com alpha 0 no claro). No escuro o token vale `'transparent'`, igual a antes, então o escuro não muda |
| **Paywall do Relatório Semanal** (bug antigo, desde 08/10) | O cartão usava `overlay.plum[95]` com título e subtítulo em `text.primary`. A migração para o claro trocou `rgba(43,20,41,0.95)` por um token que **inverte por tema**. No claro: texto plum sobre cartão plum. No escuro: texto branco sobre cartão branco. **Ilegível nos dois** | Fundo `background.primary`, opaco no tema. No escuro dá o visual original (Deep Plum, praticamente o `rgba(43,20,41,0.95)` de antes); no claro, cartão branco. ⚠️ **É a única mudança visível no tema escuro.** Aprovada pelo Gabriel (02/12) |
| Blur do paywall do Relatório Semanal | `tint="dark"` fixo: borrão escuro sobre a tela branca | `tint` segue o tema efetivo. No escuro continua `dark` |
| BlurView do RecipeCard bloqueado, escurecimento do tutorial, barra de status | Comparavam `mode === 'dark'`, o que **erra no Automático** (com aparelho escuro, ficaria tudo no visual claro) | Passaram a usar `useResolvedTheme()`. O escurecimento continua `overlay.black[55]` no claro e `[82]` no escuro. Sobre o branco o contraste com o recorte fica até mais claro, então não mexi |
| `navigationTheme` (App.tsx) | `dark` vinha sempre `false` do `DefaultTheme` | `dark` segue o tema efetivo. Nada no app lê esse valor; ele é usado internamente pelo React Navigation |
| Aurora (Home, auth, onboarding, abas) | Base `primary → secondary → primary` e luzes roxas translúcidas | Sem mudança de código. A base vira branco → cinza claro → branco e as luzes viram um lilás suave. Conferir no aparelho (checklist) |
| Barra de abas | Borda `background.secondary` sobre `primary` | Mesmo degrau de antes (1,09). Sem mudança |
| Sheets e inputs | Todos em `background.secondary` ou overlays | Seguem a paleta nova. Sem mudança de código |
| Sombras (`shadows.*`) | Preto com opacidade | Aparecem um pouco mais no branco, como esperado. Sem mudança |
| Toasts | `decorative.toastBackground` escuro fixo com texto `inverse` | Iguais nos dois temas. Sem mudança |
| Telas de auth e onboarding | Aurora e componentes com `useColors` | Seguem o tema. `AuthButton` (roxo fixo) não muda |
| Upgrade (paywall Pro) | Paleta `premium` fixa sobre Aurora do tema | Sem mudança |
| **Share cards** (Receita, Conquista, Semanal) e `ShareFormatSheet` | Usam `colors` estático, mas só tokens fixos (`overlay.white`, `text.inverse`, `brand`) e base escura própria (`DARK_AURORA_BASE_COLORS`). **O bege nunca apareceu neles** | Nada a fazer. Continuam sempre escuros, como antes |
| Câmera do Pantry | Constantes fixas sobre a câmera | Sem mudança |
| Splash e ícone | Fundo Deep Plum fixo (`app.json`) | Sem mudança. Análise e recomendação em "Plum fixo no app" |

Varreduras feitas:
- Nenhum `StyleSheet.create` ou constante de **módulo** usa token que depende do tema (`text`, `background`, `overlay.plum/white`), fora câmera, share cards, AuthButton e toast, que são fixos de propósito.
- Nenhum hex do bege fora do `tokens.ts`, nem antes nem agora. Um teste do shared garante isso no repo todo.

## Tarefa 3 — Tema Automático

### Como ficou

- [`theme/themeMode.ts`](../../apps/mobile/src/theme/themeMode.ts): regras puras. `ThemeMode = 'system' | 'light' | 'dark'`, `resolveTheme(mode, aparelho)` e `isThemeMode`. Um valor desconhecido vira `'system'`.
- [`theme.store.ts`](../../apps/mobile/src/store/theme.store.ts): `mode` (persistido, padrão `'system'`) e `systemScheme` (não persistido). Persist `version: 1` com `migrate` e `merge` que validam o valor salvo.
- [`useResolvedTheme()`](../../apps/mobile/src/hooks/useResolvedTheme.ts): **único** lugar que decide claro ou escuro. `useColors` usa esse hook.
- [`useThemeSync()`](../../apps/mobile/src/hooks/useThemeSync.ts), chamado uma vez em `AppShell`, faz cinco coisas:
  - Faz uma única assinatura do `Appearance`, em vez de uma por componente.
  - Chama `Appearance.setColorScheme(mode)` em Claro e Escuro, e `null` em Automático. É isso que faz **teclado, alertas, action sheets e pickers nativos** seguirem o tema do app. Nenhum `TextInput` define `keyboardAppearance`, e antes o teclado ficava sempre escuro por causa do `"dark"` no `app.json`.
  - Ignora mudanças com o app em **background**. Ao ir para o fundo, o iOS tira snapshots nos dois estilos e emite claro→escuro→claro, o que re-renderizaria o app inteiro e poderia deixar o app switcher com o tema errado. O valor é relido ao voltar para `active`. `inactive` (Central de Controle aberta) não é ignorado, então a troca aparece na hora.
  - Pinta o fundo da janela nativa com o `background.primary` do tema efetivo, via `SystemUI.setBackgroundColorAsync` (ver "expo-system-ui" abaixo).
  - Ao voltar para `active`, reaplica o override e o fundo da janela. No Android, o `expo-system-ui` reaplica `userInterfaceStyle: automatic` em todo `onCreate` da Activity, e uma Activity recriada perde o fundo. Sem a reaplicação, uma escolha de Claro ou Escuro voltaria a seguir o aparelho nos componentes nativos.
- `app.json`: `userInterfaceStyle: "automatic"`.
- Me → Tema: Automático, Claro e Escuro, nessa ordem (en: Automatic/Light/Dark; pt-BR: Automático/Claro/Escuro). Chave nova `me.theme.system`, tipada pelo `t()`, sem cast. O `nextValue as ThemeMode` do Me virou a checagem `isThemeMode`.

### Migração

| Situação no aparelho | Resultado |
|---|---|
| Instalação nova (nada salvo) | Automático |
| Tinha escolhido Claro ou Escuro (formato v0) | Mantém a escolha e regrava no formato v1 |
| Valor salvo inválido | Automático |
| **Nunca abriu o seletor de tema** (nada salvo) | **Automático.** Aprovado pelo Gabriel (02/12): ainda não há usuários reais |

Sem a `migrate`, subir a versão do persist faria o Zustand **descartar** o valor salvo. Por isso ela existe, mesmo sendo simples.

### `expo-system-ui` (aprovado e instalado)

Instalei com `npx expo install expo-system-ui`. Entrou a versão `~6.0.9`, a do SDK 54, e só esse pacote mudou no `package.json` e no lockfile. Os avisos de peer do `expo-router` que aparecem na instalação já existiam; ele é dependência transitiva e não está no app.

Comportamento conferido no código nativo do pacote instalado:

| | Antes (sem o pacote) | Agora |
|---|---|---|
| **iOS**, `userInterfaceStyle` | Ia para o Info.plist pelo fallback do prebuild | Igual, agora pelo plugin do pacote (`UIUserInterfaceStyle = Automatic`) |
| **iOS**, fundo da janela | O `backgroundColor` do `app.json` não era aplicado; ficava o padrão do sistema | O plugin grava o plum no Info.plist (`RCTRootViewBackgroundColor`), que vale só no **primeiro** arranque e fica coberto pela splash. Em runtime, `setBackgroundColorAsync` pinta window e root view no tema efetivo, e o pacote guarda a cor no `UserDefaults` e a reaplica no próximo arranque, antes do JS. Com isso, a janela já abre na cor do último tema |
| **Android**, `userInterfaceStyle` | Ignorado, com aviso no prebuild | O pacote aplica `automatic` (`MODE_NIGHT_FOLLOW_SYSTEM`) em todo `onCreate` da Activity. O `useThemeSync` reaplica o override de Claro ou Escuro ao voltar para `active` |
| **Android**, fundo da janela | `windowBackground` plum fixo (atrás do teclado e das transições) | O `windowBackground` estático continua plum (ver "Plum fixo no app"), mas em runtime o `decorView` é pintado no tema efetivo, antes de a splash sumir |

Ordem no arranque: o `useThemeSync` roda na montagem do `AppShell`, que acontece antes de a splash ser escondida (`hideAsync` espera as fontes). Quando a splash sai, a janela já está na cor do tema.

## Tarefa 4 — Testes e verificação

### Testes novos

| Arquivo | O que cobre |
|---|---|
| `packages/shared/src/tokens.test.ts` | Valores novos; nenhum dos 3 hex do bege nos tokens **nem em nenhum código-fonte de `apps/` e `packages/`**; cinzas sem tom quente; degraus iguais aos do bege (±0,02); AA dos 9 pares texto/superfície; tema escuro congelado |
| `apps/mobile/src/theme/themeMode.test.ts` | Matriz de resolução (modo × aparelho, inclusive `null` e valor corrompido); ordem das opções; **guarda**: nenhum arquivo além de `useResolvedTheme`, `useThemeSync` e `MeScreen` lê `mode` cru do store |
| `apps/mobile/src/store/theme.store.test.ts` | Padrão `system`; migração v0 light/dark mantida e regravada em v1; v0 inválido e v1 corrompido viram Automático; só `mode` vai para o disco |
| `apps/mobile/src/hooks/useThemeSync.test.tsx` | Store real: aparelho troca e o app troca; background ignorado e relido ao voltar; Central de Controle (`inactive`) aplica na hora; Claro e Escuro ignoram o aparelho e chamam `setColorScheme`; voltar ao Automático libera o override. **Fundo da janela:** em Automático segue o aparelho (branco ↔ plum); Claro e Escuro pintam o tema escolhido mesmo com o aparelho no oposto; não repete a chamada se o tema efetivo não muda; ao voltar para `active` reaplica override e fundo; falha do módulo nativo não derruba o app |
| `MeScreen.test.tsx` e `EditSettingSheet.test.tsx` | Rótulo da linha para os 3 modos; sheet com as 3 opções na ordem e o modo salvo selecionado; confirmar cada uma; Automático grava `system` sem chamar a API; rótulos en e pt-BR |

### Comandos

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, api, mobile) | ✅ |
| `pnpm lint` | ✅ |
| shared | ✅ 33/33 |
| API | ✅ 1639/1639 |
| mobile | ✅ 1279/1279 (86 suítes) |

### Checklist no aparelho

**iPhone**
- [ ] Me → Tema: as 3 opções aparecem, e "Automático" vem selecionado numa instalação nova.
- [ ] Automático + Central de Controle: trocar claro/escuro com o app aberto. O app troca junto, incluindo a barra de status.
- [ ] Automático: ir para a tela inicial e voltar. O app switcher mostra o tema certo, sem piscar.
- [ ] Claro com o iPhone no escuro: o teclado fica **claro** (chat, lista de compras, login, metas) e alertas e action sheets (foto do perfil) também.
- [ ] Escuro com o iPhone no claro: teclado, alertas e action sheets escuros.
- [ ] Cada aba (Home, Track, Blend, Pulse AI, Me) no claro e no escuro.
- [ ] Claro: fundo branco sem nenhum bege; cards cinza como antes; Aurora com lilás suave, sem manchas.
- [ ] Campo do Pulse AI e rodapé da lista de compras: o fade some no branco, **sem faixa cinza**.
- [ ] Sheets (editar configuração, avaliação, badge, nível, excluir conta, horário do Daily Pulse, adicionar à lista) e inputs no branco.
- [ ] Tutorial: escurecimento e recorte legíveis no branco.
- [ ] Relatório Semanal (conta free): cartão do paywall legível no claro (branco) e no escuro (plum), com o blur no tom do tema.
- [ ] Upgrade, onboarding completo e login/cadastro no branco.
- [ ] Share cards continuam escuros nos dois temas.
- [ ] Barra de status legível em todas as telas e na câmera do Pantry.

**Android**
- [ ] Automático segue o sistema; Claro e Escuro forçam, inclusive depois de sair e voltar ao app.
- [ ] Ícones da barra de navegação do sistema legíveis no claro e no escuro.

**Sem flash plum no tema claro (iOS e Android)** — requer build novo, porque o `expo-system-ui` é módulo nativo:
- [ ] Teclado: abrir e fechar o teclado no chat do Pulse AI, na lista de compras, no login e em Minhas metas. Atrás do teclado, durante a animação, aparece branco, nunca plum.
- [ ] Transições: navegar entre telas empilhadas (Me → Minhas metas, Home → receita, Histórico) e voltar com o gesto de arrastar da borda. A tela de baixo e as bordas ficam brancas.
- [ ] Modais e sheets: abrir e fechar o Upgrade, a câmera do Pantry e um bottom sheet. Sem faixa plum nas bordas nem no fechamento.
- [ ] Trocar o tema em Me → Tema (Claro ↔ Escuro ↔ Automático) e repetir o teste do teclado. O fundo acompanha na hora.
- [ ] Automático + trocar o tema do aparelho com o app aberto e repetir o teste do teclado.
- [ ] Fechar o app (matar o processo) no claro e abrir de novo. A splash continua plum (esperado, ver "Plum fixo no app"); depois dela, nada de plum.
- [ ] Tema escuro: os mesmos testes, com o fundo plum (comportamento de antes).

## Riscos que ficam (prevenção)

1. **Mais gente no tema escuro.** Com o Automático como padrão, todo iPhone no modo escuro abre o app escuro. Bugs do escuro que quase ninguém via passam a aparecer, como o do paywall do Relatório Semanal. Vale passar o checklist inteiro no escuro, não só no claro.
2. **`overlay.plum/white` invertem por tema.** Como **fundo**, só servem para véus translúcidos. Para um cartão opaco sobre o qual vai `text.primary`, use `background.*`. O bug do paywall veio exatamente disso, e outras migrações de cor solta para token podem repetir o erro.
3. **`text.tertiary` sobre cards com `overlay.plum ≥ 12%`** continua abaixo de AA (4,43 e 4,15). Se for usado em texto pequeno, trocar para `text.secondary` nesses cards.
4. **Comparar `mode === 'dark'` direto quebra o Automático.** O teste-guarda falha se alguém fizer isso. O caminho certo é `useResolvedTheme()` ou `useColors()`.
5. **Degradê para `'transparent'` sobre o fundo** deixa uma faixa cinza no iOS. Use `background.primaryTransparent`. As luzes da Aurora e do Upgrade ainda vão de overlay para `'transparent'`, mas como o overlay é de baixa opacidade o efeito é imperceptível. Fica como item do checklist.
6. **Nova janela nativa** (SDK com overlay próprio) criada depois do `setColorScheme` não herda o override. Hoje não existe nenhuma; vale lembrar se entrar uma.
7. **Cor estática da janela** (`backgroundColor` do `app.json`, plum) ainda vale antes do JS: no primeiro arranque no iOS e no `windowBackground` estático do Android. Fica coberta pela splash, que também é plum. Se a splash mudar para clara ou escura (recomendação na seção "Plum fixo no app"), essa cor tem que mudar junto, senão aparece um flash plum entre a splash e o app.
8. **Código novo que precise da cor da janela** deve passar pelo `useThemeSync`. Chamar `SystemUI.setBackgroundColorAsync` em outro lugar cria duas fontes de verdade, e a última chamada vence.

## Plum fixo no app

Levantamento de todo lugar onde o Deep Plum (`#2b1429`) ou um tom fixo de plum aparece independente do tema. Fontes: `app.json`, os plugins, os assets em `assets/images` (cores e canal alfa conferidos pixel a pixel) e uma varredura de `brand.plum`, `auroraDeep`, `shareSheetBackground`, `toastBackground` e `DARK_AURORA_BASE_COLORS` no código.

**Corrigido agora:** só o fundo da janela e as transições (linha 1). **O resto é recomendação, sem mudança**, para levar ao Jon.

| # | Onde está | Quando o usuário vê | Seguir o tema ou manter plum? | O que muda se seguir o tema |
|---|---|---|---|---|
| 1 | **Fundo da janela nativa**. `app.json` → `backgroundColor: #2b1429` (iOS `RCTRootViewBackgroundColor`; Android `windowBackground`/`activityBackground`) | Atrás do conteúdo ao abrir o teclado, nas transições de tela, no gesto de voltar e atrás de modais nativos | ✅ **Seguir o tema. Feito.** Não é identidade de marca: é um flash que parece defeito no claro | Feito via `SystemUI.setBackgroundColorAsync` no `useThemeSync`: branco no claro, plum no escuro, acompanhando o Automático. O valor estático do `app.json` ficou plum porque só vale antes do JS, coberto pela splash plum (ver linha 2) |
| 2 | **Splash**. `app.json` → `splash.backgroundColor` e plugin `expo-splash-screen` → `backgroundColor: #2b1429`, com o `splash-icon.png` (wordmark "BLENDi" em degradê roxo → coral, fundo transparente) | Ao abrir o app, até as fontes carregarem | 🔶 **Recomendo seguir o tema, com splash clara e escura.** O plugin do SDK 54 aceita `dark: { backgroundColor, image }`, e o sistema escolhe pela aparência do aparelho. Motivos: (a) no claro, plum → branco é um salto brusco; (b) o wordmark tem **pouco contraste sobre o plum**: o "B" roxo dá **3,01**, o meio 3,81 e o "i" coral 4,97. Sobre branco o "B" dá 5,64 e o meio 4,46 (o "i" coral cai para 3,42, ainda legível para logo grande) | Splash branca com o mesmo wordmark no aparelho claro e plum no escuro. Precisa mudar junto o `backgroundColor` estático (linha 1) para o valor da splash clara, senão aparece um flash plum entre a splash e o app. A splash segue o **aparelho**, não a escolha em Me → Tema: quem escolheu Escuro com o iPhone no claro vê a splash branca e depois o app escuro, uma limitação do sistema. Requer build novo |
| 3 | **Ícone Android (adaptativo)**. `android.adaptiveIcon.backgroundColor: #2b1429` + `adaptive-icon.png` (swirl em degradê, transparente) | Tela inicial e gaveta de apps do Android | 🔶 **Decisão de marca. Recomendo alinhar com o iOS.** O ícone iOS (`icon.png`) é o swirl sobre **branco opaco**, enquanto o Android fica sobre plum: o mesmo app com dois ícones diferentes. Se a marca for plum, o ícone iOS é que precisa mudar | Fundo branco no Android, igual ao iOS. O ícone do app não segue o tema do app (é do launcher). Opcional: `monochromeImage` (aceito pelo SDK 54) para o ícone temático do Android 13+. Requer build novo |
| 4 | **Ícone iOS**. `icon.png` (swirl sobre branco opaco, sem alfa) | Tela inicial do iPhone | Não é plum; fica como referência para a linha 3. Opcional: variante escura (`ios.icon.dark`, aceita pelo SDK 54) com o swirl sobre plum para o modo escuro do iOS 18 | Com a variante escura, o ícone fica plum quando o iPhone está no escuro, o que seria o uso "certo" do plum para a marca |
| 5 | **Ícone de notificação (Android)**. Plugin `expo-notifications` → `icon: notification-icon.png`, `color: #9a4893` | Barra de status e gaveta de notificações do Android | Não é plum (a cor é o Pulse Purple, que pode ficar). ⚠️ **Achado à parte:** o `notification-icon.png` é o swirl **colorido e sem canal alfa**. O Android usa só o alfa do ícone pequeno, então ele deve aparecer como um **quadrado sólido**. Recomendo trocar por um swirl branco sobre fundo transparente | Nada a ver com tema: a barra de status pinta o ícone. Precisa de um asset novo e de build novo. Confirmar no aparelho |
| 6 | **`primaryColor: #9a4893`** (`app.json`) | Android antigo (cabeçalho no app switcher) | Manter. É o roxo da marca, não plum, e quase não aparece | — |
| 7 | **Share cards** (Receita, Conquista, Semanal). `brand.plum` + `DARK_AURORA_BASE_COLORS` (plum → `auroraDeep #1a0d1a` → plum) | Imagem gerada para compartilhar (Instagram, WhatsApp) e a prévia antes de compartilhar | ✅ **Manter plum de propósito.** A imagem sai do app e é vista fora dele; precisa de uma identidade única, independente do tema de quem gerou. O plum escuro também funciona bem em stories | Se seguisse o tema, o mesmo card sairia claro ou escuro conforme o aparelho de quem compartilhou, e os textos brancos fixos dos cards ficariam ilegíveis no claro. Não recomendo |
| 8 | **Sheet de formato do compartilhamento** (`ShareFormatSheet`). `decorative.shareSheetBackground` (`rgba(21,10,20,0.98)`, plum quase preto) | Ao tocar em compartilhar, antes de escolher o formato | 🔶 **Manter por enquanto.** Mostra as prévias dos cards escuros, e o fundo escuro deixa a prévia fiel ao resultado. No claro vira um sheet escuro sobre a tela branca, um contraste forte mas coerente com "modo de compartilhamento" | Se seguisse o tema, seria um sheet branco com as prévias escuras dentro: funciona, mas a prévia perde a moldura. Os textos usam `text.inverse` e `overlay.white` fixos e teriam que passar para tokens do tema |
| 9 | **Toast (iOS)**. `decorative.toastBackground` (`rgba(60,24,24,0.94)`, marrom-avermelhado escuro) e borda `toastBorder` | Avisos curtos (erro, sucesso, offline) | Manter escuro. Não é plum, mas é fixo. Toast escuro sobre qualquer fundo é um padrão comum e tem bom contraste nos dois temas | Se seguisse o tema, seria um toast claro sobre a tela branca, com menos destaque. Não recomendo |
| 10 | **Câmera do Pantry**. Overlays pretos e brancos fixos | Durante o scan | Manter. Não é plum; sobre a imagem da câmera precisa ser fixo | — |
| 11 | **Telas de auth e onboarding** | Login, cadastro, onboarding | Já seguem o tema (Aurora e `useColors`). Nenhum plum fixo | — |
| 12 | **Teclado** | Qualquer campo de texto | Não é plum. No iOS já segue o tema efetivo (override do CP-D1). No Android segue o sistema (o app não controla o teclado do Android) | — |
| 13 | **Barra de navegação do Android** | Rodapé do sistema | Não é plum. Com edge-to-edge, o app desenha por baixo, e os ícones seguem o night mode (override do CP-D1) | Conferir no checklist |

**Para levar ao Jon (resumo):**
1. **Splash**: clara no aparelho claro e plum no escuro? Recomendo sim. O wordmark tem pouco contraste sobre o plum (3,0 no "B").
2. **Ícone Android**: branco como o do iOS, ou plum nos dois? Hoje estão diferentes.
3. **Ícone iOS escuro** (iOS 18): usar a versão plum? Opcional.
4. **Notificação Android**: o ícone precisa de uma versão branca com fundo transparente. Isso não depende de gosto: sem ela, o ícone deve aparecer como um quadrado.
5. **Share cards e sheet de compartilhamento**: recomendo manter o plum.
