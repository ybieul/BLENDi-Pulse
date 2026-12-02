# CP-D1 — Tema claro branco (sem bege) e tema "Automático"

Pedido do Jon (02/12): tirar o bege e poder alternar claro/escuro. Decisões do Gabriel (02/12): fundo branco puro, cards com o mesmo aspecto cinza de hoje e opção "Automático".

Não houve mudança de regra, IA, Pantry, pagamentos ou navegação. O único texto novo é a opção do tema. Não instalei nenhuma biblioteca. `eas.json` e as variáveis do EAS ficaram como estavam, e não houve commit.

## Resumo

| # | Item | Situação |
|---|---|---|
| 1 | Paleta clara branca, sem bege | Feito. `#ffffff` / `#f5f5f7` / `#ececef`, com os mesmos degraus de contraste do bege |
| 2 | Contraste AA | Todos os pares passam. Um par que **falhava** no bege (`text.tertiary` sobre `tertiary`, 4,14) passou a 4,79 |
| 3 | Revisão tela por tela | 2 ajustes de tema (degradês do chat e da lista de compras) e 1 bug antigo corrigido (paywall do Relatório Semanal ilegível nos dois temas) |
| 4 | Tema Automático | Feito. Padrão nas instalações novas; quem escolheu claro ou escuro continua com a escolha |
| 5 | Teclado e barra de status | Seguem o tema efetivo, inclusive o teclado, alertas e action sheets nativos |
| 6 | `expo-system-ui` | **Não instalei. Decisão sua, veja a seção "Parada"** |
| 7 | Prevenção | Teste que barra qualquer leitura crua de `mode` fora dos 3 pontos permitidos, e teste que barra a volta dos hex do bege em qualquer código-fonte do repo |

Verificação: typecheck nos 3 workspaces e lint limpos. Suítes: shared **33/33**, API **1639/1639**, mobile **1273/1273** (86 suítes).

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
| **Paywall do Relatório Semanal** (bug antigo, desde 08/10) | O cartão usava `overlay.plum[95]` com título e subtítulo em `text.primary`. A migração para o claro trocou `rgba(43,20,41,0.95)` por um token que **inverte por tema**. No claro: texto plum sobre cartão plum. No escuro: texto branco sobre cartão branco. **Ilegível nos dois** | Fundo `background.primary`, opaco no tema. No escuro dá o visual original (Deep Plum, praticamente o `rgba(43,20,41,0.95)` de antes); no claro, cartão branco. ⚠️ **É a única mudança visível no tema escuro.** Fiz porque o estado atual é um bug; se não quiser, é uma linha para voltar |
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
| Splash e ícone | Fundo Deep Plum fixo (`app.json`) | Mantive. É identidade da marca, e quem está no claro vê a splash plum antes do app branco. Se o Jon preferir splash branca, é outro ajuste |

Varreduras feitas:
- Nenhum `StyleSheet.create` ou constante de **módulo** usa token que depende do tema (`text`, `background`, `overlay.plum/white`), fora câmera, share cards, AuthButton e toast, que são fixos de propósito.
- Nenhum hex do bege fora do `tokens.ts`, nem antes nem agora. Um teste do shared garante isso no repo todo.

## Tarefa 3 — Tema Automático

### Como ficou

- [`theme/themeMode.ts`](../../apps/mobile/src/theme/themeMode.ts): regras puras. `ThemeMode = 'system' | 'light' | 'dark'`, `resolveTheme(mode, aparelho)` e `isThemeMode`. Um valor desconhecido vira `'system'`.
- [`theme.store.ts`](../../apps/mobile/src/store/theme.store.ts): `mode` (persistido, padrão `'system'`) e `systemScheme` (não persistido). Persist `version: 1` com `migrate` e `merge` que validam o valor salvo.
- [`useResolvedTheme()`](../../apps/mobile/src/hooks/useResolvedTheme.ts): **único** lugar que decide claro ou escuro. `useColors` usa esse hook.
- [`useThemeSync()`](../../apps/mobile/src/hooks/useThemeSync.ts), chamado uma vez em `AppShell`, faz três coisas:
  - Faz uma única assinatura do `Appearance`, em vez de uma por componente.
  - Chama `Appearance.setColorScheme(mode)` em Claro e Escuro, e `null` em Automático. É isso que faz **teclado, alertas, action sheets e pickers nativos** seguirem o tema do app. Nenhum `TextInput` define `keyboardAppearance`, e antes o teclado ficava sempre escuro por causa do `"dark"` no `app.json`.
  - Ignora mudanças com o app em **background**. Ao ir para o fundo, o iOS tira snapshots nos dois estilos e emite claro→escuro→claro, o que re-renderizaria o app inteiro e poderia deixar o app switcher com o tema errado. O valor é relido ao voltar para `active`. `inactive` (Central de Controle aberta) não é ignorado, então a troca aparece na hora.
- `app.json`: `userInterfaceStyle: "automatic"`.
- Me → Tema: Automático, Claro e Escuro, nessa ordem (en: Automatic/Light/Dark; pt-BR: Automático/Claro/Escuro). Chave nova `me.theme.system`, tipada pelo `t()`, sem cast. O `nextValue as ThemeMode` do Me virou a checagem `isThemeMode`.

### Migração

| Situação no aparelho | Resultado |
|---|---|
| Instalação nova (nada salvo) | Automático |
| Tinha escolhido Claro ou Escuro (formato v0) | Mantém a escolha e regrava no formato v1 |
| Valor salvo inválido | Automático |
| **Nunca abriu o seletor de tema** (nada salvo) | **Automático.** Para essas pessoas o app passa a seguir o aparelho, e quem usa o iPhone no escuro vai ver o app escuro. O prompt fala só de instalações novas e de quem escolheu; como nada fica salvo para quem nunca escolheu, não dá para separar esse grupo de uma instalação nova. Se você quiser que essas pessoas continuem no claro, me avise |

Sem a `migrate`, subir a versão do persist faria o Zustand **descartar** o valor salvo. Por isso ela existe, mesmo sendo simples.

### Parada: `expo-system-ui`

Conferi no `@expo/prebuild-config` 54 instalado:

- **iOS**: `userInterfaceStyle` vai para o Info.plist (`UIUserInterfaceStyle = Automatic`) **sem** o pacote. Funciona.
- **Android**, seguir o aparelho: sem o pacote, o prebuild só emite o aviso *"Install expo-system-ui in your project to enable this feature"* e ignora o `userInterfaceStyle`. O padrão do Android já é seguir o sistema (`MODE_NIGHT_FOLLOW_SYSTEM`), e o `Appearance.setColorScheme` do RN 0.81 chama `AppCompatDelegate` direto. Então o Automático, o Claro e o Escuro devem funcionar sem o pacote. **Precisa ser confirmado num build Android**, porque depende do tema da Activity ser DayNight.
- **Android, cor de fundo da janela**: o fallback do prebuild aplica o `backgroundColor` do `app.json` (`#2b1429`, plum) como `windowBackground` fixo. No tema claro, essa cor plum pode aparecer por um instante atrás do conteúdo ao abrir o teclado ou durante transições. O problema já existia com o bege. Para a janela acompanhar o tema seria preciso o `expo-system-ui` (`SystemUI.setBackgroundColorAsync` na troca de tema).
- **iOS, cor de fundo da raiz**: sem o pacote, o `backgroundColor` do `app.json` não é aplicado. Fica o fundo padrão do sistema (branco ou preto conforme o estilo), que agora acompanha o tema por causa do override.

**Não instalei.** Se o flash plum aparecer no Android, ou se você quiser a janela no tom exato do tema, a solução é instalar o `expo-system-ui` e chamar `setBackgroundColorAsync` no `useThemeSync`. Preciso do seu ok para isso.

## Tarefa 4 — Testes e verificação

### Testes novos

| Arquivo | O que cobre |
|---|---|
| `packages/shared/src/tokens.test.ts` | Valores novos; nenhum dos 3 hex do bege nos tokens **nem em nenhum código-fonte de `apps/` e `packages/`**; cinzas sem tom quente; degraus iguais aos do bege (±0,02); AA dos 9 pares texto/superfície; tema escuro congelado |
| `apps/mobile/src/theme/themeMode.test.ts` | Matriz de resolução (modo × aparelho, inclusive `null` e valor corrompido); ordem das opções; **guarda**: nenhum arquivo além de `useResolvedTheme`, `useThemeSync` e `MeScreen` lê `mode` cru do store |
| `apps/mobile/src/store/theme.store.test.ts` | Padrão `system`; migração v0 light/dark mantida e regravada em v1; v0 inválido e v1 corrompido viram Automático; só `mode` vai para o disco |
| `apps/mobile/src/hooks/useThemeSync.test.tsx` | Store real: aparelho troca e o app troca; background ignorado e relido ao voltar; Central de Controle (`inactive`) aplica na hora; Claro e Escuro ignoram o aparelho e chamam `setColorScheme`; voltar ao Automático libera o override |
| `MeScreen.test.tsx` e `EditSettingSheet.test.tsx` | Rótulo da linha para os 3 modos; sheet com as 3 opções na ordem e o modo salvo selecionado; confirmar cada uma; Automático grava `system` sem chamar a API; rótulos en e pt-BR |

### Comandos

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, api, mobile) | ✅ |
| `pnpm lint` | ✅ |
| shared | ✅ 33/33 |
| API | ✅ 1639/1639 |
| mobile | ✅ 1273/1273 (86 suítes) |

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
- [ ] Automático segue o sistema; Claro e Escuro forçam (confirma que funciona sem `expo-system-ui`).
- [ ] Tema claro: ao abrir o teclado e nas transições, aparece cor plum atrás do conteúdo? Se aparecer, é o caso do `expo-system-ui` (ver "Parada").
- [ ] Ícones da barra de navegação do sistema legíveis no claro e no escuro.

## Riscos que ficam (prevenção)

1. **Mais gente no tema escuro.** Com o Automático como padrão, todo iPhone no modo escuro abre o app escuro. Bugs do escuro que quase ninguém via passam a aparecer, como o do paywall do Relatório Semanal. Vale passar o checklist inteiro no escuro, não só no claro.
2. **`overlay.plum/white` invertem por tema.** Como **fundo**, só servem para véus translúcidos. Para um cartão opaco sobre o qual vai `text.primary`, use `background.*`. O bug do paywall veio exatamente disso, e outras migrações de cor solta para token podem repetir o erro.
3. **`text.tertiary` sobre cards com `overlay.plum ≥ 12%`** continua abaixo de AA (4,43 e 4,15). Se for usado em texto pequeno, trocar para `text.secondary` nesses cards.
4. **Comparar `mode === 'dark'` direto quebra o Automático.** O teste-guarda falha se alguém fizer isso. O caminho certo é `useResolvedTheme()` ou `useColors()`.
5. **Degradê para `'transparent'` sobre o fundo** deixa uma faixa cinza no iOS. Use `background.primaryTransparent`. As luzes da Aurora e do Upgrade ainda vão de overlay para `'transparent'`, mas como o overlay é de baixa opacidade o efeito é imperceptível. Fica como item do checklist.
6. **Nova janela nativa** (SDK com overlay próprio) criada depois do `setColorScheme` não herda o override. Hoje não existe nenhuma; vale lembrar se entrar uma.
7. **Android `windowBackground` plum fixo** (ver "Parada").
