# CP-R3 — Redesign, rodada 3: entrada, onboarding, paywall, conta e consentimento

A rodada é só visual. Ficaram iguais:

- dados, navegação, API, banco, contrato e eventos;
- `paywall_viewed {trigger}`, preço, equivalente mensal, economia, compra, restaurar, links legais e fechar;
- validação dos formulários, PATCH do perfil, consentimento.

Nenhuma biblioteca nova entrou. Os textos legais do consentimento não mudaram em nenhuma palavra.

Base: commit `4986a03` (CP-R2). Referência visual: `docs/design/redesign/*.dc.html` (Onboarding, Paywall e vizinhos). Textos e números dos mockups são exemplo, menos os do paywall (decisão 5).

Telas da rodada:

- **Entrada:** Login, Cadastro, Código (VerifyOtp), Esqueci a senha, Nova senha.
- **Onboarding:** os 8 passos — Modelo, Objetivo, Plano, Dieta, Consentimento, Corpo, Macros e Montando o plano.
- **Paywall:** UpgradeScreen.
- **Conta e consentimento:** Completar perfil, portão do consentimento, Privacidade dos dados de saúde, conteúdo do consentimento e Tutoriais.

## Portões

Ao fim de cada fase rodaram `pnpm typecheck`, `pnpm lint` e as três suítes. Nenhuma fase terminou com falha.

| Momento | typecheck | lint | shared | API | mobile |
|---|---|---|---|---|---|
| Base (4986a03) | 0 | 0 | 671 | 2425 | 2538 (203 suítes) |
| Fase 0 — kit | 0 | 0 | 681 | 2425 | 2562 (204) |
| Fase 1 — entrada | 0 | 0 | 681 | 2425 | 2562 (204) |
| Fase 2 — onboarding | 0 | 0 | 681 | 2425 | 2583 (205) |
| Fase 3 — paywall | 0 | 0 | 681 | 2425 | 2599 (206) |
| Fase 4 — conta, consentimento e remoções | 0 | 0 | 681 | 2425 | 2594 (206) |
| Fase 5 — fechamento | 0 | 0 | **684** | 2425 | **2635 (209)** |

A API não mudou: 2425 testes em todas as linhas.

Na Fase 4 o mobile caiu 5 testes, e a conta bate:

- `OnboardingLayout.test.tsx` foi apagado junto com o componente: −8 testes (1 do total + 7 do `it.each` dos passos). O `OnboardingStepLayout.test.tsx` da Fase 2 cobre o mesmo.
- `healthDataConsentText.cpR3.test.tsx` entrou: +3.

Na Fase 5 a primeira rodada do portão pegou erro de tipo em dois testes novos: o jest passava, porque não confere tipos. Os tipos das props de mentira foram corrigidos e o portão inteiro passou.

Na Fase 1 o shared passou só depois de um ajuste: a guarda da dieta acusava o `14.78` das coordenadas do "G" do Google. Ver "Testes alterados".

## Fase 0: peças e tokens

### Peças novas do kit (`apps/mobile/src/components/surface/`)

| Peça | O que faz |
|---|---|
| `TextField` | Campo do redesign; substitui o AuthInput. Rótulo acima e nome falado. Borda normal, foco e erro com a mesma espessura. Erro anunciado (alerta e região viva) e lido na dica. Mostrar/ocultar senha (44 pt). `suffix` (unidade dentro do campo e no nome falado). `validMark` (✓ verde com texto e sem erro, como no AuthInput). Teto de fonte `TEXT_FIELD_MAX_FONT_SCALE`. |
| `StepHeader` / `StepProgress` | Voltar (44 pt, com rótulo), barra de N segmentos (`stepOn`/`stepOff`) e contador "N de M". O contador visível fica fora do leitor; o progresso é anunciado na barra. |
| `FlowScreen` / `FlowHeading` | Casca das telas de fluxo: KeyboardAvoidingView, ScrollView com `keyboardShouldPersistTaps`, título grande, subtítulo e rodapé fixo. |
| `LinkButton` / `DividerLabel` | Link de texto, tons `accent`, `muted` e `danger` (Fase 4), e `busy` (Fase 2). Divisória "ou". |

### Peças das rodadas 1 e 2 que ganharam opções (aditivas, padrão igual ao de antes)

| Peça | Opção nova |
|---|---|
| `OptionCard` | `icon`/`iconTone` (quadrado de ícone com rádio à direita, como no mockup); `badge`; `mark: 'radio' \| 'check'`; `CheckBox` exportado. |
| `PrimaryButton` | `size="tall"` (58 pt, raio do token). |
| `SegmentedControl` | `labelLines: 1 \| 2`; opção desabilitada esmaecida com `opacities.disabled`. |
| `icons.tsx` | `eye`, `eyeOff`, `mail`, `password`, `success`, ícones dos objetivos, planos e modelos do onboarding, e os da página Tutoriais (`tutorialFull`, `topicRegister`, `topicDiet`, `topicBlend`, `topicPulseAi`, com os mesmos desenhos de antes). |

### Tokens novos (`packages/shared/src/surfaceTokens.ts`)

- **Paleta (claro e escuro):**
  - campos e passos: `fieldError`, `stepOn`, `stepOff`;
  - botões sociais: `googleButton`, `googleLogo`, `appleButtonStyle`;
  - paywall: `paywallHero`, `paywallGlow`, `saveBadge`, `saveBadgeText`.
  
  O contraste de cada um é testado em `surfaceTokens.test.ts`, com 5 testes novos.
- **Tipo:** `stepTitle*`, `paywallTitle*`, `wordmark*`, `otpDigit`.
- **Medidas:** `stepper`, `socialButton`, `otp`, `passwordMeter`, `resetSuccess`, `buildingPlan`, `paywall`.
- **Movimento** (`surface.motion`):
  - entrada dos passos: `stepEntryMs`/`stepEntryDistance`, com os mesmos 350 ms e 20 de antes;
  - campos: `passwordMeterMs`, `reset*`, `forgotMinLoadingMs`;
  - código: `otp.shakeSteps`, `otp.resendFadeMs`;
  - Montando o plano: `buildingPlanMs`, `buildingPlanHoldMs`, `buildingPlanTickMs`, `factRotationMs`, `factFadeMs`, com os mesmos valores de antes.

## Mudanças por tela

### Fase 1: entrada (login e cadastro na linguagem do onboarding)

| Tela | Visual novo |
|---|---|
| Login | Marca (`AuthWordmark`), `TextField` de e-mail e senha, "Esqueci a senha", erro em `InlineNotice`, divisória "ou", Google e Apple, link do cadastro. |
| Cadastro | `StepHeader` 1 de 2, nome e sobrenome (`PersonNameFields`), e-mail, senha com `PasswordStrengthMeter`, confirmar senha, termos com os links (papel *link*, mesmas chaves). |
| Código | Seis caixas com as medidas de `surface.otp`. Campo escondido com nome e dica para o leitor de tela (antes não tinha). Erro com papel de alerta e "Reenviar" no `LinkButton`. |
| Esqueci a senha | `AuthBackHeader` + quadrado com o ícone de e-mail, `TextField`, mesmo tempo mínimo de carregamento (agora pelo token). |
| Nova senha | Campos com mostrar/ocultar, medidor de força e o aviso de sucesso com ícone `success`. O sucesso agora é anunciado ao leitor de tela. Sem "voltar", como antes. |

O AuthInput saiu também de:

- `PersonNameFields`;
- `EditSettingSheet`;
- `DeleteAccountSheet`;
- `ManageStackScreen`.

Nesses 4 a troca é só do campo; as telas das rodadas 1 e 2 não mudaram em mais nada.

#### Botões da Apple e do Google (decisão 2 e resposta do Gabriel: "corrigir para o oficial")

**Google**, pelo [Sign in with Google branding](https://developers.google.com/identity/branding-guidelines):

- o "G" é o logo oficial colorido em SVG ("Don't use monochrome versions of the Google 'G'"). Antes era o ícone do AntDesign numa cor só;
- tema light (`#FFFFFF`, borda `#747775`, texto `#1F1F1F`) no claro e dark (`#131314`, borda `#8E918F`, texto `#E3E3E3`) no escuro;
- formato pílula, respiro 16 / 12 / 16 e a mesma altura do botão da Apple ("at least as prominently as other third party sign-in options");
- texto "Continuar com o Google" / "Continue with Google".

**Apple**, pelas [Human Interface Guidelines — Sign in with Apple](https://developer.apple.com/design/human-interface-guidelines/sign-in-with-apple):

- segue o componente oficial do `expo-apple-authentication`;
- estilo WHITE no escuro ("Use this style on dark backgrounds") e BLACK no claro ("Use this style on white or light-color backgrounds"). Antes era WHITE nos dois temas;
- título CONTINUE do sistema;
- cápsula ("you can change the corner radius to produce … a capsule-shape button") com 52 pt de altura, mais que o mínimo de 30 pt;
- enquanto carrega, esmaece com `opacities.disabled`.

Só mudaram espaçamento, posição, raio e as cores permitidas.

### Fase 2: onboarding

- **Casca nova `features/onboarding/OnboardingStepLayout`:**
  - voltar, barra "N de M" e título grande;
  - rodapé fixo com "Continuar" (`PrimaryButton` tall);
  - entrada subindo (`useOnboardingEntryAnimation`, agora pelos tokens).
  
  O total vem de `ONBOARDING_TOTAL_STEPS` (ordem única de `onboardingSteps.ts`). A lógica de voltar é a mesma do OnboardingLayout.
- **Modelo, Objetivo e Plano:** `OptionCard` com quadrado de ícone e rádio. O papel continua *botão* com `selected` (convenção do R1; os testes de comportamento procuram por ele).
- **Dieta:** `DietaryPreferencesPicker` em `OptionCard` com `mark="check"` e aviso em `InlineNotice`; Alergias com `appearance="surface"`.
- **Consentimento:** aceitar no `PrimaryButton` e recusar no `LinkButton` (`muted`, `busy`).
- **Corpo:**
  - unidades no `SegmentedControl` (papel *radiogroup*; o UnitSystemToggle saiu);
  - atividade, sexo e objetivo de peso no `SegmentedControl` com papel de botões;
  - campos com a unidade dentro.
- **Macros:** `TextField`; recomendação, erro e bloqueio de menor de idade em `InlineNotice`.
- **Montando o plano:** mesma animação e mesmos tempos. O anel é pintado com a paleta, os passos usam AppIcon e os cards de fato e de dieta são `SurfaceCard`. As exportações `BUILDING_PLAN_DURATION_MS` etc. agora apontam para os tokens.

### Fase 3: paywall (layout e textos do mockup)

- **Topo:** degradê `paywallHero` atrás do fechar, do selo e do título, rolando junto, com o brilho âmbar no canto.
  - O degradê acompanha o bloco do título, em vez de ter altura fixa. Com fonte grande ou rolando, o texto branco nunca cai no fundo claro.
  - Fechar com nome para o leitor de tela (antes não tinha) e fundo `heroStatBg` para o contraste.
- **Benefícios:** 6 em um `SurfaceCard`, com o ✓ verde em quadrado.
- **Planos:**
  - anual primeiro, marcado de início, com o selo de economia;
  - mensal depois;
  - papel *radio* e borda da opção marcada.
- **Ações:** "Assinar o Pulse Pro" e o rodapé "Restaurar compra · Termos · Privacidade" (links).

Mantidos: preço da loja (ou o reserva em USD), equivalente mensal, compra do plano marcado, restaurar, links legais, `paywall_viewed {trigger}` e fechar.

#### Os 6 benefícios e o que o app entrega hoje (resposta do Gabriel: "texto do mockup", com ressalvas)

| # | Texto (pt-BR) | Ressalva |
|---|---|---|
| 1 | Opções B e C em todas as refeições | O editor trava B e C pela posição, mas a API deixa o grátis salvar a opção de menor índice. A regra não é a mesma nas duas pontas. |
| 2 | Metas por tipo de dia (treino e descanso) | `PUT /diet-plan` não checa `isPro`: a trava é só no app. |
| 3 | Histórico completo, sem limite de 30 dias | Confirmar no servidor que o grátis é cortado em 30 dias. |
| 4 | Relatório semanal completo | OK: o grátis é cortado no servidor (CP-N4.4). |
| 5 | Pulse AI ilimitado e Pantry Scanner sem limite | O Pantry tem limite técnico de leituras de foto (10 a cada 10 min e 100 por dia). "Sem limite" não é literal. |
| 6 | Copiar dias e "Igual a ontem?" | O card "Igual a ontem?" aparece para o grátis com cadeado (coerente). |

Ficaram para o R9 as promessas do card de upgrade do Perfil (`me.upgrade.benefit1-3`), que não batem com estas.

### Fase 4: conta e consentimento

- **Conteúdo do consentimento:**
  - `FlowHeading` com título e abertura;
  - corpo e uso;
  - `SurfaceCard` "Se você recusar" com as linhas e o ícone de informação;
  - versão em mono.
  
  Mesmas chaves, mesma ordem. A lista das linhas foi exportada como `HEALTH_DATA_CONSENT_DECLINE_ITEMS`.
- **Portão do consentimento:** `FlowScreen` com rodapé (erro, aceitar, recusar `busy`). Lógica igual.
- **Privacidade dos dados de saúde:** `ScreenTitle` com voltar, `SurfaceCard` do estado, conteúdo, aceitar e recusar (`LinkButton` `danger`, `busy`).
- **Completar perfil:**
  - `FlowScreen` com voltar (`IconButton`) e título grande;
  - unidades no `SegmentedControl` (*radiogroup*);
  - campos `TextField` com a unidade dentro;
  - sexo, objetivo de peso (com a trava do Weight Loss) e atividade no `SegmentedControl`;
  - erro em `InlineNotice` e "Salvar" fixo embaixo.
  
  Lógica, PATCH e pré-preenchimento iguais.
- **Tutoriais:** `ScreenTitle` com voltar, `ListGroup`/`ListRow` com quadrado de ícone, a contagem de etapas à direita e a seta. Mesmos itens, ordem, rótulos falados e ações.

### Fase 5: fechamento

- **Âncoras do tutorial** (`tutorialAnchors.cpR3.test.tsx`, pela árvore do TypeScript):
  - nenhuma tela da rodada marca âncora;
  - nenhuma etapa do roteiro aponta para uma rota da rodada;
  - toda âncora do roteiro continua marcada em algum arquivo do app. Isso pega uma âncora levada junto numa troca de campo ou numa remoção de arquivo.
- **Dois temas:**
  - `authScreens.cpR3.test.tsx`: as 5 telas de entrada. Fundo, campos, barra 1 de 2, voltar com nome, Google pelos tokens, Apple WHITE/BLACK.
  - `accountScreens.cpR3.test.tsx`: portão, Privacidade, Tutoriais e Completar perfil.
  
  Kit, onboarding e paywall já tinham os seus.
- **Decisão 7 (fontes):**
  - os 5 usos de nome de chave (`DMSans_400Regular` e `DMSans_500Medium`, no AuthInput e no AuthButton) foram para `fonts.body` + `fontWeights.*`;
  - teste novo em `fonts.guard.test.ts`: nenhum estilo do app usa nome de chave do `useFonts`;
  - o `useFonts` continua como reserva, e o comentário do `App.tsx` foi atualizado.
- **Guarda dos componentes antigos:** AuthInput e AuthButton só nos arquivos que já os usavam (ver "Guarda").

## Guarda (nada hardcoded)

`packages/shared/src/redesign/redesign.guard.test.ts` ganhou 4 blocos. Todos passam por todas as regras: sem medida de layout, sem cor, sem texto fora do i18n, ícone só pelo mapa, fonte pelos tokens, e botão só com ícone precisa de rótulo.

- **Rodada 3 · Fase 1:**
  - as 5 telas de entrada;
  - `features/auth/AuthWordmark`, `AuthBackHeader`, `PasswordStrengthMeter`;
  - `AppleSignInButton`, `GoogleSignInButton`, `PersonNameFields`.
- **Rodada 3 · Fase 2:** `OnboardingStepLayout`, os 8 passos e `DietaryPreferencesPicker`.
- **Rodada 3 · Fase 3:** `UpgradeScreen`.
- **Rodada 3 · Fase 4:**
  - `HealthDataConsentContent`, `HealthDataConsentGateScreen`, `HealthDataPrivacyScreen`;
  - `CompleteProfileScreen`, `TutorialsScreen`.

Regra nova (3 testes): **AuthInput e AuthButton só onde já estavam.**

- AuthInput: `ShoppingListsScreen`.
- AuthButton: `ShoppingListsScreen`, `ErrorBoundary`, `TimeWheelSheet`, `DailyRecipeDetailSheet`, `AddToListSheet`, `ImportFromFavoritesSheet`.

Arquivo novo que importar um deles falha, e item da lista que deixar de importar também falha. A lista encolhe no R9, até sumir.

## Arquivos apagados

Cada um foi conferido com grep antes de sair. Nenhum import restou, só menções em comentários de histórico.

| Arquivo | Substituído por |
|---|---|
| `components/ui/AuthScreenLayout.tsx` | `FlowScreen` + `AuthBackHeader` |
| `components/ui/AuthProgressDots.tsx` | `StepProgress` |
| `components/ui/OnboardingLayout.tsx` | `features/onboarding/OnboardingStepLayout.tsx` |
| `components/ui/OnboardingLayout.test.tsx` | `features/onboarding/OnboardingStepLayout.test.tsx` |
| `components/ui/SelectionCard.tsx` | `OptionCard` |
| `components/ui/UnitSystemToggle.tsx` | `SegmentedControl` |
| `LOCKED_WEIGHT_GOAL_CHIP_OPACITY` (em `utils/weightGoalLock.utils.ts`) | `opacities.disabled` no `SegmentedControl` |
| `ONBOARDING_ENTRY_DURATION_MS` (em `useOnboardingEntryAnimation.ts`, sem uso) | `surface.motion.stepEntryMs` |

`components/ui/index.ts` deixou de exportar AuthScreenLayout e AuthProgressDots.

**Ficaram:**

- **AuthInput e AuthButton:** decisão do Gabriel, ficam até o R9.
- **AuroraBackground:** ainda é usado pelo Diário, pelas listas de compras, pelo PulseAINavigator e pelos cards de compartilhar (bloco 8, fora do escopo).
- **ErrorBoundary e OfflineBanner:** são usados no `App.tsx`.

## Testes alterados e por quê

Os testes de comportamento não mudaram. As mudanças abaixo são de estrutura ou de visual:

| Teste | Mudança | Por quê |
|---|---|---|
| 8 testes do onboarding (`OnboardingGoal`, `Model`, `Diet` ×2, `Body`, `Macros` ×2, `PlanAndConsent`) | O mock de `components/ui/OnboardingLayout` virou mock de `features/onboarding/OnboardingStepLayout`, que renderiza título, subtítulo, conteúdo e rodapé. | A casca foi trocada; o papel do mock é o mesmo. |
| `OnboardingBodyScreen.test`, `OnboardingMacrosScreen.test` | `UNSAFE_getAllByType(AuthInput)` → `TextField`. | O campo foi trocado; as asserções são as mesmas. |
| `CompleteProfileScreen.test` | `AuthInput` → `TextField`; saiu o mock do AuroraBackground. | Idem. Os 51 testes de comportamento passam como antes. |
| `navigation/onboardingRoutes.test` | O teste do Montando o plano confere o total em `OnboardingStepLayout` (`total={ONBOARDING_TOTAL_STEPS}`). | O total agora mora na casca nova. |
| `OnboardingBuildingPlanScreen.test` e `.cpN34`, `healthDataConsent.cpN34`, `TutorialsScreen.provider.cpN35`, `tutorialTopics.cpN35` | Saiu o mock de `components/ui/AuroraBackground`. | As telas não usam mais o AuroraBackground. |
| `packages/shared/src/diet/dietConstants.guard.test.ts` | O `except` da regra da colher de sopa inclui `GoogleSignInButton.tsx`, com comentário. | As coordenadas do "G" oficial têm `14.78`, que a regra confundia com o fator de conversão. |
| `components/ui/OnboardingLayout.test.tsx` | Apagado. | O componente saiu; o teste novo cobre o mesmo. |

**Testes novos:**

- `surfaceKit.cpR3.test.tsx`: kit nos dois temas, mais as peças do onboarding.
- `OnboardingStepLayout.test.tsx`.
- `UpgradeScreen.test.tsx`: 8 testes × 2 temas.
- `healthDataConsentText.cpR3.test.tsx`.
- `tutorialAnchors.cpR3.test.tsx`.
- `authScreens.cpR3.test.tsx`.
- `accountScreens.cpR3.test.tsx`.
- No shared:
  - 5 testes de contraste;
  - 3 testes da regra dos componentes antigos na guarda.
- Em `fonts.guard.test.ts`, o teste da decisão 7.

### Textos legais (decisão 6)

`features/consent/healthDataConsentText.cpR3.test.tsx` calcula o SHA-256 dos textos do consentimento:

- **Locales:** pt-BR e en.
- **Chaves:** `title`, `intro`, `usage`, `declineTitle`, `declineNoBody`, `declineNoTargets`, `declineNoModes`, `declineDiaryKeeps`, `version`, `accept`, `decline`.

O hash é comparado com o fixado para a versão atual (`1 → ce07b9ea…f478c`). Mudar uma vírgula sem subir `consent.healthData.version` faz o teste falhar. O teste também confere que a tela só desenha chaves dessa lista.

Para mudar o texto de verdade:

1. Subir a versão no i18n (e no servidor, se ele validar a versão).
2. Acrescentar o hash da nova versão em `PINNED_TEXT_HASHES`.
3. Registrar a mudança no documento legal.

## Textos novos e removidos (pt-BR e en)

- **Novos:**
  - `common.stepCount` ("{{current}} de {{total}}"), `common.stepCountA11y`;
  - `auth.otpInputA11y`, `auth.otpEntered`;
  - `onboarding.activityLevelLabel`, `onboarding.unitSystemLabel`;
  - `me.upgradeScreen.*`:
    - os 6 benefícios: `benefitMealOptions`, `benefitDayTypes`, `benefitHistory`, `benefitAiPantry`, `benefitCopyDays` e o `benefitReport` reescrito;
    - `benefitsA11y`, `plans.perMonth`, `plans.groupA11y`, `cta`;
    - rodapé: `footerRestore`, `footerTerms`, `footerPrivacy`.
- **Mudados:** `me.upgradeScreen.badge`, `title`, `subtitle`, `benefitReport`, todos pelo mockup.
- **Removidos (sem uso, conferido com grep):**
  - `me.upgradeScreen.benefitPulseAI`, `benefitPantry`, `benefitLists`, `benefitBadge`;
  - `plans.monthlyDescription`, `plans.annualDescription`;
  - `ctaMonthly`, `ctaAnnual`, `restoreDescription`.
- **Mantidos:** `purchaseSuccess`, `restoreSuccess`, `restoreNotFound*`, que o `usePulseProPurchase` usa.
- **Sem mudança:** nenhuma chave de `consent.*`.

## Decisões tomadas durante a rodada

1. **AuthButton (resposta do Gabriel: "manter até o R9").** Trocado nas telas da rodada. Continua nas listas de compras, nas folhas e no ErrorBoundary, e a guarda impede que se espalhe.
2. **AuthInput nas listas de compras (resposta: "deixar para o R9").** O AuthInput não foi apagado; a guarda impede uso novo.
3. **Apple e Google:** corrigidos para o desenho oficial (seção da Fase 1).
4. **Benefícios do paywall:** texto do mockup, com as ressalvas da tabela.
5. **Papel das opções do onboarding:** continua *botão* com `selected`, em vez de *radio*/*checkbox*. É a convenção do R1, e os testes de comportamento procuram por ela. A cara de rádio ou caixinha é só visual.
6. **TextField com rótulo acima.** O AuthInput usava placeholder flutuante; o nome falado do campo é o mesmo texto.
7. **Opção travada** (objetivo de peso com Weight Loss): opacidade `opacities.disabled` (0,45) no lugar do 0,4 solto.

## Divergências do mockup

- **Topo do paywall:**
  - o primeiro tom do degradê ficou `#8e4088` (mais escuro), para o texto branco passar no contraste;
  - o fechar ganhou fundo `heroStatBg`.
- **Ordem dos planos:** anual primeiro, como no mockup. Antes o mensal vinha primeiro; o anual já vinha marcado de início.
- **Texto do Google:** em DM Sans Medium, e não na Google Sans Medium pedida pelo guia do Google. O app não embute a Google Sans, e embutir seria fonte nova.

## Pendências para o R9

1. **AuthButton:** trocar pelo `PrimaryButton`/`SecondaryButton` em `ShoppingListsScreen`, `AddToListSheet`, `ImportFromFavoritesSheet`, `TimeWheelSheet`, `DailyRecipeDetailSheet` e `ErrorBoundary`. Depois apagar o componente e os testes dele, e esvaziar a lista da guarda.
2. **AuthInput em `ShoppingListsScreen`:** trocar pelo `TextField` e apagar o AuthInput, o `AuthInput.test.tsx` e `AUTH_INPUT_MAX_FONT_SIZE_MULTIPLIER`.
3. **Card de upgrade do Perfil** (`me.upgrade.benefit1-3`): alinhar com os 6 benefícios do paywall.
4. **AuroraBackground:** some quando o Diário, as listas e o PulseAINavigator forem redesenhados. Os cards de compartilhar são do bloco 8.

## Análise de problemas futuros

A pedido do Gabriel, os riscos ligados a este contexto. Para cada um: o que pode quebrar e o que já ficou de proteção ou o que fazer.

1. **Promessa do paywall maior que a regra do servidor** (benefícios 1, 2, 3 e 5).
   - *Risco:* reclamação de quem assina, e a App Store (diretriz 3.1.2) exige que a descrição bata com o que a assinatura entrega. Do outro lado, um grátis que salva B/C ou tipos de dia pela API recebe de graça o que o paywall vende.
   - *Fazer:*
     - checar `isPro` no `PUT /diet-plan` (tipos de dia e opções B/C pela mesma regra do editor);
     - confirmar o corte de 30 dias no histórico;
     - trocar "sem limite" do Pantry por "ilimitado*" com a nota do uso justo, ou tirar o limite técnico da frase.
   
   Fica para um CP de regras, porque este é só visual.
2. **Texto legal mudado sem subir a versão.**
   - *Proteção:* o teste do hash.
   - *Atenção:*
     - um terceiro idioma precisa entrar no cálculo do hash, senão o texto dele fica sem trava;
     - se o servidor guardar a versão aceita, subir a versão no app sem subir no servidor faz o portão reaparecer para todo mundo.
3. **Dois campos e dois botões convivendo até o R9.**
   - *Risco:* tela nova copiar o AuthInput ou o AuthButton e o visual voltar a divergir.
   - *Proteção:* a regra nova da guarda.
4. **Botões sociais.**
   - *Riscos:*
     - a Apple rejeita botão desenhado à mão ou menor que os outros;
     - o Google pede o "G" colorido.
   - *Proteção:*
     - mesma altura nos dois (`surface.socialButton.height`);
     - Apple pelo componente do sistema;
     - "G" em SVG com os caminhos oficiais;
     - teste dos dois temas.
   - *Atenção:* no Android o botão da Apple some (`isAvailableAsync` é falso), e o do Google fica sozinho, como antes.
5. **Fonte grande e telas pequenas.**
   - *Risco:* as 6 caixas do código, os planos lado a lado do paywall e o `SegmentedControl` de 4 opções (atividade) apertam em telas como a do iPhone SE com fonte no máximo.
   - *Proteção:* teto de fonte nos campos e nos números, rótulo em 2 linhas no `SegmentedControl`, e o degradê do paywall acompanha o título.
   - *Conferir no aparelho:* roteiro, itens 3, 6 e 9.
6. **Leitor de tela nos grupos.**
   - *Situação:* o contêiner do `SegmentedControl` tem papel *radiogroup*, mas não é focável; cada opção é rádio com `checked`.
   - *Conferir:* no TalkBack, se o grupo é anunciado. Se não for, dá para pôr o nome do grupo na primeira opção sem mudar o visual.
7. **Teclado com rodapé fixo.**
   - *Risco:* no Android, com `behavior="height"`, o rodapé fixo do `FlowScreen` sobe junto com o teclado e pode cobrir o último campo em telas baixas (Cadastro, Completar perfil).
   - *Proteção:* o acessório numérico com "Próximo" e "OK" continua, e o rodapé fica fora do ScrollView.
8. **Preenchimento automático do código (iOS e Android).**
   - *Situação:* o campo escondido mantém `textContentType="oneTimeCode"` e o `autoComplete` de antes.
   - *Conferir no aparelho:* a troca do visual não pode tirar o campo do foco quando o SMS ou o e-mail chega.
9. **Tipo `'metric' | 'imperial'` repetido.**
   - *Risco:* o shared não exporta um tipo de sistema de unidades; Corpo, Completar perfil e `useUnits` repetem o literal. Uma terceira unidade quebraria em silêncio.
   - *Fazer:* exportar `UnitSystem` no shared, num CP de limpeza.
10. **Seletor de dieta compartilhado.**
    - *Risco:* o `DietaryPreferencesPicker` também aparece na tela Metas de nutrição (`NutritionGoalsScreen`), que mudou junto (`OptionCard` + `InlineNotice`). Quem mexer no seletor pensando no onboarding muda as duas.
    - *Proteção:* os testes das duas telas passam.
11. **Âncoras do tutorial.**
    - *Risco:* uma remoção ou troca de componente levar uma âncora junto.
    - *Proteção:* teste novo que procura toda âncora do roteiro em todo o app. Ele também falha se o roteiro ganhar uma etapa numa tela da rodada 3, que fica fora do tour.
12. **Montando o plano.**
    - *Risco:* os tempos agora são tokens (`buildingPlanMs` etc.). Mudar o token para encurtar a tela muda também quando o cálculo termina, e a tela espera o mínimo antes de seguir.
    - *Proteção:* o teste da tela usa as constantes exportadas.
13. **Ordem dos planos no paywall.**
    - *Situação:* o anual agora vem primeiro (e já vinha marcado).
    - *Atenção:* comparações de conversão antes e depois do CP-R3 devem levar isso em conta. O evento é o mesmo.

## Roteiro no aparelho

Fazer no iPhone (com Face ID e com botão Home) e num Android, cada passo nos temas **claro** e **escuro**. Fonte normal e fonte no máximo onde estiver indicado.

1. **Login.**
   - Campos com o rótulo acima, ✓ verde ao digitar um e-mail válido, mostrar/ocultar senha.
   - Erro de senha anunciado no VoiceOver/TalkBack.
   - iOS: botão da Apple branco no escuro e preto no claro.
   - Google com o "G" colorido; os dois com a mesma altura.
   - Android: só o Google.
2. **Esqueci a senha → Código → Nova senha.**
   - Voltar com nome no leitor de tela.
   - Seis caixas, colar o código e o preenchimento automático do iOS.
   - Erro balançando, "Reenviar" depois de 60 s.
   - Nova senha: medidor de força e aviso de sucesso falado.
3. **Cadastro.**
   - Barra "1 de 2", medidor de força, links dos termos e da privacidade abrindo.
   - Teclado não cobre "Confirmar senha" (Android).
   - Com fonte no máximo.
4. **Onboarding, os 8 passos.**
   - Barra e "N de M" corretos.
   - Voltar em cada passo; "Continuar" fixo embaixo.
   - Opção marcada nítida nos dois temas.
5. **Corpo e Macros.**
   - Trocar métrico ↔ imperial limpa os campos.
   - Unidade dentro do campo.
   - Objetivo de peso travado com Weight Loss (esmaecido e lido como desabilitado).
   - "Próximo" do teclado na ordem peso → altura → data.
6. **Montando o plano.**
   - Anel girando, passos marcando e fatos trocando.
   - Segue sozinho para o app no mesmo tempo de antes.
   - Com fonte no máximo.
7. **Consentimento** (onboarding, portão e Perfil → Privacidade).
   - Texto idêntico ao de antes.
   - Aceitar e recusar com "ocupado" enquanto envia; erro de rede no aviso.
   - Recusar na Privacidade em vermelho.
8. **Completar perfil** (Perfil, conta sem corpo real).
   - Mesmos campos pré-preenchidos.
   - Salvar fixo embaixo; erro de rede no aviso.
   - Volta ao Perfil com o toast.
9. **Paywall** (de cada gatilho: Pulse AI, Pantry, dieta, relatório, Perfil).
   - Topo plum com o texto legível rolando e com fonte no máximo.
   - 6 benefícios.
   - Anual marcado com o selo de economia, preço da loja e equivalente mensal.
   - Comprar no sandbox; Restaurar; Termos e Privacidade abrindo.
   - Fechar com nome no leitor de tela.
10. **Tutoriais** (Perfil → Tutoriais).
    - Tour completo e um tema; contagem de etapas certa.
    - A página fecha antes do tour começar.
11. **Telas das rodadas 1 e 2 que só trocaram o campo:**
    - editar ajuste do Perfil;
    - excluir conta (digitar a confirmação);
    - Gerenciar stack.
    
    O campo novo deve aparecer com o mesmo comportamento.
