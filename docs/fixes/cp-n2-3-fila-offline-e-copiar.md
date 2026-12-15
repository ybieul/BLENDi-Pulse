# CP-N2.3 — Fila offline de registros, aviso de fila parada, "Igual a ontem?" e copiar refeição/dia

Data: 15/12/2026 · Status: implementado, não commitado.

Decisões de Gabriel (15/12) aplicadas: (1) a fila só guarda CRIAÇÃO; (2) pendente não soma nos anéis; (3) registro rápido e água atrasados não contam (só o blend usa a hora em que terminou, até 36 h); (4) copiar é só Pro; (5) blend copiado vira `copy`, sem efeitos de blend; (6) `skipped` não é copiado; (7) copiar precisa de internet.

---

## 1. Formato da fila e migração

Arquivo: `apps/mobile/src/utils/pendingBlends.utils.ts` (mesma chave MMKV `pending_blend_logs`, agora uma fila só).

| Tipo | Campos próprios | Envio |
|---|---|---|
| `blend` | os campos de `CreateBlendLogInput` no próprio item (formato antigo) + `mealSlot`, `completedAt` | `POST /blend-logs` |
| `food` | `mealSlot`, `body: CreateFoodLogInput` | `POST /food-logs` |
| `hydration` | `body: { amountMl, clientRequestId, localDate }` | `POST /hydration-logs` |

Campos comuns: `localId`, `queuedAt`, `attemptCount`, `clientRequestId`, `localDate`, `loggedAt?`, `ownerId?`.

- **Migração:** item sem `type` é lido como `blend` (`loggedAt` = `completedAt`). Nada é reescrito no disco só para migrar; a próxima escrita grava no formato novo.
- **Tipo desconhecido** (app mais novo → mais velho): mantido e nunca enviado.
- **JSON corrompido:** movido para `pending_blend_logs_unreadable` (quarentena), e a fila recomeça vazia — o app não trava.
- **Por conta:** cada item guarda `ownerId`. No logout a fila vai para o "stash" da conta (o stash é gravado ANTES de limpar a fila); no login da mesma conta volta; item de outra conta nunca é enviado nem mostrado.
- **Dedupe:** por `clientRequestId` (enfileirar duas vezes o mesmo registro não duplica).
- **Mantidos:** tombstone, hold (Desfazer), `markBlendRefused`, `wasBlendHandedOff` — mesmos nomes antigos, com apelidos genéricos.

## 2. Ritmo do envio

Arquivo: `apps/mobile/src/utils/reconnectSync.utils.ts`.

- Um por vez, por `queuedAt`, **400 ms entre envios**. Por quê: a API limita 120 req/min por usuário (2/s). 400 ms dá 2,5/s no papel, mas cada envio leva ainda a ida e volta (100–300 ms no celular), o que fica perto de 1,5–2/s, sobrando espaço para o resto do app (GETs que a invalidação dispara). 150 itens levam ~1–1,5 min, sem rajada.
- **429:** espera o `Retry-After` (teto de 60 s) ou 2 s → 4 s → 8 s; não gasta tentativa; depois de 3 esperas, para e tenta de novo no próximo gatilho.
- **Sem rede / 401:** para na hora, sem gastar tentativa.
- **5xx / erro desconhecido:** +1 tentativa no item e para; na 3ª, sai da fila com toast persistente "Tentar de novo" (o botão confere se é a mesma conta e se o item não foi apagado).
- **Recusa definitiva (400/404/409 de regra):** sai da fila, segue para o próximo, e um aviso claro: "Um registro de dd/mm não foi salvo: mais de 30 dias" (ou o motivo genérico).
- **Sucesso:** sai da fila e invalida pelo `diaryInvalidation` (o dia e o tipo certos).
- **Gatilhos unificados:** login/sessão recuperada, rede voltou, app voltou ao primeiro plano, "Tentar enviar agora".
- Reenvio de algo que já chegou: o servidor responde 200 com o mesmo registro (idempotência pelo `clientRequestId`) — não duplica.

## 3. Aviso de fila parada

Arquivos: `components/queue/PendingQueueNotice.tsx`, `features/queue/queueNotice.utils.ts`.

- **Onde:** na Home, logo abaixo das ações rápidas (é onde se registra água sem internet — quem acabou de registrar vê na hora); no Diário, logo abaixo do seletor de data (vale para qualquer dia que se esteja vendo). Linha compacta de 44 pt, com fade, que some quando a fila esvazia.
- **Texto:** "X registros aguardando envio". Quando algum item, se chegasse agora, já não contaria para streak/XP, vira "Alguns registros não vão contar para o streak e o XP — conecte-se para enviar o resto".
- **Regra de "não conta":** `isPendingLogStreakEligible` no shared — a MESMA conta da API: blend pela hora em que terminou (até 36 h); registro rápido e água pelo dia gravado (hoje, ou ontem até 12:00) no fuso da conta. Refeita a cada minuto enquanto houver fila.
- **Toque:** lista (tipo, dia, hora, marca "não vai contar") e "Tentar enviar agora" (sem internet mostra a dica em vez de tentar).

## 4. Rota de copiar

`POST /food-logs/copy` — contrato completo em `docs/api/endpoints.md`.

- Corpo `{ fromDate, toDate, clientRequestId, logIds? | mealSlot? }` (estrito). `mealSlot` é FILTRO: a cópia mantém a refeição de origem.
- Só Pro → `403 plan/pro-required` (**código existente** reaproveitado, ver §6).
- Copia `eaten`/`deviated` como `source: 'copy'` com `copiedFromId`; blend copiado nunca leva `blendLogId` nem efeitos de blend.
- Teto de 100 por dia tudo-ou-nada (`409 foodLog/daily-limit`), uma transação, `onDayChanged(toDate)` uma vez depois da transação.
- **Idempotência:** o `clientRequestId` da ação vira `copyBatchId`; cada cópia recebe um `clientRequestId` derivado (sha-1 de lote+origem em formato UUID). O reenvio é conferido ANTES do teste de Pro (quem copiou e deixou de ser Pro recebe o resultado, não 403). Duas requisições iguais ao mesmo tempo: a segunda bate no índice único e devolve o lote da primeira (200).
- Mudanças de API só aditivas: rota nova, campos opcionais `copiedFromId` (resposta) e `clientRequestId` em `hydration.entries` (resposta de `/nutrition/day`, para o app não duplicar água pendente); `copy` passou a ser editável/apagável.

## 5. App

- Registro rápido e água (folha Registrar, botão de água da Home, Diário incluindo dia passado): sem internet, timeout, 5xx ou 429 → fila + toast "Salvo — será enviado quando houver internet". Recusa definitiva → mensagem, campos mantidos.
- Diário: pendentes com "Aguardando envio" (dedupe com o servidor por `clientRequestId`); apagar pendente com Desfazer; editar pendente → "Aguarde o envio para editar"; editar/apagar registro do servidor sem internet → "Precisa de internet" e o item volta. Anéis não somam pendentes.
- "Igual a ontem?": no Dia de hoje, quando hoje não tem comida (servidor ou fila) e ontem tem eaten/deviated. "Agora não" vale até o dia virar, por conta.
- Menu da refeição: "Copiar para hoje" / "Copiar para outro dia…"; botão do dia: "Copiar dia para…". Grátis vê cadeado → paywall com gatilho `pro_feature` (`paywall_viewed {trigger}`); 403 → relê o perfil e abre o paywall; sem internet → "Precisa de internet"; sucesso → `meal_logged {source:'copy'}` por cópia, sem valores.
- Nenhum nome de alimento, valor nutricional ou texto digitado em log ou no PostHog. Sem biblioteca nova. Tela do Blend sem mudança.

## 6. Decisões e desvios do prompt

1. **Código 403:** reaproveitei `plan/pro-required` (já usado nas outras rotas Pro e já tratado no app) em vez de criar um novo. O prompt permitia "novo/existente".
2. **Editar pendente** mostra um toast ("Aguarde o envio para editar") em vez de abrir a folha bloqueada.
3. **Água na fila** não tem refeição (`mealSlot`).
4. **Copiar "nada"** (dia sem copiáveis) → `201` com `count: 0`; o app avisa "Nada para copiar".
5. O antigo "tentar de novo na folha" do registro rápido offline foi substituído pela fila.
6. Erro que não vem dos serviços (bug local) não vai para a fila no registro — mostra erro; dentro da fila é tratado como 5xx.
7. Jest "A worker process has failed to exit": era o timer de limpeza do React Query (5 min) no `DiaryScreen.test.tsx`. Corrigido com `gcTime: Infinity` no cliente do teste; o aviso sumiu.

## 7. Achados da análise (agentes) — corrigidos

Fila por conta (`ownerId`), quarentena do JSON corrompido, stash gravado antes de limpar, 429/5xx/401 sem gastar tentativa e parando a rodada, leitura do `Retry-After`, gatilhos de primeiro plano e de sessão recuperada, toast de "tentar de novo" conferindo a conta, `isInternetReachable` no teste de offline, invalidação pelo `diaryInvalidation`, cópia nunca com `blendLogId`, `copy` editável/apagável, ids derivados + `copyBatchId`, `insertMany` em transação, `onDayChanged` fora da transação, reenvio antes do teste de Pro, `useIsPro` como fonte única, gatilho do paywall + `paywall_viewed`.

## 8. Achados da seção de riscos

Os marcados **corrigido** foram corrigidos depois da revisão de Gabriel (ver §11); os outros ficam como estão (Gabriel já anotou onde entram).

| # | Risco | Sugestão / status |
|---|---|---|
| 1 | Reenvio que volta 200 não roda `onDayChanged` de novo; se a 1ª vez falhou no meio, o dia fica sem recalcular até o próximo registro | Rodar `onDayChangedSafely` também no 200 (é idempotente) — **Corrigido** |
| 2 | Teto de 100/dia não é atômico (duas criações simultâneas podem passar de 100) | Contador por dia com `$inc` condicional ou checagem dentro da transação com lock |
| 3 | Mesmo `clientRequestId` usado em blend e em manual pode dar 500 (E11000 não tratado entre rotas) | Mapear E11000 cruzado para 409 — **Corrigido** |
| 4 | `errorHandler` devolve 500 para erros inesperados que são de regra (ex.: fuso inválido) — a fila trata como 5xx e tenta 3 vezes | Classificar fuso/entrada inválida como 400 — **Corrigido** |
| 5 | Rate limiter cai para IP sem `trust proxy` e é em memória por processo | Configurar `trust proxy` e store compartilhado (Redis) antes de escalar — **Corrigido** (trust proxy); o store compartilhado (Redis) fica para quando houver mais de uma instância |
| 6 | `isPro` é só uma flag (sem `expiresAt`); restaurar compra não rebaixa | Guardar expiração e conferir no servidor |
| 7 | Fuso do aparelho ≠ fuso da conta (e cache do `Intl` no Hermes) pode mostrar "hoje" diferente | Usar sempre o fuso da conta no app |
| 8 | Itens escondidos/pendentes do Desfazer não são limpos no logout | Limpar o estado do Desfazer no logout — **Corrigido** |
| 9 | Diário confirma o Desfazer no `inactive` (iOS: abrir a central de controle) | Usar só `background` — **Corrigido** |
| 10 | Perda da chave de criptografia do MMKV apaga a fila sem aviso | Telemetria (sem conteúdo) quando a fila é perdida |
| 11 | Logout durante um envio pode gerar um segundo logout/"sessão expirada" | Cancelar a rodada da fila no logout — **Corrigido** |
| 12 | `blend_completed` pode sair de novo no reenvio de blend | Mandar o evento só quando o servidor responde 201 — **Corrigido** |
| 13 | `handleMissionResponse` cria timers de 2 s que não são cancelados | Cancelar no desmontar — **Corrigido** |
| 14 | A fila lê o JSON do disco uma vez por item | Ler uma vez por rodada (só desempenho) |
| 15 | Três textos diferentes para "sem internet" no app | Unificar em uma chave |
| 16 | Registro rápido faz criar + atualizar (duas chamadas) em alguns casos | Um POST só |
| 17 | Outras entradas do Upgrade ainda abrem o paywall sem `trigger` | Passar o gatilho em todas — **Corrigido** |
| 18 | Registro rápido e água atrasados offline perdem o streak — é a decisão 3, mantida | Reavaliar com dados de uso |

## 9. Verificação

| Etapa | Resultado |
|---|---|
| `pnpm typecheck` (shared, API, mobile) | ok |
| `pnpm lint` | ok |
| shared (`node:test`) | 242/242 |
| API (`node:test`) | 2087/2087 (15 novos da cópia) — ver §11 para a rodada final |
| mobile (Jest) | 118 suítes, 1640/1640, sem o aviso de worker |

Testes novos: `packages/shared/src/dates/pendingEligibility.cpN23.test.ts`, `packages/shared/src/schemas/foodLogCopy.cpN23.test.ts`, `apps/api/src/controllers/foodLogCopy.cpN23.test.ts`, `apps/mobile/src/utils/pendingLogs.cpN23.test.ts`, `apps/mobile/src/features/copy/copyAndQueue.cpN23.test.tsx`.

## 10. Roteiro de teste no aparelho

1. **Modo avião, 20+ registros:** ative o modo avião. Registre 8 águas pela Home, 8 registros rápidos pela folha Registrar e 6 pelo Diário (inclua um de ontem). Cada um mostra "Salvo — será enviado quando houver internet" e aparece no Diário com "Aguardando envio"; os anéis NÃO mudam.
2. O aviso "22 registros aguardando envio" aparece na Home e no Diário. Toque: lista com tipo, dia e hora. "Tentar enviar agora" → dica de sem internet.
3. Apague um pendente → Desfazer → ele volta. Apague outro e deixe passar → some de vez. Toque em editar um pendente → "Aguarde o envio para editar". Tente apagar um registro do servidor → "Precisa de internet" e ele volta.
4. Desligue o modo avião. Os itens saem um a um (sem erro de "muitas requisições"), o aviso some, os anéis passam a somar, nada duplicado no Diário.
5. Repita 1–2 com um item de ontem e espere passar das 12:00 (ou mude o relógio): o texto vira "Alguns registros não vão contar para o streak e o XP…".
6. Saia da conta com itens na fila, entre com outra: nada da primeira aparece nem é enviado. Volte à primeira: os itens voltam e são enviados.
7. **Copiar (Pro):** com ontem preenchido e hoje vazio, o card "Igual a ontem?" aparece → Copiar → "Copiado · N", hoje igual a ontem. "Agora não" some até amanhã. Menu da refeição → "Copiar para outro dia…" → escolha um dia → confere lá. Toque duas vezes rápido: copia uma vez só. Modo avião → "Precisa de internet para copiar."
8. **Plano grátis:** o card e os menus mostram cadeado; tocar abre o paywall (no PostHog, `paywall_viewed` com `trigger: pro_feature`); nada é copiado.
9. Tema claro e escuro: aviso, folha da fila, card e seletor de dia legíveis; VoiceOver lê "Recurso Pro" no botão travado.

## 11. Correções depois da revisão (riscos #1, #3, #4, #5, #8, #9, #11, #12, #13 e #17)

### #5 — trust proxy (prioridade)

- `app.set('trust proxy', N)` no `index.ts`, antes de qualquer middleware; `N` em `apps/api/src/config/trustProxy.ts`: **1** em production/staging, **0** em development; a variável `TRUST_PROXY_HOPS` (0–5, opcional, no `.env.example`) troca o número sem mudar código.
- **Por que 1 salto:** no Railway o tráfego público chega por um único proxy de borda, que encaminha para o serviço e põe o IP de quem conectou nele no `X-Forwarded-For`. Não há Cloudflare nem outro proxy nosso na frente. A documentação do Railway não diz o número de saltos nem se a borda acrescenta ou sobrescreve o cabeçalho (só documenta o `X-Real-IP`, que o Express não usa para `req.ip`). Por isso o número precisa ser conferido depois do deploy (abaixo).
- **Por que não abre brecha:** com 1, o Express usa a entrada **mais à direita** do `X-Forwarded-For` — a que a borda escreveu. O que o cliente manda no próprio cabeçalho fica à esquerda e é ignorado (testado: `1.1.1.1`, listas, o IP de outro cliente, lixo). `true` usaria a entrada mais à esquerda, que é a do cliente; a documentação do Express e do express-rate-limit desaconselha. Ressalva: se a API ficar acessível sem passar pela borda (domínio direto do serviço exposto de outro jeito), um cliente poderia escolher o IP; hoje o tráfego público passa sempre pela borda.
- **Log para conferir:** a linha `http/request` ganhou `ipFromProxy` (true = o IP veio do `X-Forwarded-For`, não do socket) e `ipHash` (SHA-256 com o mesmo sal do `userHash`, domínio separado `ip:`, 16 hex; só com `LOG_USER_HASH_SALT`). O IP em texto continua fora do log.
- **Como conferir no Railway depois do deploy:** (1) as linhas `http/request` devem ter `ipFromProxy: true`; (2) duas redes diferentes (Wi-Fi e 4G) devem dar `ipHash` diferentes; (3) `curl -H "X-Forwarded-For: 1.2.3.4" https://<api>/users/me` (sem token: 401, que sai no log em nível info — `/ping` e `/health` saem em debug e não aparecem em produção) deve dar o mesmo `ipHash` de um `curl` sem o cabeçalho, da mesma máquina. Se `ipFromProxy` vier `false`, ou o `ipHash` mudar com o cabeçalho inventado, o número de saltos está errado: ajustar `TRUST_PROXY_HOPS` e repetir.
- Testes: `apps/api/src/middlewares/trustProxy.cpN23.test.ts` (padrões por ambiente; IP certo; cabeçalho inventado ignorado; o limite de cadastro de um cliente não bloqueia outro nem é furado com cabeçalho; campos do log sem o IP em texto).

### #1 — reenvio (200) também recalcula o dia

- `/food-logs`, `/blend-logs`, `/hydration-logs` e `/food-logs/copy`: o 200 roda `onDayChangedSafely` para o dia gravado, com a elegibilidade **gravada** na 1ª vez (não a de agora). É idempotente (dia derivado, XP de meta com chave fixa do dia). Não repete `blendCount`, XP do blend nem missão por evento. O blend no 200 devolve o streak e o XP de meta que esse recálculo trouxer.
- Testes antigos que diziam "o reenvio não recalcula" foram atualizados: agora conferem que recalcula **sem efeito a mais**. O mock de XP do teste de água passou a imitar a chave única do XPLog real. Novos: o reenvio refaz um dia ativo perdido (manual e cópia).

### #3 — clientRequestId cruzado → 409

- Código novo (aditivo): `foodLog/client-request-id-conflict`. Manual com o id de um blend (ou cópia) → 409 (antes: 200 devolvendo o blend como se fosse o manual). Blend com o id de um manual → 409 e a transação desfaz o BlendLog (antes: 500). Cópia cujo id derivado bate num registro → 409, nada copiado (antes: 500). Água é outra coleção: o mesmo id lá não conflita.
- App: o código é recusa definitiva na fila (sai com aviso, o resto segue) e tem texto em pt-BR/en.
- Testes: `apps/api/src/controllers/clientRequestIdConflict.cpN23.test.ts`.

### #4 — entrada inválida → 400

- `errorHandler`: fuso inválido (`InvalidTimeZoneError` do shared — tinha `code` mas não `statusCode`, então saía 500 — e o `RangeError` do Intl) → `400 timezone/invalid`; data inválida do shared, `CastError`/`ValidationError`/`StrictModeError` do Mongoose e `BSONError` → `400 validation/invalid-input`. Mensagem fixa, nunca a original (traz o valor). Fica um `warn` com o nome do erro e a rota. Bug de verdade (outro `RangeError`) continua 500.
- Testes: `apps/api/src/middlewares/errorHandler.cpN23.test.ts`.

### #8, #11 e #13 — fim da sessão

- `apps/mobile/src/utils/sessionEnd.utils.ts`: quem precisa parar se registra; o `logout()` chama no **começo** (antes de revogar e tirar o token) e o `deleteAccount()` depois da exclusão confirmada. Registro em vez de import direto porque a fila e o Desfazer importam a API, que importa o `auth.store`.
- **#11 Fila:** a rodada tem geração e `AbortController`; o logout aborta o pedido no ar (os três serviços aceitam `signal`), e a rodada para sem mexer na fila (tentativas intactas), sem invalidar e sem sincronizar listas. A rodada do próximo login envia normal.
- **#8 Desfazer:** o apagar ainda na janela é **descartado** (nada vai ao servidor com a sessão saindo; o item reaparece no próximo login da conta), o item da fila segurado é solto (a fila vai para o stash da conta), os escondidos são limpos e o toast fecha. Um apagar que já estava no ar termina sem mexer no estado da conta seguinte nem mostrar aviso para ela.
- **#13 Missões:** o 2º refetch virou um timer só (20 registros seguidos não empilham 20 timers), cancelado quando o `AppNavigator` (árvore logada) desmonta e no fim da sessão.
- Testes: `apps/mobile/src/utils/sessionEnd.cpN23.test.ts` e os novos em `pendingLogs.cpN23.test.ts`.

### #9 — Desfazer só em background

- O Diário confirma o apagar só em `background`; `inactive` (Central de Controle, notificações, alerta do sistema no iOS) não encurta mais o Desfazer. Teste novo em `DiaryScreen.test.tsx`.

### #12 — blend_completed só no 201

- `createBlendLog` manda o evento só quando o servidor responde 201. Reenvio (200) e enfileirar não contam. Testes em `pendingLogs.cpN23.test.ts`.

### #17 — gatilho em toda entrada do Upgrade

| Entrada | Gatilho |
|---|---|
| Me → card do Pro | `settings` |
| Relatório semanal bloqueado | `pro_feature` |
| Listas de compras no limite | `quota_exhausted` |
| Pulse AI → prévia bloqueada | `pro_feature` |
| Pulse AI → limite diário (campo de mensagem) | `quota_exhausted` |
| Pantry → prévia bloqueada | `pro_feature` |
| Pantry → sem leituras / limite de scans | `quota_exhausted` |
| Home → card do Pantry sem scans | `quota_exhausted` |
| Diário → copiar (já era) | `pro_feature` |

- O parâmetro `trigger` da rota `Upgrade` passou a ser **obrigatório** no tipo (uma entrada nova sem gatilho não compila). O teste `apps/mobile/src/navigation/paywallTriggers.cpN23.test.ts` confere cada chamada no código e que todo valor está em `PAYWALL_TRIGGERS`.

### Verificação final

| Etapa | Resultado |
|---|---|
| `pnpm typecheck` (shared, API, mobile) | ok |
| `pnpm lint` (shared, API, mobile) | ok |
| shared | 242/242 |
| API | 2111/2111 |
| mobile (Jest) | 120 suítes, 1657/1657, sem o aviso de worker |

