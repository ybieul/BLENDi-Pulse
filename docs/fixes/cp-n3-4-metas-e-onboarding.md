# CP-N3.4 — Metas e onboarding: 3 modos de meta, metas por tipo de dia, piso de calorias, regra de menor, consentimento de dados de saúde e "Você segue um plano alimentar?" (sem nada hardcoded)

Data: 17/12/2026 · Base: `e5540af` (CP-N3.3) · Status: implementado, não commitado.

Partes do CP:
- **Shared:** constantes, funções puras e schemas novos.
- **API:** só aditiva (rotas, campos opcionais e códigos novos), com 4 mudanças de comportamento intencionais (seção 9).
- **App:** tela Metas, onboarding, consentimento e Home.

Fora do CP: nenhuma biblioteca nova, `eas.json` intocado, nenhum script rodado contra banco. Nenhum valor de meta, peso, idade ou sexo vai para log ou PostHog.

Como foi feito:
1. Quatro agentes de análise levantaram os riscos ligados ao contexto (seção 1).
2. Quatro agentes implementaram em paralelo: shared, API, app/Metas e app/onboarding+consentimento.
3. Um revisor independente conferiu tudo.
4. Duas rodadas de correção fecharam os achados do revisor.

---

## 0. Decisões tomadas durante o CP (para o Gabriel confirmar)

| # | Ponto | O que encontrei | Decisão |
|---|---|---|---|
| D1 | Sexo "outro" (decisão 2) | `biologicalSex` é obrigatório e só aceita `male`/`female`. O valor `male` da conta nova é placeholder. | "Não informado" = conta sem corpo real (`hasRealBodyProfile` false): piso de 1.500 (`sexForFloor`). Não criei o valor "outro", porque mudaria o modelo e o onboarding. |
| D2 | Dieta "Minha" e menor (decisão 1) | A decisão só fala de nutricionista, app e manual. | A dieta de autoria **própria** segue a regra do manual: menor bloqueado e confirmação do piso. |
| D3 | Modo "O BLENDi calcula" abaixo do piso | A sugestão automática tinha mínimo de 1.200 para os dois sexos. Um homem com 1.200 nunca bateria a meta, porque o piso dele é 1.500 (risco B3). | O BLENDi **nunca sugere abaixo do piso** do sexo: o mínimo da sugestão é o maior entre 1.200 e o piso. Homem ou sexo não informado passa a ter mínimo de 1.500. |
| D4 | O que significa "déficit" para o menor | Não há número no prompt. | Meta abaixo da manutenção (TDEE do corpo real) com folga de 5% (`MINOR_DEFICIT_TOLERANCE_PERCENT`). Sem corpo real não há como saber, então não bloqueia. Se uma data real de menor chegar **depois** de uma meta de déficit já gravada, o dia passa a valer a manutenção. |
| D5 | Recusa do consentimento × campos obrigatórios | `birthDate`, `biologicalSex`, `activityLevel`, `weightGoal` e as metas são obrigatórios no modelo, então não podem ser apagados (risco C6). | Os opcionais são apagados. Os obrigatórios voltam ao placeholder e as metas voltam ao padrão. Detalhes na seção 5. |
| D6 | O que a recusa NÃO apaga | O prompt fala de "corpo e metas personalizadas". | Diário (FoodLog), histórico de metas (DailyTarget), água, suplementos e a dieta cadastrada **ficam**. Apagar o histórico mudaria o passado, e o diário é a função principal do app. A dieta continua, mas não pode virar meta. |
| D7 | Placeholder da data de nascimento | Não há marcador próprio. Uma `birthDate` enviada sozinha no PATCH é real, mas `hasRealBodyProfile` continua false (risco C7). | Campo novo `birthDateSetAt`, gravado sempre que `birthDate` vem no PATCH. Data real = `hasRealBodyProfile` **ou** `birthDateSetAt`. Sem data real, a pessoa é tratada como adulta (decisão 1). |
| D8 | Dieta desativada (DELETE responde 204, sem corpo) | Não dá para mandar o aviso na resposta. | O aviso fica guardado no User (`targetNotice`) até o app confirmar (`POST /users/me/targets/notice/ack`). Ele vem no `GET /users/me`, no `GET /users/me/targets` e nos `warnings` do dia. A Home mostra **uma vez**. |
| D9 | Metas padrão da conta | Os números estavam soltos e divergiam: 2000/150 no Google e na Apple, 2000/120 no cadastro por e-mail do app. | Viraram constantes `ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET` = 2000 e `ACCOUNT_DEFAULT_DAILY_PROTEIN_TARGET` = 150, usadas na criação de conta e na recusa do consentimento. Os valores de Google e Apple não mudaram. |
| D10 | Tipos de dia no grátis | — | Seguem o prompt: **grátis usa `all_days`**. Quando o Pro expira, o próximo registro ou a próxima mudança já resolve `all_days`. A configuração por tipo fica guardada para a volta ao Pro. |

---

## 1. Análise de riscos relacionados (agentes) e o que foi feito com cada um

Foram 4 análises de leitura: linha do tempo do DailyTarget; XP, missões e piso; onboarding e consentimento; dieta como meta. Os 49 achados estão no anexo de trabalho. Os que mudaram o desenho:

| # | Risco encontrado | Gravidade | Tratamento |
|---|---|---|---|
| A1 | O **1º registro do dia** gravava sempre a meta do perfil, mesmo no modo dieta ou manual, e nunca era corrigido (`$setOnInsert`). | Alta | **Função única** de resolução por data (`targetResolution.service.ts`) usada pelo ensure, pelo record e pela leitura de hoje em diante. |
| A2 | Dia sem registro "herdava" o último dia gravado: o dia de descanso ficava com a meta do treino. Amanhã já gravado recebia o tipo de hoje (`updateMany` com um valor só). | Alta | Cada dia futuro é regravado **pelo próprio tipo de dia**. O DailyTarget guarda `dayTypeSchedule` (Pro com mais de um tipo), e a herança usa o tipo do dia herdeiro. |
| A3 | Conta sem nenhuma meta antes de hoje: trocar o modo **mudaria o passado** (a leitura caía no perfil atual). | Alta | **Âncora**: antes da 1ª troca, grava a meta que valia em ontem. Dia passado sem linha anterior usa a linha mais antiga antes de hoje, e um registro retroativo congela essa mesma (correção da revisão). |
| A4 | A soma calculada usa os macros **atuais** dos alimentos: editar um alimento mudaria a meta. | Alta | A meta é sempre o snapshot gravado. O PATCH de alimento em modo dieta regrava a meta de hoje para frente. |
| A5/D4 | A soma calculada não era validada (podia passar de 15.000 kcal ou de 600 g de gordura). | Alta | Teto = limites da meta manual nos 4 macros (`isWithinTargetCaps`, decisão 7). |
| D5 | Item que perdeu a conta somava **zero em silêncio**, e a dieta parecia completa. | Alta | `mealsComplete` exige total na opção de referência **e** nenhum item com problema. |
| D3 | `resolveDailyTargets` não sabia completar metas sem proteína. | Alta | `completePartialTargets`: a proteína vem do perfil, limitada ao orçamento para o carbo nunca ficar negativo. |
| B1 | O **sexo não chegava** à regra de "meta batida" (`TARGET_USER_FIELDS`), então o piso cairia sempre em 1.500. | Alta | Campos incluídos em `TARGET_USER_FIELDS` e `TargetUser`. `touchesDailyTargets` passou a olhar o sexo. |
| B4 | Trocar o sexo mudaria o histórico e o relatório de dias passados. | Alta | Piso **gravado no dia** (`calorieFloor`). Dia antigo sem o campo usa o piso atual (ver riscos). |
| B6 | O **anel da Home comemorava no aparelho**, sem olhar o servidor, o que furava o piso. | Média | O anel segue `day.calorieGoal.hit`. |
| C1/C2/C3 | Onboarding decidido por uma marca local. A decisão saía antes do perfil chegar. Sem rede, o app podia prender ou pular a pessoa. | Alta | O servidor decide (seção 6). "Não sei" nunca leva ao onboarding. A decisão é tomada antes de sair do splash. |
| C4 | Build antigo em produção nunca manda a data de conclusão. | Alta | Campo ausente = `unknown`. O `goal` no PATCH conclui contas `pending` (revisão). Há migração preguiçosa no app e no servidor, mais um script. |
| C5 | A conclusão era marcada só no fim de uma animação de cerca de 6 s. | Alta | Agora vai gravada no PATCH final. |
| C10 | Uma notificação aberta pulava telas dentro do AppFlow. | Média | O consentimento é um **ramo próprio** do RootNavigator, decidido uma vez por sessão (revisão). |
| C12 | O log não redigia `biologicalSex`, `activityLevel`, `weightGoal`, `weightHistory`, `imc`… | Média | 18 chaves novas em `logRedaction.ts`. |
| A10 | Consumidores que liam a meta do perfil em vez da do dia: `HistoryScreen` (`?? 2000` solto), `WeeklyReportScreen`, prompt do Pulse AI e do Pantry (carbo cru). | Média | Histórico e relatório usam a meta de cada dia. A IA usa a meta de **hoje** (`promptTargets.service`; nada por idade). |
| A12/D6 | A invalidação depois de salvar ou desativar a dieta não refazia o dia, o histórico, as missões nem o relatório. | Média | Uma invalidação única (`invalidateAfterGoalChange`) depois do PUT de metas, do PUT/DELETE da dieta e da edição de alimento. |
| D11 | O teste-guarda não cobria os arquivos de metas. A tela antiga tinha `borderRadius: 10/12` e `size={18}`. | Média | Guarda nova `targetConstants.guard.test.ts` (seção 8). |

---

## 2. Modos e regras

| Modo | De onde vem a meta | `source` do DailyTarget | Piso | Menor (déficit) | 1%/semana |
|---|---|---|---|---|---|
| **O BLENDi calcula** (`app`) | `User.daily*Target` (cálculo pelo corpo) | `user_profile` | O cálculo nunca fica abaixo (D3). Meta antiga abaixo do piso → aviso + confirmação | **Bloqueia** (400). `weightGoal` 'lose' e o goal WeightLoss também | **Aplicado** no cálculo (`weeklyLossCapped`) e avisado |
| **Seguir minha dieta** (`diet`), nutricionista | Declarada (completada) ou calculada (completa) | `diet_plan` | Só aviso ("consulte um profissional") | Só aviso (`minorDeficit`) | Aviso |
| **Seguir minha dieta** (`diet`), "Minha" | Idem | `diet_plan` | Aviso + confirmação | **Bloqueia** (D2) | Aviso |
| **Definir manualmente** (`manual`) | `User.manualTargets` (kcal calculado se vazio) | `manual` | Aviso + confirmação | **Bloqueia** | Aviso |

**Modo dieta (decisões 6 e 7):**

| Base | Vale | Senão |
|---|---|---|
| `declared` (totais da nutricionista) | Metas declaradas do tipo de dia (ou da dieta), parciais completadas | Soma calculada completa → senão `dietIncomplete` e **mantém a meta anterior** |
| `calculated` (soma) | Soma do tipo de dia **só se todas as refeições** têm conteúdo e conta | Declaradas, com o aviso `dietIncomplete` → senão mantém a anterior |
| Qualquer uma | Fora do teto da meta manual (300–15.000 kcal; P ≤ 800; C ≤ 1.500; G ≤ 600) | `dietAboveCap` e mantém a anterior |

- **Tipo de dia:** no Pro, o tipo pelo calendário da dieta (`targetDayTypeFor`); no grátis, sempre `all_days`.
- **Água:** sempre a do perfil.
- **Salvar:** sem dieta ativa ou sem nenhuma meta usável → 409 `targets/diet-unavailable` `{reason}`.

**A troca vale a partir de hoje:**
- grava hoje e regrava cada dia futuro já gravado pelo tipo dele;
- passado intacto (âncora);
- origem certa no DailyTarget;
- vale também para o PUT/DELETE da dieta e o PATCH de alimento em modo dieta;
- depois de gravar, as metas de hoje (XP e missões) são reconferidas (`onTodayChangedSafely`).

**Dieta desativada em modo dieta (decisão 5):** o modo volta para `app`, com o aviso único `dietDeactivatedFallback`. O app nunca fica sem meta.

---

## 3. Piso e menor

**Piso** (`calorieFloorFor`):
- 1.200 kcal para o sexo feminino;
- 1.500 para o masculino;
- 1.500 quando não foi informado (conta sem corpo real).

**Ao salvar abaixo do piso sem nutricionista:**
1. O servidor responde **409** `targets/floor-confirmation-required` com `{floorKcal, calories}`.
2. O app pergunta: "Sua meta está abaixo de X kcal… Quer manter?"
3. O app reenvia com `confirmFloor: true`.
4. O servidor grava `floorConfirmedAt` e `floorConfirmedFor`.

**Detalhes da confirmação:**
- No Pro com tipos de dia, todos os tipos são conferidos e a confirmação vale para o **menor** valor (revisão).
- No modo app, a confirmação local é seguida de `PUT {mode:'app', confirmFloor:true}`, para ficar registrada no servidor (revisão).
- Ao lado da meta, aviso em âmbar com "consulte um profissional".

**Dia abaixo do piso (decisão 3):**
- `calorieGoalFor` é a função única. "Batida" passou a ser: meta > 0, total dentro da faixa e total **≥ piso do dia**.
- Vale para o dia, o histórico, o XP (`dayGoals`), as missões e o relatório semanal.
- Exemplo: WeightLoss com meta de 1.300 e piso de 1.500 nunca conta, mesmo com 95% da meta.
- O anel da Home segue `calorieGoal.hit` (sem verde nem comemoração).

**Menor:**
- `isMinor(birthDate, hoje, dataReal)` considera que quem faz 18 anos no próprio dia já é adulto.
- Data placeholder = adulto.
- Erros:
  - 400 `targets/minor-deficit-blocked` no PUT de metas;
  - o mesmo 400 no PATCH /users/me com `weightGoal` 'lose', goal WeightLoss ou data real nova.
- No onboarding, o app explica e oferece voltar ao objetivo (revisão).

---

## 4. Contrato (tudo aditivo)

### Rotas novas

| Rota | Sucesso | Erros |
|---|---|---|
| `GET /users/me/targets` | 200 `{targets}` (`targetsStateSchema`): modo, base, manual, menor, Pro, `personalizationAllowed`, meta de hoje com avisos, prévia de cada modo (dieta: as duas bases, diferença % e lista por tipo de dia), aviso pendente | — |
| `PUT /users/me/targets` `{mode, basis?, manual?, confirmFloor?}` | 200 `{targets}` | 400 validação · 400 `targets/minor-deficit-blocked` · 409 `targets/floor-confirmation-required` `{floorKcal, calories}` · 409 `targets/diet-unavailable` `{reason}` · 403 `consent/health-data-declined` |
| `POST /users/me/targets/notice/ack` `{code}` | 204 | 400 |
| `POST /users/me/consents/health-data` `{status, version}` | 200 `{healthDataConsent, cleared[]}` | 400 `consent/version-mismatch` `{currentVersion}` |

**Por que uma rota nova e não o PATCH /users/me:**
- tem códigos próprios (409/403) que o PATCH genérico misturaria;
- grava a configuração de uma vez (modo, base, manual e confirmação);
- devolve o estado completo da tela;
- o PATCH continua igual para os builds antigos.

### Campos novos (opcionais)

- **User e todas as respostas de usuário** (GET/PATCH `/users/me`, register, login, Google, Apple, purchase): `targetMode`, `dietTargetsBasis`, `planFollowing`, `onboardingStatus` (`completed` | `pending` | `unknown`), `onboardingCompletedAt`, `healthDataConsent`, `healthDataConsentRequired`, `targetNotice`, `birthDateIsReal`. O `/auth/refresh` devolve `onboardingStatus`/`onboardingCompletedAt`.
- **PATCH `/users/me`:** aceita `completingOnboarding: true` e `planFollowing`.
- **`/nutrition/targets` e `/nutrition/day` (`targets`):**
  - `source` pode ser `diet_plan` ou `manual`;
  - novos: `dayTypeId`, `calorieFloor`, `warnings` (texto livre: um código novo não derruba o cache).
- **Dieta:**
  - `declaredTargets` aceita parciais (só as kcal são obrigatórias) e a resposta as traz completadas, com `declaredTargetsDerived`;
  - `dayTotals[].mealsComplete`.
- **DailyTarget:** `dayTypeId`, `calorieFloor`, `warnings`, `dayTypeSchedule`.

Os schemas do shared validam as respostas nos testes de contrato. O cache persistido do app continua válido, porque os campos novos são opcionais, e o `CACHE_SCHEMA_VERSION` não mudou.

**Detalhes no `docs/api/endpoints.md`:** seção "Targets, consent and onboarding (CP-N3.4)".

---

## 5. Consentimento de dados de saúde (decisão 8)

**Registro:** `{status, version, at, changedAt, previousStatus}` no User, com a versão de `HEALTH_DATA_CONSENT_VERSION` (1). O histórico mínimo guarda a resposta atual e quando o status mudou. A tela aparece de novo quando sobe a versão.

**Onde aparece:**
- **No onboarding:** entre Dieta e Corpo, antes de qualquer pedido de corpo.
- **Para conta existente** (`healthDataConsentRequired`): uma tela antes da Home.
  - É um ramo próprio do RootNavigator.
  - Só aparece com rede.
  - É decidida uma vez por sessão.
  - Uma notificação aberta não pula a tela.
  - **"Não aceitar" pede confirmação** (ajuste pós-revisão), como em Privacidade, com texto próprio do portão (`consent.gate.confirmDeclineTitle/Body/Confirm`, en e pt-BR), já que a pessoa nunca aceitou. Um toque só abre o aviso. "Cancelar" (`common.actions.cancel`) não manda nada ao servidor; só "Não aceitar" do aviso grava a recusa, que apaga corpo e `weightHistory` sem volta.
- **Em Perfil → Privacidade:** para ver e mudar depois. Recusar pede confirmação.

**O que a recusa desliga:**

| Tipo | Campos |
|---|---|
| **Apagados** | `weight`, `height`, `targetWeight`, `weightHistory`, `manualTargets`, `floorConfirmedAt`, `floorConfirmedFor`, `birthDateSetAt` |
| **De volta ao placeholder** (obrigatórios no modelo) | `birthDate` (30 anos), `biologicalSex` `male`, `activityLevel` `moderatelyActive`, `weightGoal` (`maintain`; WeightLoss mantém `lose`), `hasRealBodyProfile` false |
| **Metas** | `daily*Target` = padrão (2000 kcal / 150 g; carbo e gordura pela função única), `targetMode` = `app`. A meta de hoje é regravada e o **passado não muda** |
| **Enquanto recusado** | O PATCH **ignora** (não recusa, para os builds antigos concluírem o onboarding) campos de corpo e de meta, e não recalcula. A água continua editável. `PUT /users/me/targets` → 403. A tela Metas mostra só o modo app, com explicação |
| **Continua funcionando** | Diário, água, suplementos, blends, dieta cadastrada (sem virar meta), XP, missões, IA (com metas padrão) |

Aceitar de novo só reabilita; nada é restaurado.

**Privacidade e PostHog (ajuste pós-revisão):**
- O catálogo fechado do shared (`analytics/events.ts`) ganhou:
  - as telas `OnboardingPlanFollowing` e `OnboardingHealthConsent` no `screen_viewed` (também em `TRACKED_SCREEN_NAMES` do `App.tsx`; o teste do app confere as duas listas);
  - `onboarding_diet_answer {answer}`, com os valores de `PLAN_FOLLOWING_ANSWERS`. Era um evento só planejado e sem propriedade, nunca enviado; agora é enviado;
  - `health_data_consent_answered {status}` (`granted`/`declined`, de `HEALTH_DATA_CONSENT_STATUSES`).
- Os dois são enviados pelo app, uma vez por resposta:
  - **Plano alimentar:** no "Continuar" (escolher um cartão não envia).
  - **Consentimento no onboarding:** no toque, com ou sem rede (o fim do onboarding grava no servidor). Voltar e repetir a mesma resposta não conta de novo; mudar de resposta conta.
  - **Portão e Privacidade:** só depois de o servidor gravar (`submitHealthDataConsent`). Falha não envia.
- Nenhum valor de corpo, meta, idade ou sexo nas propriedades. O filtro do catálogo descarta qualquer outra propriedade (teste no shared).
- No log, nenhum valor de saúde.

---

## 6. Onboarding no servidor (decisões 9 e 10)

**Estados:**
- conta nova (e-mail, Google, Apple) nasce com `onboardingCompletedAt: null`, ou seja, `pending`;
- o PATCH final grava a data (`completingOnboarding: true`, idempotente) junto com `planFollowing`;
- `completingBodyOnboarding` e `goal` (builds antigos, inclusive no "Pular por agora") também concluem uma conta `pending`;
- campo **ausente** (conta antiga) = `unknown`.

**Como o app decide** (`onboardingDecision.ts`, antes de sair do splash, no login, registro, Google, Apple e restauração):

| Servidor | Marca do aparelho | Vai para |
|---|---|---|
| `completed` | — | App (grava a marca) |
| `pending` | "concluído" | App + PATCH `completingOnboarding` (migração) |
| `pending` | ausente ou "pendente" | Onboarding |
| `unknown` | "concluído" | App + PATCH `completingOnboarding` (migração preguiçosa) |
| `unknown` | "pendente" | Onboarding |
| `unknown` | nenhuma | App (nunca prende) |
| Sem resposta (offline) | — | Segue o cache. Nunca vai para o onboarding por falta de resposta |

**Migração de contas antigas, em três camadas:**
1. **Servidor, na leitura:** campo ausente + `hasRealBodyProfile` → grava a data.
2. **App:** a marca local manda o PATCH.
3. **Script idempotente** `apps/api/scripts/backfill-onboarding-completed.ts`:
   - dry-run por padrão;
   - `--apply` para gravar;
   - o relatório traz só contagens;
   - marca contas com o campo ausente, ou com `null` mas com atividade (blends, registros ou corpo real).
   - **O Gabriel roda:** primeiro o dry-run, depois o apply, no Atlas `test` e só depois em produção.

**Fluxo novo:**
- Ordem: Modelo → Objetivo → **Plano alimentar** → Dieta → **Consentimento** → Corpo → Metas. Depois vem "Montando seu plano", fora do indicador.
- Os passos saem de `navigation/onboardingSteps.ts`, sem número solto.
- **"Você segue um plano alimentar?" logo depois do Objetivo:** é sobre o uso do app (como o objetivo), não depende do corpo nem do consentimento, e a resposta decide o card do fim.
- **Recusa do consentimento:** pula o passo do Corpo pelo mesmo caminho do "Pular por agora".
- **Tela final:** quem respondeu "Da nutricionista" ou "O meu próprio" vê o card "Cadastrar minha dieta agora" / "Depois". "Cadastrar" abre a Minha dieta assim que a Home monta. Com "Da nutricionista", o autor da dieta já vem como nutricionista.

---

## 7. Aderência preparada (Tarefa 7)

`packages/shared/src/diet/dietAdherence.ts`:

- **`isDietMealAdherenceMark(log)`:** só conta `source: 'diet_plan'` com `dietMealId` e um status conhecido. Nunca compara totais:
  - a cópia vinculada grava a versão do destino com os valores da origem;
  - os macros da dieta são os de hoje.
  - `copy`/`deviated` sem vínculo não contam.
- **`dietMarkInstant(log)`:** `clientMarkedAt`, senão `createdAt`.
  - A cópia vinculada não tem `clientMarkedAt`.
  - O app não recebe esse campo, então lá vale o `createdAt`.
- **Comentado para o bloco 4:**
  - `on_time` = true em refeição **sem horário** infla a pontualidade: contar só refeições com horário;
  - uma marcação órfã (refeição que saiu da versão) deve ser cruzada com as refeições da versão do dia.

---

## 8. Nada hardcoded (decisão 11)

**Constantes novas** em `packages/shared/src/targets/targetConstants.ts`:
- pisos;
- `MAX_WEEKLY_WEIGHT_LOSS_PERCENT`, `KCAL_PER_KG_BODY_WEIGHT_CHANGE` (o 7.700 local da API saiu), `DAYS_PER_WEEK`, `PERCENT_BASE`;
- `ADULT_AGE_YEARS`, `MINOR_DEFICIT_TOLERANCE_PERCENT`;
- metas padrão e idade do placeholder;
- versão e status do consentimento;
- listas `TARGET_MODES`, `DIET_TARGETS_BASIS`, `PLAN_FOLLOWING_ANSWERS`, `ONBOARDING_STATUSES`;
- códigos de aviso e de erro.

**Limpeza em `dailyTargets.utils.ts`:** saíram os 0,3/9/4 soltos. Entraram `DEFAULT_FAT_CALORIE_SHARE` e `KCAL_PER_GRAM_*`, com o mesmo resultado.

**Guarda nova** `packages/shared/src/targets/targetConstants.guard.test.ts`. Ela:
- fixa os valores;
- procura cópias (piso perto de floor/piso, 7.700, 18 perto de age/minor/adult, versão do consentimento, listas redeclaradas) na API, nos scripts, no app e no shared;
- aplica a lista `N34` de arquivos novos com estas regras:
  - nada de `.max/.min/.default` com número ≥ 2;
  - nada de constante MAX/MIN/LIMIT local com número;
  - nada de `borderRadius/size/fontSize` com número literal em `.tsx`.

A lista `N34` entra assim:
- os arquivos do shared são obrigatórios;
- os da API e do app entram se existirem ou se o nome bater (targets/consent/healthData/planFollowing/targetMode), além de `NutritionGoalsScreen`, `dailyTarget.service` e `nutritionGoals.utils`.

Textos em i18n (en e pt-BR), com namespaces `targets.*`, `consent.*` e `onboardingPlan.*`. Tela clara e escura pelos tokens.

---

## 9. Mudanças de comportamento (intencionais)

1. **Meta de calorias batida:**
   - Dia com consumo abaixo do piso **não conta**: sem XP, missão nem comemoração, e fora do relatório.
   - Afeta metas antigas abaixo do piso, inclusive a faixa de 90–100% do WeightLoss.
   - Dois testes antigos usavam metas de 100 e 300 kcal e foram ajustados.
2. **Sugestão automática:**
   - Nunca fica abaixo do piso do sexo: homem com 1.200 passa a 1.500 no próximo recálculo.
   - O déficit do 'lose' fica limitado a 1% do peso por semana. Um peso abaixo de ~45 kg tinha −500 kcal, que passava de 1%.
3. **Metas declaradas da dieta:** deixaram de ser "as 4 ou nenhuma" (D12 do N3.2). Basta informar as kcal.
4. **Anel de calorias da Home:** segue o servidor (`calorieGoal.hit`).

---

## 10. Riscos e pendências

| Ponto | Situação |
|---|---|
| Dia antigo sem `calorieFloor` | Dias gravados antes do CP usam o piso pelo sexo **atual**. Trocar o sexo muda o "batido" deles. Corrigir exigiria um backfill. |
| Âncora | Protege o passado só a partir da 1ª troca. Conta antiga **sem nenhuma** linha de meta (anterior ao N1.1) e que nunca troca continua lendo a meta atual para o passado (como antes). |
| Fuso (A9) | "Hoje" é o fuso da **conta**. O app sincroniza o fuso antes de salvar metas, mas outras gravações (PUT da dieta) não. |
| Build antigo, modo dieta/manual | O cache persistido do dia é validado com o enum antigo `['user_profile']` e é descartado. Só perde o cache offline; não trava. |
| Build antigo × meta manual | Um build antigo que editar a meta pelo PATCH muda as metas do BLENDi (modo app), não as do modo manual. |
| Tipos de dia ao expirar o Pro | O dia futuro **já gravado** só é refeito na próxima mudança ou no 1º registro do dia (o webhook não reconfere). |
| PostHog | **Resolvido** (ajuste pós-revisão): telas e os 2 eventos no catálogo e enviados pelo app (seção 5). Ainda falta criar no PostHog o funil e os painéis que usam esses eventos. |
| Onboarding: recusa sem confirmação | No passo do onboarding, "Não aceitar" segue sem aviso (de propósito: lá ainda não há corpo gravado no servidor e o rascunho é só do aparelho). A confirmação vale no portão e na Privacidade, onde a recusa apaga dados gravados. |
| Arquivo solto `apps/api/p2.tmp` | Apagado (lista de caminhos de teste criada por engano, sem rastreamento no git). |
| "Cadastrar minha dieta agora" | A intenção fica só em memória: se o app fechar antes da Home, a pessoa abre a Minha dieta pelo Diário. |
| Consentimento: invalidação | Responder invalida todas as queries (simples e raro). |
| Missão concluída | Nunca volta atrás (como antes): o XP da missão pode ficar mesmo se o dia cair abaixo do piso depois. |
| Histórico × XP | O histórico soma todos os registros e o XP só os elegíveis (diferença que já existia). |
| Refeições opcionais | Não existem. Uma "ceia se tiver fome" entra na soma calculada. |
| Script de backfill | **Rodado em 18/12/2026 no Atlas `test`** (conferência antes: 1 linha `MONGODB_URI` ativa, sem nome de banco). **Dry-run:** scanned 8, scannedPending 0, activeByBlend 3, activeByBody 1, activeByFoodLog 0, inactiveLeftUnknown 4, toMark 4. **`--apply`:** mesmas contagens, written 4, failed 0. **Conferência:** novo dry-run com scanned 4, toMark 0 (só as 4 inativas, que continuam `unknown`). Leitura de `users` (8 contas): com data **0 → 4**, null 0 → 0, campo ausente 8 → 4. |
| Conferência visual | Claro/escuro, leitor de tela e en/pt-BR foram verificados por testes e tokens, não no aparelho. |

---

## 11. Testes novos

| Workspace | Arquivos |
|---|---|
| shared | `targets/targetRules.test.ts` (piso, menor, 1%/semana, parciais, teto, tipo de dia, `resolveTargetsForDay` em todos os modos), `targets/targetConstants.guard.test.ts`, `diet/dietAdherence.cpN34.test.ts`, `schemas/targets.cpN34.test.ts`, mais `dietMath.test.ts` (`mealsComplete`) e `logRedaction` ajustados |
| API | `controllers/targets.cpN34.test.ts` (troca de modo, âncora, futuro por tipo, piso 409/200, menor 400, dieta indisponível, PUT/DELETE da dieta, PATCH de alimento, aviso + ack, Pro × grátis, herança por schedule, XP abaixo do piso, consentimento, onboarding, contrato, log), `services/targetRules.cpN34.test.ts` (1%/semana, piso da sugestão, `calorieGoalFor`, backfill), mais os ajustes dos testes antigos |
| app | Tela Metas nos 3 modos (`NutritionGoalsScreen.targets.cpN34.test.tsx`), modelo de metas, anel, aviso único, gráfico do histórico, decisão do onboarding, auth.store, plano + consentimento no onboarding, Macros, card final, consentimento (portão com confirmação do "Não aceitar", Privacidade e envio do `health_data_consent_answered`), `onboarding_diet_answer` no "Continuar", `auth.service`. No shared, `analytics/events.test.ts` cobre os eventos e telas novos. |

---

## 12. Verificação

Rodada pelo orquestrador depois dos 3 ajustes pós-revisão (confirmação no portão, PostHog, `p2.tmp` apagado).

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared build + shared, api, mobile) | ok |
| `pnpm lint` (3 workspaces, mobile com `--max-warnings 0`) | ok, sem avisos |
| shared | 487 / 487 (antes do CP: 413; antes dos ajustes: 486) |
| api | 2286 / 2286 (antes do CP: 2243) |
| mobile | 2161 / 2161, 170 suítes (antes do CP: 2009 / 155; antes dos ajustes: 2158) |

Nos ajustes, um teste antigo (`navigation/onboardingRoutes.test.ts`) ainda dizia que as duas telas novas ficavam fora do `TRACKED_SCREEN_NAMES`. Ele passou a exigir todas as rotas do onboarding.

**Revisão independente: os 6 achados confirmados foram corrigidos.**

| Achado | Correção |
|---|---|
| Conta de build antigo presa em `pending` | O `goal` no PATCH conclui o onboarding. O app abre e migra quando o servidor diz `pending` mas o aparelho diz concluído. O backfill inclui `null` com atividade. |
| Âncora valia só para ontem | Dia passado sem linha anterior usa a linha mais antiga antes de hoje, e o registro retroativo congela essa mesma. Sem nenhuma linha, usa o tipo do próprio dia. |
| Portão do consentimento seguia a rede o tempo todo | Decisão uma vez por sessão. Nunca desmonta o AppFlow. Não pisca na abertura offline. |
| Chave crua do 400 de menor | Chaves de erro novas em en e pt-BR para todos os `TARGETS_ERROR_CODES`, com teste. No onboarding, explicação + "Voltar ao objetivo". |
| Confirmação do piso só no aparelho (modo app) | `PUT {mode:'app', confirmFloor:true}` depois do PATCH. |
| PUT só validava o tipo de dia de hoje | Valida todos os tipos de dia (Pro). O 409 traz o menor valor. A confirmação vale para todos. |

**Suíte instável:** a tela Metas levava ~2 s por teste e estourava o limite de 5 s com a suíte inteira em paralelo. A causa era o `waitFor(() => expect(...).toBeNull())`: o pretty-format formatava a árvore da tela a cada tentativa e travava o event loop. Depois da correção: 63–181 ms por teste, 46 s → 3 s, e duas rodadas completas sem falha. Dois arquivos antigos (`DietMealEditorMarks.cpN33`, `dietPlanScreens.cpN32`) têm o mesmo padrão e ficam anotados.

---

## 13. Roteiro de teste no aparelho: BLOCO 3 INTEIRO (N3.1 a N3.4)

Para fazer de uma vez, sem repetir passos. Use a API local apontando para o Atlas `test`, nunca produção.

**Preparação:**
- Duas contas:
  - **A (Pro)**, existente, com onboarding já feito antes deste CP;
  - **B (grátis)**, criada no passo 1.
- A dieta real da nutricionista em mãos.
- A conta A abre primeiro **com** internet.

**1. Onboarding numa conta nova (B, N3.4)**
1. Cadastre a conta B.
2. Confira a ordem: Modelo → Objetivo (escolha **Emagrecer**) → "Você segue um plano alimentar?" (**Da nutricionista**) → Dieta → **Consentimento**.
3. No consentimento, toque **Não aceitar**:
   - a tela explica o que deixa de funcionar;
   - o passo do Corpo é pulado.
4. Conclua e confira o card **"Cadastrar minha dieta agora"**. Toque **Depois**: vai para a Home.
5. Feche o app no meio da animação final numa 2ª conta de teste. Ao reabrir, ela **não** volta ao onboarding (a conclusão foi gravada no salvamento final).
6. Instale o app em outro aparelho (ou apague os dados) e entre com B: vai direto para a Home.
7. Em Perfil → Privacidade, troque para **Aceitar**. Em Perfil → Metas, os 3 modos aparecem.

**2. Conta existente (A)**
1. Abra o app: aparece **uma** tela de consentimento antes da Home.
   - Toque **Não aceitar**: abre o aviso de confirmação. Toque **Cancelar**: continua na tela e nada muda.
   - Toque **Aceitar**.
2. Feche e reabra: não aparece de novo.
3. Abra uma vez sem internet: a tela não aparece e o app abre normal.

**3. Dieta real nos 3 formatos (N3.1/N3.2, conta A)**
1. Diário → Listas → Minha dieta → **Só metas diárias**:
   - informe **só as kcal** da nutricionista;
   - P/C/G aparecem como "calculado";
   - salve.
2. Edite e troque para **Montar refeições**:
   - cadastre 3–4 refeições reais;
   - uma por **totais** (formato 2);
   - uma por **alimentos** (Meus alimentos: crie 2–3, incluindo um por 100 ml com densidade e um por unidade);
   - uma com opções **A/B/C** e a estrela "Usar na meta" na B.
3. Tipos de dia: crie **Treino** (seg/qua/sex) e **Descanso** (o resto), com refeições diferentes em cada. Deixe **uma refeição vazia** no Descanso.
4. Salve. Confira o total do dia por tipo, as metas ao lado com a diferença % e o "Ativa desde hoje".

**4. Marcar a semana (N3.3, conta A)**
1. No card **Hoje** da Home:
   - toque para marcar uma refeição;
   - segure para escolher **½**;
   - marque **Comi diferente** em outra;
   - marque **Pulei** numa terceira.
2. No Diário, confira o "planejado" com as marcações e use o **Desfazer**.
3. **Offline (modo avião):** marque uma refeição. Volte a ficar online e veja chegar sem duplicar.
4. Copie o dia para amanhã. "Igual a ontem?" amanhã.
5. **Meus alimentos e Refeições salvas pelo "+":** registre de cada um.

**5. Metas pela dieta (N3.4, conta A)**
1. Perfil → Metas → **Seguir minha dieta**:
   - confira "Totais da nutricionista" × "Soma calculada" com os dois valores e a diferença %;
   - confira o aviso de **dieta incompleta** no Descanso (refeição vazia).
2. Escolha **Totais da nutricionista** e salve:
   - aparece "vale a partir de hoje; os dias passados não mudam";
   - a Home, o Diário e o card Hoje mostram a meta nova;
   - o Histórico **de ontem** não muda.
3. Troque para **Soma calculada**:
   - num dia de Treino vale a soma;
   - no Descanso (incompleta) vale a declarada, com aviso.
4. Preencha a refeição vazia do Descanso e salve a dieta: a meta do Descanso passa a ser a soma.
5. Edite um alimento de Meus alimentos usado na dieta: a meta de hoje acompanha e a de ontem não muda.
6. Menu ⋯ → **Desativar dieta**:
   - a Home mostra **uma vez** "dieta desativada, voltamos para a meta calculada";
   - Metas está em "O BLENDi calcula".
7. Recadastre a dieta (o autor nutricionista vem preenchido).

**6. Piso (N3.4)**
1. Modo **Definir manualmente**:
   - kcal **1.100** (conta com sexo feminino; ou 1.400 com sexo masculino);
   - aviso âmbar "consulte um profissional";
   - ao salvar, a confirmação "Sua meta está abaixo de X kcal… Quer manter?";
   - **Revisar** não salva, **Manter** salva.
2. Deixe P, C e G vazios num teste e confira que as kcal são calculadas. Ponha valores que não batem e veja o aviso de mismatch.
3. Registre ~1.000 kcal no dia:
   - o anel **não** fica verde;
   - sem XP nem missão de calorias;
   - no Histórico o dia não conta como batido.
4. Com a dieta de **nutricionista** abaixo do piso: só o aviso, **sem** pedir confirmação.

**7. Menor (N3.4)**
1. Numa conta de teste, informe a data de nascimento de **16 anos** e o objetivo Emagrecer: aparece a explicação e não salva.
2. Modo manual com déficit: bloqueado com explicação.
3. Modo dieta com autor **nutricionista** e déficit: salva com aviso.
4. Troque a data para **18 anos hoje**: deixa de bloquear.

**8. Grátis × Pro**
1. Na conta B (grátis), com dieta de tipos de dia:
   - em Metas → Seguir minha dieta, só uma meta;
   - cadeado nos tipos;
   - tocar abre o paywall.
2. No card Hoje, a opção B está com cadeado (N3.3).
3. Cota: Meus alimentos "N de 50"; Refeições salvas "N de 5".
4. Na conta A (Pro): a lista por tipo de dia (Todos os dias, Treino, Descanso) aparece. Na segunda vale o Treino; no sábado, o Descanso.

**9. Offline e outros**
1. Sem internet, em Metas: o modo não troca (mensagem). A Home mostra a última meta.
2. Mude o fuso do aparelho e salve uma meta: o fuso é sincronizado antes.
3. Logout e login na outra conta: nada vaza (onboarding, consentimento, aviso).
4. Excluir a conta de teste: tudo sai, inclusive o rascunho local.

**10. Script (só quando autorizado)**
- `backfill-onboarding-completed`: primeiro o dry-run no Atlas `test`, conferir as contagens e só então `--apply`.
