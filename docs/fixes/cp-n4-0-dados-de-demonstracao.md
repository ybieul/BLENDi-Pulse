# CP-N4.0 — Dados de demonstração: 90 dias realistas numa conta de teste, com cópia de segurança e limpeza (sem nada hardcoded)

Data: 22/12/2026 · Base: `c1191ae` · Status: implementado, **não commitado**.

Fora do CP: nenhuma biblioteca nova; `eas.json` intocado; telas e contrato da API sem mudança; **o script não foi rodado contra banco nenhum** (nem dry-run); nada do `.env` impresso. Assinatura, consentimento, onboarding e tutorial da conta não são tocados.

---

## 1. Comandos

Na pasta `apps/api`, sempre o dry-run primeiro:

```bash
npx tsx scripts/seed-demo-data.ts --email=<email>                  # dry-run: só contagens
npx tsx scripts/seed-demo-data.ts --email=<email> --apply          # backup + apaga + cria
npx tsx scripts/seed-demo-data.ts --email=<email> --clean          # dry-run da limpeza
npx tsx scripts/seed-demo-data.ts --email=<email> --clean --apply  # apaga só o que o seed criou
```

- **Recusas (nada é feito):** sem `--email`; `--email` sem valor ou repetido; argumento desconhecido; `--dry-run` junto com `--apply`; e-mail inválido; nenhuma conta; **mais de uma** conta com o e-mail; conta sem fuso válido. O e-mail é normalizado como no login (`loginSchema`: espaços e maiúsculas).
- **O que aparece no terminal:** `banco: <nome>` (só o nome, nunca o endereço), o plano (pro/free), contagens por coleção, o período, as ações por tipo, o progresso (`dia 10/90`) e o caminho do backup. Nunca o e-mail, ids, variáveis de ambiente ou dado de saúde. Erros inesperados saem só com o nome e o código (`ValidationError`, `MongoServerError (11000)`), porque a mensagem do Mongo pode trazer valores.
- **Segurança no processo do script** (`scripts/demoSeedSafety.ts`, importado primeiro): PostHog desligado (`POSTHOG_API_KEY` vazia antes do `env.ts`) e `fetch` bloqueado, então o push de "subiu de nível" do Expo falha em silêncio.
- **Parser:** `parseScriptArgs` ganhou um terceiro parâmetro opcional `valued` para `--nome=valor`. Os scripts antigos chamam com 1 ou 2 parâmetros e continuam iguais (há teste). Num argumento desconhecido `--x=y`, a mensagem mostra só `--x`.

## 2. Backup e restauração

- **Onde:** `apps/api/.demo-backups/<data ISO>-<8 hex do sha256 do userId>.json`. A pasta tem modo `700`, o arquivo `600`, é aberto com `wx` (nunca sobrescreve) e está no `.gitignore` (`apps/api/.demo-backups/`). **O arquivo tem dados de saúde:** não commitar nem mandar por chat.
- **Quando:** antes de qualquer `deleteMany`. Se a gravação falhar, o script para **sem apagar nada** (há teste).
- **Formato:** EJSON canônico do Mongo (`relaxed: false`), com `kind`, `format`, `createdAt`, `database`, `userId`, os documentos das 12 coleções e os campos do User listados na seção 3. ObjectId, Date e o tipo dos números voltam como estavam.
- **Restaurar** (manual, quando você pedir; não há script, de propósito):
  1. Rode `--clean --apply` para tirar os dados do seed.
  2. Num `tsx` com a conexão do mesmo banco, rode: `const backup = parseBackup(readFileSync(caminho, 'utf8'))` (de `src/services/demoSeed/accountData.ts`); para cada `[nome, docs]` de `backup.collections` com `docs.length > 0`, `db.collection(nome).insertMany(docs)`; depois `db.collection('users').updateOne({ _id: backup.userId }, { $set: backup.userFields })`.
  3. Confira `backup.database` antes: o backup só volta para o banco de onde saiu.
  - Os XPLog e DailyMission restaurados voltam com o `createdAt` original, então o TTL de 90 dias continua contando de quando foram criados.

## 3. O que é apagado e o que fica

**Apagado da conta alvo (filtro sempre `userId` da conta, como ObjectId ou texto) e recriado pelo cenário:**

| Coleção | Por quê |
|---|---|
| `food_logs` | registros do diário (dieta, rápidos, blends, alimentos, refeições salvas) |
| `hydration_logs` | água |
| `supplement_logs` | suplementos tomados |
| `blend_logs` | blends |
| `daily_targets` | meta gravada de cada dia |
| `activity_days` | dias ativos do streak |
| `xp_logs` | XP de metas, blends e missões |
| `daily_missions` | missões do dia |
| `weekly_reports` | relatórios semanais |
| `user_foods` | Meus alimentos |
| `saved_meals` | refeições salvas |
| `diet_plans` | dieta (todas as versões) |

**Campos do User:** `totalXP`, `blendCount` e `longestStreak` vão a 0; `supplementStack` fica vazio; `lastLevelUp` e `targetNotice` saem; `targetMode` volta ao padrão só se apontava para a dieta. `currentStreak` e `lastStreakDate` são recalculados pelo ponto único de efeitos (`onDayChanged`), como a guarda do streak exige. `streakRevision`, `manualTargets`, `floorConfirmedAt` e `floorConfirmedFor` entram no backup mas não mudam.

**Nunca tocados:** conta e perfil (nome, e-mail, corpo, metas do perfil), assinatura (`isPro` e RevenueCat), consentimento de dados de saúde, onboarding, tutorial, favoritos, listas de compras, conversas do Pulse AI, fotos, AiUsage, UsageCounter e NotificationLog.

## 4. O cenário

Fonte única: `src/services/demoSeed/scenario.ts` (números e ids) e `scenarioTexts.ts` (todos os textos em pt-BR). O gerador `generateScenario.ts` é uma **função pura**: semente + hoje + fuso + agora → lista de ações com instante, data local e `clientRequestId` determinístico. As horas usam o fuso da conta, com correção de horário de verão. Ações de hoje depois de "agora" ficam de fora, e nenhuma cai fora do período.

**Dieta (da nutricionista, "montar refeições"):** Café da manhã 07:30, Almoço 12:30, Lanche da tarde 16:00 e Jantar 20:00. Café e almoço têm opções A/B. Os itens são por alimento, em 100 g, 100 ml e unidade (Meus alimentos criados pelo cenário). O lanche é **por totais**. Tipos de dia: **Treino** (seg/qua/sex) e **Descanso** (o tipo padrão `all_days`). **v1** vale desde o primeiro dia e **v2** há 30 dias: muda o jantar e as metas. Modo de meta "Seguir minha dieta", com base nos totais da nutricionista.

| Versão | Treino (kcal/P/C/G) | Descanso (kcal/P/C/G) |
|---|---|---|
| v1 (há 89 dias) | 2400 / 170 / 280 / 70 | 2100 / 160 / 230 / 65 |
| v2 (há 30 dias) | 2300 / 175 / 260 / 68 | 2000 / 165 / 215 / 62 |

**Proporções** (parâmetros e o resultado com hoje = 21/12/2026, fuso São Paulo, agora 21:00):

| O quê | Parâmetro | Resultado no exemplo |
|---|---|---|
| Dias | 90 até hoje | 23/09 → 21/12 |
| Dias sem registro (o streak quebra uma vez) | há 52 e 51 dias | 2 |
| Dias fracos (só água) | 4 | 4 |
| Dias abaixo do piso (só ½ café + ¾ almoço) | 2 | 2 |
| Dias acima de 110% da meta (blend inteiro + pizza 22:15) | 6 | 6 |
| Dias com blend | ~1/3 dos dias com registro | 27 |
| Marcações | — | 336 |
| Comi inteiro (A) | 72% (30% delas viram B onde há B) | 202 A + 26 B |
| ¼ ½ ¾ | 12% | 16 / 15 / 15 |
| Comi diferente | 7% | 26 |
| Pulei | 9% | 36 |
| Opção B | 30% no café e no almoço | 30 (café e almoço) |
| Registro rápido / refeição salva / alimento meu | 20% / 10% / 12% dos dias normais | 17 / 8 / 5 |
| Água | 1,4–3 L por dia, copos de 200–500 ml, 07:00–22:00 | 656 registros |
| Suplementos | Creatina (90%), Whey só no treino (85%), Vitamina D há 12 dias (85%) | 118 |
| Relatórios semanais | toda segunda às 9h, para a semana anterior | 13 |
| Horário da marcação | ±25 min; fim de semana +60 min | — |

## 5. Como é aplicado

`applyScenario.ts` aplica cada ação **pelos serviços reais**, com o `now` simulado: `markDietMeal`, `createManualFoodLog`, `createUserFoodLog`, `logSavedMeal`, `createHydrationLog`, `createBlendWithFoodLog` (com as mesmas checagens do controller: janela, capacidade, elegibilidade do streak), check do suplemento, `putDietPlan`, `putTargets`. A entrada passa antes pelos schemas do shared. Depois de cada ação rodam os mesmos efeitos do app (`onDayChanged`, `ensureDailyTarget`, XP do blend). O relatório da segunda é gerado por `storeWeeklyReport`, extraído do job (`notifications.jobs.ts`) sem mudar o comportamento dele.

O que o código real faria com o relógio de verdade foi tratado assim:
- **`createdAt` dos registros** recebe o instante simulado direto no driver (`stampDocument`), para o Diário mostrar a hora e a ordem certas. O XPLog e o DailyMission não recebem: têm TTL de 90 dias pelo `createdAt`, e um `createdAt` antigo faria o Mongo apagá-los logo.
- **Missões:** `updateMissionProgress` usa o relógio real e sorteia missões. Por isso o `DayChange` ganhou a opção `missions?: boolean` (padrão: igual a antes). O seed desliga as missões nos dias passados; só hoje marca missão.
- **`lastLevelUp.awardedAt`:** quando o nível sobe num dia simulado, recebe o instante da última ação daquele dia.

**Manifesto:** coleção `demo_seed_manifests`, gravada pelo driver e **sem modelo Mongoose**. Ele não é modelo porque o teste da exclusão de conta exige que todo modelo com `userId` seja apagado junto, e os modelos do app não ganham campo de demo. Guarda o userId, o período, a versão do cenário, os `_id` criados por coleção, os `supplementId` postos no stack, os blends criados e `complete`. Ele é gravado sempre, mesmo se o cenário parar no meio (`complete: false`, e o terminal manda rodar `--clean --apply`).

**`--clean`:** lê os manifestos da conta. No dry-run, só conta quantos documentos deles ainda existem. No `--apply`: tira o XP de cada XPLog do manifesto pelo `revokeXP` (o `totalXP` cai junto); apaga **só os `_id` do manifesto** (sempre com o userId no filtro); tira do stack os suplementos do seed; desconta os blends do `blendCount`; volta o modo de meta ao padrão se não sobrou dieta; reconfere cada dia do período por `onDayChanged`; refaz a meta de hoje (`recordTargetChange`); recalcula o maior streak e baixa o nível avisado se passou do atual; por fim, apaga o manifesto. Rodar de novo não muda nada. **Não restaura o backup** (isso é a seção 2).

## 6. Decisões

| # | Ponto | Decisão |
|---|---|---|
| D1 | Conta grátis | Funciona, com adaptações: o grátis não marca a opção B, então ela vira A; os relatórios não são gerados, porque o job só gera para Pro; tipos de dia só valem no Pro, então todos os dias usam `all_days`. O dry-run mostra o plano, e o resultado conta as adaptações. **Para a demo completa, use uma conta Pro.** |
| D2 | Histórico do stack | Não existe histórico de quando um suplemento entrou no stack: o stack é um só e vale agora. A Vitamina D entra no stack no dia simulado de 12 dias atrás, e os checks antes disso só usam Creatina e Whey. **Para o N4.3:** se a tela de suplementos for mostrar histórico, falta guardar o `addedAt` de cada item. |
| D3 | Missões no passado | As DailyMission dos dias passados não existem, porque as missões são sorteadas com o relógio real. Os relatórios das semanas passadas saem com `missionsCompleted: 0`; só hoje tem missão. |
| D4 | Manifesto fora dos modelos | Seção 5. |
| D5 | Seed repetido | Um novo `--apply` faz um backup novo (do estado com o seed), apaga tudo e o manifesto antigo, e recria. Fica sempre um manifesto só. |
| D6 | Mudança de código fora do script | Na primeira entrega, só três (as da conferência prévia estão na seção 8): `missions` opcional no `DayChange`/`syncDayGoals` (padrão inalterado); `storeWeeklyReport` extraído do job, com as constantes de horário em `jobs/weeklyReportSchedule.ts`; e o `parseScriptArgs` com `valued`. Rotas, controllers e schemas do shared não mudaram. |

## 7. Riscos

- **Registro do app durante o seed:** o manifesto pega tudo da conta depois do seed. Se alguém registrar algo no app enquanto o script roda, esse registro entra no manifesto e sai no `--clean`. Não use a conta durante o seed. Um registro feito **depois** fica de fora (há teste).
- **Âncora da meta:** a troca de modo grava um DailyTarget no dia anterior ao período (a âncora do passado). Ele está no manifesto e sai no `--clean`.
- **Exclusão de conta:** o manifesto não é apagado pela exclusão de conta, porque não é modelo. Ele só tem ids. Rode `--clean` antes de excluir uma conta de demo, ou apague o manifesto à mão.
- **Conferência prévia (corrigido depois da primeira revisão):** antes, o script só descobria que o `putTargets` recusaria (consentimento, menor, piso, teto) depois de já ter apagado a conta. Agora `src/services/demoSeed/preflight.ts` roda **no dry-run e no `--apply`, antes do backup e de qualquer apagamento**. Para cada versão da dieta do cenário, no instante em que o cenário a grava, ela:
  1. monta a dieta com `buildDietPlanContent` (extraído do `putDietPlan`: valida os itens como o PUT /diet-plan);
  2. prepara a dieta para as metas com `loadDietForTargets` (os alimentos do cenário entram com ids provisórios);
  3. roda `checkTargetsChange`, extraído do `putTargets`, que continua chamando a mesma função. São as regras do PUT /users/me/targets: consentimento recusado, dieta indisponível ou acima do teto, menor com déficit e piso sem confirmação. O resolvedor de metas aceita uma dieta "de fora" (`createTargetResolver(user, now, { dietFor })`); sem a opção, lê a gravada, como antes.

  O seed também exige o consentimento **dado** na versão atual (`isHealthDataConsentRequired`). O fuso já era conferido antes. A recusa sai só com o código (ex.: `Conferência prévia recusou: consent/health-data-declined. Nada foi apagado nem gravado.`), sem meta, piso, idade nem dado da conta. Pelas regras do shared, com a dieta **da nutricionista** (a do cenário) o piso e o menor só avisam, sem bloquear. O teto já é barrado pelo schema da dieta, que usa as mesmas faixas, e sai como `demoSeed/diet-invalid`.
- **Parada no meio:** com a conferência prévia, uma recusa do `putTargets` no meio só acontece se a conta mudar entre a conferência e a gravação (por exemplo, o consentimento recusado nesse intervalo). Se acontecer, o backup e o manifesto parcial existem: rode `--clean --apply` e restaure, se quiser.
- **Transações:** os serviços usam `runInTransaction`. O Atlas (replica set) aceita; um Mongo local sem replica set não.
- **Tempo:** são cerca de 1.200 ações, cada uma com os efeitos do dia. Contra o Atlas, a execução de 22/12 levou cerca de 1 min por dia simulado (mais de uma hora no total).
- **Dias abaixo do piso:** o XP de calorias não sai nesses dias (regra do piso), e o relatório conta igual (há teste).

## 8. Testes e verificação

Novos:
- `src/services/demoSeed.cpN40.test.ts` (28 testes na primeira entrega). **Parser:** combinações, recusas, valor nunca repetido na mensagem, scripts antigos iguais. **Cenário puro:** determinismo; 90 dias; nenhuma ação fora do período ou no futuro; dia local certo (inclusive no horário de verão de Nova York); categorias; blends em ~1/3 dos dias; água; treino, v2 e Vitamina D; variedade de marcações; fim de semana mais tarde; relatórios; `clientRequestId` único. **Orquestração com banco falso:** recusas sem gravar; e-mail normalizado; fuso inválido; dry-run sem escrita e sem e-mail ou id no relatório; backup antes de apagar e restaurável; outra conta e coleções de fora intactas; backup falhou, então nada apagado; parada no meio com manifesto parcial; `--clean` só do manifesto, idempotente e sem restaurar o backup; seed repetido.
- `src/services/demoSeedApply.cpN40.test.ts` (9 testes): os 90 dias **pelos serviços reais** sobre os fakes em memória. Soma dos FoodLog do dia == `getDay` == `getHistory` em todos os dias. Meta batida (calorias e proteína) igual no XP e nos 13 relatórios. `totalXP` == soma dos XPLog. ≥ 2 dias abaixo do piso e ≥ 2 acima de 110%. Água 1,4–3 L. Lacunas do streak == os 2 dias vazios, e o streak atual conta do dia seguinte até hoje. Nada com o relógio real. Missões só hoje.
- `src/services/demoSeedPreflight.cpN40.test.ts` (7 testes): a conferência prévia pelas regras **reais** do serviço sobre os fakes. Conta adulta com consentimento passa sem gravar nada. Consentimento recusado, ausente ou de versão antiga recusam. Piso: com a dieta da nutricionista passa; com a dieta própria, `targets/floor-confirmation-required`. Teto: recusa pelo schema. Menor: com a dieta da nutricionista passa; com a dieta própria e déficit, `targets/minor-deficit-blocked`. Conta que sumiu recusa. Em cada recusa: nenhum documento criado, a conta igual e a mensagem sem números nem dado da conta.
- No `demoSeed.cpN40.test.ts`, 2 testes a mais (30 no total): cada recusa prévia (5 códigos, no dry-run e no apply) não apaga nada, não grava backup nem manifesto; e a conferência roda antes do backup.
- Fakes de teste estendidos: `SupplementLogModel.findOne/create` e `$set` com caminho de ponto no User (`nutritionTestFakes.ts`).

Resultados (22/12/2026, primeira entrega): typecheck nos 3 workspaces limpo; lint limpo (e `eslint` nos dois scripts novos); shared 500/500; API 2326/2326; mobile 179 suítes, 2245/2245.

Resultados (22/12/2026, com a conferência prévia): typecheck nos 3 workspaces limpo; lint limpo (e nos scripts); API 2335/2335.

Mudanças de serviço desta correção (sem mudança de comportamento nem de contrato): `checkTargetsChange` e `loadTargetsUser` exportados de `targets.service.ts`; `buildDietPlanContent` e `dietPlanInputFoodIds` extraídos de `putDietPlan`; `createTargetResolver` com a opção `dietFor`; `loadDietForTargets` com alimentos opcionais.

## 9. Execução no banco (22/12/2026)

Banco **`test`**, conta pedida pelo Gabriel, plano **pro**, conferência prévia **passou**. Rodado na pasta `apps/api`.

1. **Dry-run:** a conta tinha `food_logs` 1, `hydration_logs` 5, `supplement_logs` 1, `blend_logs` 0, `daily_targets` 3, `activity_days` 2, `xp_logs` 2, `daily_missions` 2, `weekly_reports` 0, `user_foods` 6, `saved_meals` 0, `diet_plans` 1. Sem manifesto anterior. Período 24/09 → 22/12/2026. Ações previstas: 334 marcações, 20 registros rápidos, 8 refeições salvas, 11 alimentos meus, 27 blends, 654 águas, 119 suplementos, 13 relatórios, mais o setup, a v2 da dieta e a troca do stack.
2. **`--apply`** (backup às 16:05 UTC, em `apps/api/.demo-backups/2026-12-22T16-05-24-811Z-e96adf0f.json`; contra o Atlas, cerca de 1 min por dia simulado): apagou exatamente o que o dry-run contou e criou:

   | Coleção | Criados |
   |---|---|
   | `food_logs` | 400 (334 marcações + 20 rápidos + 8 refeições salvas + 11 alimentos + 27 blends) |
   | `hydration_logs` | 654 |
   | `supplement_logs` | 119 |
   | `blend_logs` | 27 |
   | `daily_targets` | 89 |
   | `activity_days` | 88 (90 dias − os 2 vazios) |
   | `xp_logs` | 159 |
   | `daily_missions` | 0 (ver abaixo) |
   | `weekly_reports` | 13 |
   | `user_foods` | 12 |
   | `saved_meals` | 1 |
   | `diet_plans` | 2 (v1 e v2) |

   `complete: true`, sem adaptações (B→A 0, relatórios pulados 0), 27 blends no `blendCount`, 3 suplementos no stack.
3. **`--clean` em dry-run:** 1 manifesto, e todos os documentos dele existem (mesmas contagens da tabela). A limpeza enxerga tudo. O `--clean --apply` **não** foi rodado.

**Missões = 0:** hoje (22/12), até a hora da execução (~13:05 em São Paulo), o cenário tinha só água, café da manhã, almoço e dois suplementos. Nenhuma meta do dia foi batida e não houve blend, então nenhuma missão foi marcada (nos dias passados, as missões ficam desligadas: D3). O app cria as missões de hoje ao abrir.

**Ao conferir no app:** as ações de hoje depois das ~13:05 (lanche, jantar, resto da água) não foram gravadas, porque o cenário não grava o futuro. O card Hoje mostra o lanche e o jantar a marcar.

## 10. Roteiro curto de conferência no app (depois do `--apply`)

1. **Hoje:** card com as 4 refeições da dieta v2 no horário; algumas já marcadas; streak desde o dia seguinte ao buraco de ~51 dias atrás.
2. **Diário → dia de treino × descanso:** metas diferentes; ontem com as horas das marcações (fim de semana mais tarde).
3. **Diário → Listas → Minha dieta:** Treino/Descanso, opções A/B no café e no almoço, lanche por totais; histórico de versões com a v2 há 30 dias (jantar diferente).
4. **Histórico (90 dias):** 2 dias vazios seguidos, 4 só com água, 2 bem abaixo da meta e alguns acima; os totais batem com o detalhe do dia.
5. **Meus alimentos e refeições salvas:** os alimentos da dieta e a refeição salva.
6. **Suplementos:** Creatina, Whey e Vitamina D; a Vitamina D só nos últimos 12 dias.
7. **Relatório semanal (Pro):** 13 semanas; a meta batida bate com o XP do dia.
8. **`--clean --apply`** e conferir que a conta volta vazia nesses lugares, com o perfil, a assinatura e o tutorial iguais.
