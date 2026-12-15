# CP-N2.2a — Consertos da tela do Blend, BLENDi Burst e teste do relógio

Base: `3952748` (CP-N2.2). Nada commitado e nenhuma biblioteca nova. Na API, as mudanças são só aditivas: o enum de modelo ganhou `'Burst'`. O texto do aviso de capacidade no prompt mudou para todos os modelos (ver 2.3).

## 1. Os 4 problemas da tela do Blend

### 1.1 Blend duplicado
**Causa.** O id do envio vivia numa `ref` da tela, só na memória. Quando a gravação falhava com internet, o blend ia para a fila, mas o timer continuava marcado no store e a tela ficava sem botões. Ao reabrir o app, a recuperação gerava um id **novo** e pedia a avaliação de novo. Resultado: um segundo registro, além do que já estava na fila.

**Conserto.**
- O id (com dia, refeição e hora do fim) nasce **uma vez, quando o timer termina** (`handleComplete`), e fica no `blend.store` (`submission`, persistido junto com o timer). Se o app estava fechado quando o tempo acabou, o "ponto equivalente" é a recuperação ao abrir a tela. Nesse caso, a hora usada é a do fim real (início + duração), não a da reabertura.
- Envio, "Tentar de novo", fila e avaliação depois de reabrir o app usam o mesmo id. Só `startTimer` (timer novo) o apaga; parar ou descartar também o apaga, sem gravar nada.
- Com o blend ativo, o store também guarda a receita e o favorito. Antes, um blend recuperado depois de reabrir o app era gravado **sem receita** (macros 0). Sem blend ativo, nada disso fica gravado.
- Como a tela trata cada falha:

| Falha | Tela | Estado do blend |
|---|---|---|
| Com resposta do servidor (5xx, 429…) | mensagem + **"Tentar de novo"** (mesmo id e mesma nota) | continua ativo |
| Sem resposta (rede, timeout) | vai para a fila, aviso "salvo localmente" | encerrado |
| Recusa definitiva (validação, janela, teto de 100) | mensagem do erro | encerrado, fora da fila |

- Recuperação: se um build anterior já tinha posto o blend na fila com o timer ainda marcado (`wasBlendHandedOff`), a tela encerra o blend em vez de pedir a avaliação de novo.

**"+ Registrar".** A regra continua `hasUnfinishedBlend`, mas o caso que ela contornava ficou mais raro. Fila e recusa agora encerram o blend (`isTimerRunning` vira false). A falha com resposta deixa o blend ativo, e o "+" leva à tela onde está o "Tentar de novo". `wasBlendHandedOff` ficou só como rede de segurança para estado gravado por builds anteriores.

### 1.2 Favorito errado
**Causa.** `favoriteId` só era **definido**, nunca limpo.

**Conserto.** Receita e favorito chegam juntos:
- receita **com** `favoriteId` (Favoritos): o favorito é definido;
- receita **sem** `favoriteId` (Home, Pulse AI, Pantry, "repetir o último"): o favorito é limpo;
- **sem receita** (notificação, "+ Registrar", "repetir" sem último blend): nada muda. Caso típico: a pessoa escolhe um favorito, sai antes de iniciar e volta pelo "+". A tela está como ela deixou, e o blend conta para aquele favorito.

### 1.3 Receita trocada com o timer rodando
**Causa.** O efeito dos parâmetros trocava a receita a qualquer momento. O "x" do cabeçalho também tirava a receita durante o timer.

**Conserto.** Chama-se "blend ativo" o timer contando **ou** o blend terminado ainda sem registro. Com blend ativo:
- uma receita nova (parâmetros ou "x") abre a pergunta:
  - "Parar este blend e trocar de receita?", com o timer contando;
  - "Descartar este blend sem registrar?", com o blend terminado;
- **Trocar** zera o timer, descarta o blend (não grava, e o id some) e carrega a receita nova com o favorito dela;
- **Cancelar** mantém o blend e a receita e limpa os parâmetros recebidos (`setParams`), para a pergunta não voltar. No Android, tocar fora conta como Cancelar;
- enquanto a pergunta estiver aberta, a avaliação espera (o iOS não mostra as duas janelas ao mesmo tempo).

Sem blend ativo, a receita entra direto, como antes.

### 1.4 Tela sempre acesa
**Causa.** `useKeepAwake()` vale enquanto a tela está montada, e a tela do Blend nunca desmonta.

**Conserto.** `activateKeepAwakeAsync` e `deactivateKeepAwake` (do mesmo `expo-keep-awake`), com uma tag própria, ligados só com **timer contando e Blend em foco** (`useIsFocused`). A tela é liberada ao sair da aba, ao parar e ao terminar. Não existe "pausar": parar zera o timer.

## 2. BLENDi Burst

### 2.1 Lista única
- `packages/shared/src/blenderLimits.ts`: `BLENDI_MODELS = ['Burst', 'ProPlus', 'Steel', 'Lite']` (ordem de exibição), os tipos `BlenderModel`/`BlendiModel` derivados e `isBlendiModel`. `BLENDER_LIMITS.Burst` = 400 ml / 13,5 oz.
- Usam a constante:
  - shared: `schemas/blendLog.ts`, `userProfile.ts`, `user.ts`, `auth.ts` e `analytics/events.ts` (`blend_completed`);
  - API: Mongoose `User`, `BlendLog` e `Favorite`, e o tipo `BlendiModel` (models/User.ts);
  - app: `blenderOwnership.utils`, `badges.utils`, `MeScreen`, `OnboardingMacrosScreen`, `navigation/types`, `auth.service`, `purchase.service`.
- **Potência: assumi 120W** (o Pro+ sem a peça extra). O número aparece no selo do onboarding e no prompt ("BLENDi Burst (120W)"). **Confirmar com o Jon.**

### 2.2 Pontos com "Lite" ou "ProPlus" conferidos
Nenhuma condição do tipo "é Pro+?" libera algo. As regras perguntam "é Lite?" (proíbe) ou "é Steel?" (inverter o copo), então o Burst já cai no comportamento do Pro+.

| Onde | Condição | Burst |
|---|---|---|
| shared `homeRecipeCompatibility.ts` | `=== 'Lite'` proíbe gelo | gelo liberado |
| API `requestedFoods.utils.ts:543` | gelo cobrado se `!== 'Lite'` | igual ao Pro+ |
| API `recipeRestrictions.utils.ts:1485` | `=== 'Lite'` adiciona `lite_no_ice` | sem restrição |
| API `promptBuilder` `getHardwareGuidance` | `=== 'Lite'` / `=== 'Steel'` | cai no `MODEL_CONTEXT.Burst` (texto do Pro+) |
| API `promptBuilder` guardrails | regra do Lite só no Lite; inverter o copo só no Steel | igual ao Pro+ |
| API `recipeSteps.utils.ts:63`, `buildStepsSection` | `!== 'Steel'` | não inverte o copo |
| API `blenderGuardrail`, `recipeNotices`, `recipeText` | `BLENDER_LIMITS[modelo]` | 400 ml |
| API `apple/google.controller` | conta nova nasce `'Lite'` até o onboarding | inalterado |
| API `blenderOwnership.utils.ts:93` | other/none → `'Lite'` | inalterado (decisão 2) |
| app `RegisterScreen.tsx:445` | cadastro por e-mail manda `'Lite'` até o onboarding | inalterado |
| app `BlendScreen`, `HomeScreen`, `MeScreen` | `?? 'Lite'` quando o usuário não carregou | inalterado |
| app `tokens.ts:296` | cor do selo do Lite | Burst usa a do Pro+ (decisão 5) |
| app `dailyRecipes.data`, `dailyRecipeSelection`, `DailyRecipeCard` | filtro do shared | receitas do Pro+ (decisão 6). Hoje nenhuma receita da Home tem gelo |
| "flash-lite" | modelo do Gemini | sem relação |

### 2.3 API
- O cadastro por e-mail (`registerSchema`), o perfil (`updateUserSchema`, que também serve às contas Apple e Google no onboarding), o blend e os favoritos aceitam `'Burst'`.
- `MODEL_CONTEXT.Burst`: "BLENDi Burst", 120W e a orientação de hardware do Pro+. Um teste confirma que o prompt do Burst é **idêntico** ao do Pro+, trocando só o nome (Pulse AI e Pantry, en/pt-BR, métrico/imperial). A peça extra não é citada.
- **Mudou para todos os modelos:** o exemplo do aviso de capacidade dizia sempre "seu BLENDi Lite", e agora usa o aparelho da pessoa e o copo dele ("your BLENDi Steel cup holds up to 600 ml"). Sem a troca, um dono de Burst leria "BLENDi Lite" no prompt, e quem tem Pro+ ou Steel já lia. Contas sem BLENDi continuam com o texto genérico.

### 2.4 App
- Onboarding e Perfil (`EditSettingSheet`): Burst, Pro+, Steel, Lite, Outro modelo, Ainda não tenho. "Outro" e "Ainda não tenho" continuam gravando Lite.
- `getModelDisplay` → "BLENDi Burst". O Painel mostra "Fazer um shake no BLENDi Burst".
- Selo `blendi_model_burst`, com a cor do Pro+ (`colors.brand.pulse`).
- i18n en e pt-BR: nome, descrição ("120W — gelo e frutas congeladas sem esforço"), selo, os textos da troca de receita e "Tentar de novo".
- `CACHE_SCHEMA_VERSION` 3 → **4**.

### 2.5 App antigo recebendo 'Burst'
Conferido no código do build atual (`3952748`). Só acontece se a mesma conta usar o app novo em outro aparelho.

| Ponto | O que acontece |
|---|---|
| `GET /users/me` ao vivo | não é validado pelo schema: o perfil carrega normalmente |
| Perfil guardado no aparelho (cache) | o schema antigo recusa `'Burst'`: aquela query é descartada e relida do servidor, e o PostHog recebe `PersistedQueryShapeError` (`userProfile`) a cada abertura. Não quebra |
| "Meu BLENDi" no Perfil | mostra **"BLENDi Lite"** (fallback antigo). Não quebra |
| Painel do "+ Registrar" | "Fazer um shake no BLENDi Lite" (mesmo fallback) |
| Receitas da Home | só barram gelo para `'Lite'`: o Burst recebe as do Pro+ (certo) |
| Selos | nenhum selo de modelo |
| Troca de modelo no Perfil | nenhuma opção aparece marcada |
| Blend | envia `'Burst'` (o servidor aceita). O PostHog descarta só a propriedade `blendiModel` do `blend_completed` |

No app novo, um modelo **desconhecido** (um futuro) aparece como **Pro+** (`getModelDisplay`), como pedido, e não ganha selo.

## 3. Teste do relógio
- `hydration.nutrition.cpN13.test.ts`: o caso "dia passado" usa `addDays(today(), -2)`. Teste novo com relógio fixo: água de ontem às 11h locais **dá** XP de meta de água; às 13h, não dá.
- **Outros testes com hora do dia.** Para achá-los, rodei a suíte inteira da API com o relógio do processo deslocado (um pré-carregamento que troca o `Date`) para 00h30, 09h, 15h e 23h30 em São Paulo. O método foi conferido: a versão antiga do teste da água falha às 9h e passa às 15h. Com o conserto, as quatro rodadas passam. Os outros arquivos com "ontem" sem relógio fixo (`streakReminder.cpN14a`, `foodLog.nutrition.cpN11`, `pulseAi.cpB5`, `pulseAi.dailyReset.cpN03a`, `activityBackfill.cpN14a`, `dailyTarget.service`, `pulseAiPreview.controller`) não dependem da hora.
- App: rodei a suíte com o fuso do processo em manhã, tarde e logo depois da meia-noite. Nenhum teste depende da hora do dia, mas dois dependiam do fuso da máquina e foram corrigidos (seção 4).

## 4. Verificação
- `pnpm typecheck`: shared, api e mobile ok. `pnpm lint`: os três ok.
- shared **235/235**. API **2072/2072**. Mobile **116 suítes, 1607/1607**.
- **API sem depender da hora:** a suíte inteira passou com o relógio do processo deslocado para 09h, 15h, 00h30 e 23h30 em São Paulo, todas sem falha (as duas últimas rodaram antes dos testes novos do Burst; a rodada normal final já os inclui).
- **App sem depender da hora nem do fuso:** passou com o fuso do processo em manhã (Chicago, 09h), tarde (Berlim, 16h) e logo depois da meia-noite (Tóquio, 00h). A rodada de Tóquio revelou **dois testes que dependiam do fuso da máquina**, por usarem instantes UTC fixos lidos no fuso do aparelho. Falhavam a qualquer hora em fusos a leste. Eram: `pendingBlends.cpN12.test.ts` (dois casos de item antigo da fila) e `persistedQueryValidation.test.ts` ("só os dias recentes"). Agora usam meio-dia **local**. Conferi em São Paulo, Chicago, Pago Pago (−11), Tóquio, Auckland (+13) e Kiritimati (+14), e a suíte inteira passou em Tóquio.
- **Aviso do Jest ("A worker process has failed to exit gracefully"):** continua. Rodando em série com `--detectOpenHandles` (116/1606 na hora), o aviso não aparece e nenhum handle aberto é apontado: só acontece com vários workers. A origem não foi identificada. Nenhum teste falha por isso.
- Testes novos: `blenderModels.cpN22a.test.ts` (shared); `promptBuilder.burst.cpN22a.test.ts`, mais casos em `blendLog.diary.cpN12`, `auth.controller.weightLoss`, `user.controller.weightLoss`, `profileAndMissions.contract.cpN22`, `promptBuilder.cpB2` e `hydration.nutrition.cpN13` (API); `BlendScreen.cpN22a.test.tsx` (16 casos), mais casos em `register.cpN22`, `blenderOwnership.utils`, `badges.utils`, `OnboardingModelScreen` e `EditSettingSheet` (app).

**Não testado:** aparelho, simulador e API ao vivo.

## 5. Roteiro no aparelho
1. **Tela acesa:** iniciar um blend e não tocar: a tela não apaga. Voltar para a Home com o timer rodando: a tela apaga no tempo normal. Parar o blend ou deixar o timer acabar: o mesmo.
2. **Tentar de novo:** com a API local parada mas a rede ligada (ou devolvendo 500), terminar um blend e avaliar. Deve aparecer a mensagem e "Tentar de novo". Subir a API e tocar: um registro só no Diário.
3. **Reabrir:** repetir o passo 2, fechar o app pelo multitarefa e reabrir. Tocar "+": abre o Blend, a avaliação volta, e o blend é gravado com a receita certa, um só.
4. **Modo avião no meio do envio:** "salvo localmente" e a tela volta ao normal. Ao voltar a rede, um registro só.
5. **Favorito:** iniciar por Favoritos e voltar sem iniciar. Abrir uma receita da Home, fazer o blend e conferir que a missão "blend de favorito" **não** avança. Depois, pelo favorito, conferir que avança.
6. **Troca com o timer rodando:** iniciar, ir ao Pulse AI e tocar "Fazer este blend". Aparece a pergunta. Cancelar: o timer continua com a receita antiga. De novo, agora Trocar: o timer zera e a receita nova aparece. O "x" da receita com o timer rodando também pergunta.
7. **Avaliação pendente:** deixar o tempo acabar e, com a avaliação aberta, abrir uma notificação com receita (ou a Home). Aparece "Descartar este blend sem registrar?".
8. **Burst:** onboarding com Burst primeiro e Lite em quarto. Escolher Burst: o Perfil mostra "BLENDi Burst" e o selo na cor do Pro+. O Painel diz "Fazer um shake no BLENDi Burst". O Pulse AI aceita gelo.
9. **Outro modelo / Ainda não tenho:** o Perfil mostra o texto de sempre, e as receitas não trazem gelo.
10. **App antigo** (build anterior em outro aparelho, mesma conta com Burst): abre o Perfil sem erro (mostra "Lite").
