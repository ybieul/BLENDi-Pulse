# CP-N0.3 — Base comum: datas e "hoje" no shared, limites novos e versão do cache

**Data:** 07/12/2026 · **Base:** 49a6356 (CP-N0.1a) · **Sem commit**, como pedido

**Entrega**
- **Datas no shared:** `packages/shared/src/dates/` tem dia local, "hoje", janela de registro retroativo e semana. Só usa Intl nativo, as funções são puras e os testes cobrem 16 fusos, inclusive dias de 23 h, 23,5 h e 25 h.
- **API:** o `timezone.utils.ts` passou a usar o shared por dentro, só na validação do fuso. O comportamento ficou igual, travado por um teste de caracterização novo; a API não tinha nenhum teste dessas funções.
- **Limites:** as 15 constantes do contador estão no `planLimits.ts` e travadas no teste. Nenhuma está em uso.
- **Cache:** `CACHE_SCHEMA_VERSION = 1` vai como `buster`. Um teste-guarda e um teste de restauração real protegem a regra.
- **Achados fora do escopo (seção 8):** o streak zera por engano em São Paulo para blends entre 00:00 e 02:59 (reproduzido). Há mais 4 problemas de data e 1 de cache. Nada disso foi corrigido.

Nada muda para o usuário. A única exceção é o descarte único do cache no primeiro build (seção 6).

---

## 1. Verificação

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, api, mobile) | ✅ 3/3 |
| `pnpm lint` (shared, api, mobile) | ✅ 3/3, 0 avisos |
| Suíte do shared | ✅ 74/74 (+34) |
| Suíte da API | ✅ 1674/1674 (+7) |
| Suíte do mobile | ✅ 97 suítes, 1387/1387 (+5) |

Testes novos:
- `shared/src/dates/localDate.test.ts`: 34 casos. Inclui a propriedade em todos os dias de 2026 a 03/2028 × 16 fusos (~13 mil dias) e 4000 instantes aleatórios de 1990 a 2060.
- `api/src/utils/timezone.utils.test.ts`: 7 casos de caracterização. Passaram antes e depois da troca.
- `mobile/src/config/cacheSchemaVersion.test.ts`: 5 casos. A prova negativa foi feita: tirei uma chave do retrato e o teste falhou com a mensagem esperada.

Teste ajustado: `planLimits.test.ts`. Ele trava as constantes novas e o `DATE_RULES`, e confere cada constante nomeada contra o objeto.

Para o Jest local, um arquivo de teste que cria `QueryClient` precisa chamar `client.clear()` no fim. Sem isso, os temporizadores de `gcTime` seguram o processo aberto ("Jest did not exit"). O teste novo já faz isso.

---

## 2. Tarefa 1 — API das funções de data (`@blendi/shared`)

Convenção: **`LocalDate` é texto de calendário** (`'YYYY-MM-DD'`, string marcada). **`Date` é sempre um instante UTC.** O "agora" sempre entra por parâmetro.

| Função | Uso |
|---|---|
| `type LocalDate` | `const d: LocalDate = parseLocalDate('2026-12-07')` |
| `localDateSchema` (Zod) | `z.object({ localDate: localDateSchema })`: recusa 2026-02-31, 2026-13-01, `2026-1-5`, ISO com hora; aceita 29/02 só em ano bissexto. Mensagem: `errors.validation.invalid_option` (chave já existente; não criei texto novo) |
| `isLocalDate(v): v is LocalDate` | guarda de tipo para dado vindo de fora |
| `parseLocalDate(s): LocalDate` | valida e marca; lança `RangeError` |
| `toLocalDate(instant: Date, timeZone): LocalDate` | `toLocalDate(log.createdAt, user.timezone)` |
| `todayLocalDate(timeZone, now: Date): LocalDate` | no app: `todayLocalDate(getDeviceTimezone(), new Date())` |
| `addDays(date, n): LocalDate` | `addDays(today, -30)`, só calendário (sem horas) |
| `diffDays(from, to): number` | **`to − from`**: `diffDays('2026-12-07', '2026-12-08') === 1` |
| `localDateRange(from, to): LocalDate[]` | inclusivo; erro se `from > to` ou se passar de `LOCAL_DATE_RANGE_MAX_DAYS` (400) |
| `startOfLocalDayUtc(date, tz): Date` | `createdAt: { $gte: startOfLocalDayUtc(d, tz) }` |
| `endOfLocalDayUtcExclusive(date, tz): Date` | `createdAt: { $lt: endOfLocalDayUtcExclusive(d, tz) }`: é o início do dia seguinte; dias consecutivos se encostam sem buraco nem sobreposição |
| `weekStartLocalDate(date): LocalDate` | segunda-feira da semana (semana de segunda a domingo, a mesma do relatório) |
| `localHour(now: Date, tz): number` | 0–23 (nunca 24): `localHour(now, tz) < STREAK_GRACE_HOUR` |
| `isWithinBackdateWindow(date, tz, now): boolean` | `hoje−30 ≤ date ≤ hoje+1` no fuso; texto que não é LocalDate devolve `false` |
| `InvalidTimeZoneError` | `RangeError` com `code: 'timezone/invalid'` (o mesmo código da API) e `timeZone` |
| `isValidIanaTimezone` | agora também exportado pelo index (antes só os schemas usavam) |

Casos difíceis que `startOfLocalDayUtc` resolve:
- **Dia de 23 h e de 25 h.** Exemplos: NY 08/03 e 01/11; Auckland 27/09 e 05/04.
- **Meia-noite que não existe.** Fusos que trocam o relógio às 00:00, como Santiago e Havana: o dia começa à 01:00, no instante da troca.
- **Meia-noite repetida:** vale a primeira.
- **Horário de verão de 30 min:** Lord Howe, dia de 23,5 h.

Desempenho: o módulo guarda em cache, por fuso, o `Intl.DateTimeFormat` e a validação. Isso não muda nenhum resultado. Montar o formatador é caro, principalmente no Hermes, e essas funções vão rodar por linha em listas.

Compatibilidade com o app: o módulo usa as mesmas opções de `Intl.DateTimeFormat(...).formatToParts` que o app já usa em produção no Hermes (`historyRange.utils`, `useDateFormat`, `DailyRecipeCard`). Não há API nova de Intl.

## 3. Regra de "hoje"

1. **O app calcula o dia do registro** no fuso do aparelho, no momento em que o registro é feito: `todayLocalDate(fusoDoAparelho, agora)`. O dia vai no corpo da requisição como `LocalDate`.
2. **O servidor não recalcula o dia.** Ele valida com `localDateSchema` e confere `isWithinBackdateWindow(localDate, fusoDaConta, agora)`, ou seja, `[hoje−BACKDATE_MAX_DAYS, hoje+FUTURE_DATE_SLACK_DAYS]`.
3. **XP, missões e streak usam o fuso da conta**, que acompanha o do aparelho (`syncTimezoneIfNeeded`).

A folga de +1 dia existe porque o aparelho e a conta podem estar em fusos diferentes por um tempo. Isso acontece em viagem ou quando o PATCH do fuso ainda não saiu. O teste "app em Auckland (dia 8), conta em SP (dia 7)" cobre esse caso.

Cuidado para o bloco 1: **o `localDate` precisa ser capturado na hora do registro, não na hora da sincronização**. Se o contador tiver fila offline, o dia vai na fila junto com o item. Um item registrado offline e enviado mais de 30 dias depois será recusado pela janela.

## 4. Tarefa 3 — `timezone.utils.ts` da API

| Função | Trocada? | Por quê |
|---|---|---|
| `validateTimezone` (interna, usada pelas 5) | ✅ usa `isValidIanaTimezone` do shared | A lógica é idêntica (lista do Intl como atalho, construtor como verdade final). Erro, `statusCode` 400, `code` e mensagem iguais (testado) |
| `isSameDayInTimezone` | ❌ | Hoje, `undefined` no lugar da data é formatado pelo Intl como **"agora"** e devolve `true`. O `toLocalDate` do shared lança erro. `pulseAi.controller.ts:457` passa `user.aiUsageResetDate` sem checar (achado A4) |
| `toLocalDate` (API) | ❌ | Devolve `Date` com hora, minuto e segundo locais "codificados em UTC". O shared só dá o dia (`LocalDate`) e a hora (`localHour`) |
| `getMidnightUTC` | ❌ | Erra em dias de troca de horário de verão em fusos de deslocamento positivo (achado A2). Trocar mudaria o comportamento, mesmo que para corrigir |
| `toUTC` | ❌ | Converte qualquer hora local em instante; o shared só tem início do dia. Tem o mesmo erro do A2 |
| `getNextOccurrenceUTC` | ❌ | Depende do `getMidnightUTC` e tem um erro próprio em dia de 25 h (achado A3) |

Acrescentei um comentário no cabeçalho do arquivo: código novo usa o shared, e os 3 erros estão apontados.

## 5. Tarefa 4 — Constantes no `planLimits.ts`

Ficaram em **dois objetos**:
- **`PLAN_LIMITS`** recebe as 12 cotas comerciais do contador: `FREE_DIET_OPTIONS_PER_MEAL`, `FREE_USER_FOODS`, `FREE_MEAL_REMINDERS`, `FREE_SAVED_MEALS`, `FREE_HISTORY_DAYS`, `FREE_FOOD_AI_PER_DAY`, `FREE_TEXT_AI_PER_DAY`, `FREE_PHOTO_AI_PER_WEEK`, `FREE_DIET_IMPORTS_TOTAL`, `FREE_CLOSE_DAY_SHAKES_PER_WEEK`, `FREE_STREAK_FREEZES_PER_WEEK` e `PRO_STREAK_FREEZES_PER_WEEK`.
- **`DATE_RULES`** (objeto irmão) recebe `BACKDATE_MAX_DAYS`, `FUTURE_DATE_SLACK_DAYS` e `STREAK_GRACE_HOUR`.

Por que separar: as regras de data valem para todos os planos e não são cota. Mudar uma delas muda o que conta como "hoje" e "ontem", não o que o usuário paga. Separadas, uma revisão de preço não esbarra nelas, e o módulo de datas importa só o que usa.

Outros pontos:
- Ninguém percorre o `PLAN_LIMITS` fora do teste (conferido), então acrescentar chaves não muda nada.
- Não acrescentei padrões numéricos ao guarda de cópias, como pedido.
- **Ponto para você:** o plano mestre (`claude/contador-calorias-plano-mestre.md`) **não está no repositório**. Escrevi os comentários de seção (6.2, 6.4) pelo prompt. O do `STREAK_GRACE_HOUR` ficou neutro ("regra exata na seção 6.4") para eu não inventar a regra.

## 6. Tarefa 5 — Versão do cache

- `CACHE_SCHEMA_VERSION = 1` está em `cache.config.ts`, com um comentário sobre quando subir e quanto custa. `persistOptions.buster` recebe `String(CACHE_SCHEMA_VERSION)`.
- **Efeito no primeiro build:** o cache gravado hoje tem `buster: ""`. Na primeira abertura com o build novo, `"" !== "1"` faz o React Query apagar o cache salvo e o app buscar tudo da API. Isso acontece uma vez só. Se o aparelho abrir offline nesse momento, as telas com cache persistido (Home, Track, favoritos, listas de compras etc.) aparecem vazias até a rede voltar. Os dados do servidor não são afetados, e a sessão e o onboarding também não (ficam fora do cache do React Query).
- **Guarda:** o teste guarda o retrato de `PERSISTABLE_QUERY_KEYS` e `PERSISTED_QUERY_MAX_AGES` junto com a versão. Se algo mudar sem a versão subir, ele falha com a mensagem: *"Suba CACHE_SCHEMA_VERSION em cache.config.ts e atualize a lista do teste..."*.
- **Restauração real:** o teste usa o persister do app sobre um armazenamento em memória. Cache sem versão é descartado e apagado; cache de outra versão também; cache da mesma versão é restaurado.
- **Limite do guarda:** ele pega mudança na lista, não no formato de uma resposta. Um campo novo de nutrição em `blendLogsToday`, por exemplo, depende de alguém lembrar de subir a versão. O comentário diz isso. Se quiser um guarda automático, o caminho é o bloco 1 tipar as respostas persistidas com schemas do shared e o teste guardar o formato desses schemas.

## 7. Roteiro de migração (pontos que montam data local)

Nenhum foi migrado (decisão sua). As funções propostas são do `@blendi/shared`.

### API

| Arquivo | O que faz hoje | Substituir por |
|---|---|---|
| `services/xp.service.ts:35` `formatLocalDateKey` | `getMidnightUTC` + Intl → chave do dia do XP | `todayLocalDate(tz, now)` **(corrige A2)** |
| `services/missionProgress.service.ts:30` `formatMissionDate` | `toLocalDate` + padStart | `todayLocalDate(tz, now)` |
| `models/XPLog.ts:5` | regex `YYYY-MM-DD(_sufixo)` no `logDate` | manter o sufixo; validar a parte da data com `isLocalDate` |
| `controllers/blendLog.controller.ts:113` `getIsoDateKey` | dia UTC de um ISO | `localDateSchema` na entrada (`from`/`to` como LocalDate) |
| `controllers/blendLog.controller.ts:122` `buildLocalDayUtcRange` | `toUTC` de 00:00 e de 00:00 do dia +1 | `startOfLocalDayUtc(from)` / `endOfLocalDayUtcExclusive(to)` |
| `controllers/blendLog.controller.ts:145` `getInclusiveDayKeys` | laço com `setUTCDate` | `localDateRange(from, to)` |
| `controllers/blendLog.controller.ts:162` `isPreviousDayInTimezone` | **errado** (A1) | `diffDays(toLocalDate(prev, tz), toLocalDate(cur, tz)) === 1` |
| `controllers/blendLog.controller.ts:272` | `isSameDayInTimezone` | `toLocalDate(a, tz) === toLocalDate(b, tz)` |
| `controllers/blendLog.controller.ts:409, 531` | `getMidnightUTC` para "hoje" | `startOfLocalDayUtc(todayLocalDate(tz, now), tz)` |
| `controllers/blendLog.controller.ts:645, 732` | `$dateToString` + diferença em ms / `MILLISECONDS_PER_DAY` | gravar `localDate` no registro e agrupar por ele; `diffDays` |
| `controllers/hydration.controller.ts:100–140, 187, 377, 440` | mesmo trio do blendLog + `getMidnightUTC` + `$dateToString` | as mesmas trocas do blendLog |
| `controllers/supplementLog.controller.ts:68–108` | mesmo trio | as mesmas trocas |
| `controllers/supplementStack.controller.ts:89, 187, 338, 479` | `formatLocalDateKey(toLocalDate(...))`, `getMidnightUTC` | `todayLocalDate`, `startOfLocalDayUtc` |
| `controllers/conversation.controller.ts:53` `getDaysAgo` | `toLocalDate` ×2 + `Date.UTC` / `MS_PER_DAY` | `diffDays(toLocalDate(createdAt, tz), todayLocalDate(tz, now))` |
| `controllers/pulseAi.controller.ts:457` | `isSameDayInTimezone(aiUsageResetDate, now)` | `toLocalDate` ×2, **tratando campo ausente (A4)** |
| `controllers/pantryScanner.controller.ts:1584` | `isSameDayInTimezone` (já checa ausente) | `toLocalDate` ×2 |
| `controllers/weeklyReport.controller.ts:69` `getNextMondayReportDateUTC` | `getUTCDay` + `toUTC` | `weekStartLocalDate(addDays(today, 7))` + conversão de hora local (ver A2) |
| `services/weeklyReportGenerator.service.ts:39, 61, 112, 227` | `toUTC` de 00:00, laço de 7 chaves, `$dateToString` | `startOfLocalDayUtc` / `endOfLocalDayUtcExclusive`, `localDateRange(start, addDays(start, 6))`, `localDate` gravado |
| `jobs/notifications.jobs.ts:101, 261, 322–333, 400–405, 491–502` | `formatLocalDateKey(toLocalDate(...))`, `getMidnightUTC` | `todayLocalDate`, `startOfLocalDayUtc` |
| `jobs/notifications.jobs.ts:559, 611–621` | semana anterior com `− 7 × MILLISECONDS_PER_DAY`, `getUTCDay` | `addDays(weekStart, -7)`, `weekStartLocalDate`, `localHour` |
| `jobs/notifications.jobs.ts:251` | `getNextOccurrenceUTC` | precisa de "hora local → instante" correta (A3) |
| `routes/weeklyReports.ts` | só repassa `weekStartDate` | validar com `localDateSchema` quando o bloco mexer |
| `controllers/user.controller.ts:1328` | `birthDate.toISOString().slice(0, 10)` | **não migrar**: data de nascimento é data pura gravada à meia-noite UTC; o `slice` está certo |

### App

| Arquivo | O que faz hoje | Substituir por |
|---|---|---|
| `utils/historyRange.utils.ts` (inteiro) | cópia do `getParts`/`buildUTCFromLocal` da API (com o erro A2); janela congelada no `useMemo` (N2.1) | `todayLocalDate` + `addDays(today, −(period−1))` + `localDateRange` |
| `screens/TrackScreen.tsx:80–95` | `getLocalDateKey` + `setUTCDate(−6)` | `todayLocalDate` + `addDays(today, -6)` |
| `components/track/HydrationSection.tsx:70–94` | `getLocalDateKey` + laço com `setUTCDate` | `todayLocalDate` + `localDateRange` |
| `screens/MeScreen.tsx:372, 603, 623–629` | `getLocalDateKey` (en-CA), fuso `profile ?? auth ?? aparelho` | `toLocalDate` |
| `screens/WeeklyReportScreen.tsx:52–58` | `addDaysToDateKey` com `Date.UTC` | `addDays`, `localDateRange(start, addDays(start, 6))` |
| `hooks/useDateFormat.ts:120, 340–371` | `getLocalDateKey`; "ontem" = agora − 24 h (A5) | `toLocalDate`, `addDays(today, -1)`, `diffDays` |
| `components/history/MacroBarChart.tsx:70, 105` e `HydrationBarChart.tsx:71, 105` | `toISOString().slice(0, 10)` (dia **UTC**) e `setDate` (fuso do processo) | `toLocalDate` / `addDays`; conferir se `value` é LocalDate ou instante |
| `components/home/DailyRecipeCard.tsx:95` `getLocalDayIndex` | índice de dia via Intl | `diffDays('1970-01-01', todayLocalDate(tz, now))` (dá o mesmo índice) |
| `services/timezone.service.ts:37` `getDeviceTimezone` | fuso do aparelho | **manter**: é a entrada do `todayLocalDate` no app |

---

## 8. Problemas relacionados encontrados (não corrigidos)

Você pediu para olhar além do escopo e prevenir problemas futuros neste contexto. Os achados abaixo estão em ordem de prioridade. Os marcados com **reproduzido** foram rodados contra o código atual.

> ✅ **Resolvido no CP-N0.3a** (`docs/fixes/cp-n0-3a-streak-cache-cota-xp.md`).

**A1 — Alta: o streak zera por engano (reproduzido).** `blendLog.controller.ts:162` `isPreviousDayInTimezone`
- **Causa:** a função pega a data "local codificada em UTC" do `toLocalDate` da API, tira 1 dia e passa o resultado para `isSameDayInTimezone`, que trata esse valor como instante e converte para o fuso **de novo**.
- **São Paulo:** um blend entre **00:00 e 02:59** com blend no dia anterior dá `false`, e o streak volta para 1. Um blend de **anteontem** dá `true` e conta como dia seguido.
- **Auckland:** qualquer blend depois das **11:00** zera o streak.
- **Por que agora:** o congelamento de streak e a tolerância (`STREAK_GRACE_HOUR`, 6.4) vão ser construídos em cima desta função.
- **Correção:** uma linha (`diffDays(toLocalDate(prev), toLocalDate(cur)) === 1`) mais testes. Sugiro um CP pequeno antes do bloco do streak.

> 🟡 **Resolvido em parte no CP-N0.3a:** a chave do XP e a data da missão agora usam o dia local certo, então o XP não se perde mais. `getMidnightUTC`, `toUTC` e a cópia em `historyRange.utils.ts` continuam com o erro nos outros usos (consultas de "hoje" e intervalos) e migram com os blocos (seção 7).

**A2 — Média, só em fusos como Auckland, Sydney e Beirute (reproduzido).** O `buildUTCFromLocal` da API faz uma passada só. O comentário promete uma segunda, que não existe. A cópia em `historyRange.utils.ts` do app tem o mesmo erro.
- **No dia em que começa o horário de verão** (Auckland 27/09, Sydney 04/10, Beirute 29/03), `getMidnightUTC` devolve 23:00 **do dia anterior**.
- **No dia em que termina em Auckland** (05/04), devolve 01:00.
- **Efeito concreto:** o `xp.service` monta a chave do dia a partir do `getMidnightUTC`. No dia do início do horário de verão, o XP diário é gravado com a data de **ontem** e bate no índice único `(userId, xpType, logDate)` do registro de ontem, então o XP daquele dia se perde. As consultas de "hoje" também pegam 1 hora a mais ou a menos.
- **Brasil:** São Paulo não é afetado hoje. Se o horário de verão voltar, a troca acontece à meia-noite, um caso que o `startOfLocalDayUtc` já cobre.
- **Para o futuro:** os lembretes de refeição (`FREE_MEAL_REMINDERS`) vão precisar de "HH:MM local → instante". O shared ainda não tem essa função. Sugiro criá-la no shared, com teste de buraco e repetição, quando o bloco dos lembretes chegar, em vez de reaproveitar o `toUTC`.

**A3 — Baixa-média (reproduzido).** `getNextOccurrenceUTC` acha "amanhã" somando 24 h à meia-noite. Num dia de 25 h (NY 01/11 às 22:00), "amanhã" cai no mesmo dia, e a próxima ocorrência das 07:00 volta **07:00 de hoje, já no passado**. O Daily Pulse (`notifications.jobs.ts:251`) pode sair errado uma vez por ano para usuários em fusos com horário de verão.

> ✅ **Resolvido no CP-N0.3a.** O mecanismo real era outro: o perfil trocava o campo ausente por `new Date()` (`pulseAi.controller.ts:447`), então a data sempre parecia "hoje". O efeito era o mesmo. O ciclo mensal do Pantry (`scanResetDate`) tinha o mesmo problema e também foi corrigido.

**A4 — A conferir.** `isSameDayInTimezone(undefined, now)` devolve `true`, porque o Intl formata `undefined` como "agora". Em `pulseAi.controller.ts:457`, um usuário antigo sem `aiUsageResetDate` no documento (o `default` do Mongoose não se aplica a leituras `.lean()` de documento já gravado) teria o uso diário de IA **nunca zerado**. Não chequei o banco. Na migração, trate o campo ausente de forma explícita.

**A5 — Baixa.** `useDateFormat.ts:344` calcula "ontem" como agora − 24 h. Na primeira hora depois de um dia de 23 h, o rótulo "Ontem" erra. `MacroBarChart`/`HydrationBarChart` montam a chave com `toISOString().slice(0, 10)`: se `value` for um instante e não uma data, a chave sai no dia UTC (em São Paulo, depois das 21:00 já é o dia seguinte).

> ✅ **Resolvido no CP-N0.3a.** O `logout()` do store limpa tudo, inclusive no logout forçado e na exclusão.

**A6 — Média, cache e privacidade.** Só o botão "Sair" (`MeScreen.tsx:1117`) e a exclusão de conta chamam `queryClient.clear()`. O **logout forçado** (`auth.store.ts:466`, refresh recusado pelo servidor) não chama. As chaves de cache não têm `userId`. Se outra pessoa entrar no mesmo aparelho, o cache persistido da conta anterior (`user`, `blendLogsToday`, `dailyMissions`...) pode aparecer: offline, ou por um instante até a busca nova chegar. Correção sugerida: limpar o `queryClient` e chamar `queryPersister.removeClient()` dentro do próprio `logout()` do store, que é o ponto único.

**A7 — Baixa, desempenho.** O `validateTimezone` da API chama `Intl.supportedValuesOf('timeZone')` (uma lista de cerca de 420 nomes) a cada chamada, e o `getParts` monta um `Intl.DateTimeFormat` novo a cada chamada. Isso pesa em agregações por linha. O módulo do shared já guarda as duas coisas em cache. Os usos da API melhoram quando migrarem.

**A8 — Para o desenho do bloco 1.** Com o `localDate` gravado no registro, agregue **pelo campo gravado**, não por `$dateToString` com fuso. O banco usa a base de fusos do Atlas e o Node usa a do ICU, e as duas podem divergir em fusos com regra recém-mudada. Além disso, um registro retroativo tem `createdAt` diferente do dia a que pertence.

**Notas (sem ação):**
- Aparelho Android antigo com base de fusos desatualizada pode errar o dia perto da meia-noite. A folga de +1 cobre o caso "para a frente".
- A diferença de 2 dias entre UTC+14 e UTC−11 não é coberta pela folga. É desprezível na prática.

---

## 9. Arquivos

Novos:
- `packages/shared/src/dates/localDate.ts`
- `packages/shared/src/dates/index.ts`
- `packages/shared/src/dates/localDate.test.ts`
- `apps/api/src/utils/timezone.utils.test.ts`
- `apps/mobile/src/config/cacheSchemaVersion.test.ts`
- este relatório

Alterados:
- `packages/shared/src/index.ts`: exporta `./dates` e `isValidIanaTimezone`.
- `packages/shared/src/planLimits.ts`: 15 constantes, `PLAN_LIMITS` ampliado e `DATE_RULES`.
- `packages/shared/src/planLimits.test.ts`
- `packages/shared/src/testing/node-test-shim.d.ts`: `assert.throws` e `assert.fail`.
- `apps/api/src/utils/timezone.utils.ts`: `validateTimezone` via shared, mais o comentário de cabeçalho.
- `apps/mobile/src/config/cache.config.ts`: `CACHE_SCHEMA_VERSION` e o comentário.
- `apps/mobile/src/config/queryClient.ts`: `buster`.

Não mexi em `eas.json`, nas variáveis do EAS, em textos, em regras ou em limites em uso. Não rodei `eas build`. Não commitei.
