# CP-N4.1 — Progresso redesenhado, kit visual reutilizável e Diário antigo só leitura (sem nada hardcoded)

Data: 28/12/2026 · Base: `6de8bfe` · Status: implementado, **não commitado**.

Fora do CP: nenhuma biblioteca nova; `eas.json` intocado; nenhum script rodado no banco (nem o seed); nada do `.env` impresso. Aderência, água, suplementos e relatório semanal não foram redesenhados (N4.2 a N4.4). A API só ganhou campos opcionais; a mudança de comportamento é o limite do plano grátis, pedido na decisão 3.

**O que não foi verificado:** nada foi testado num aparelho. A conferência visual foi numa prévia web com os componentes reais (claro e escuro; 7, 30 e 90 dias; grátis), sem as fontes nem os ícones do app. O mockup do prompt não estava acessível: o desenho seguiu o texto. O roteiro da seção 9 cobre o que falta.

---

## 0. Decisões tomadas durante o CP

D1 a D12 foram aceitas pelo Gabriel em 28/12/2026. Os três ajustes pedidos antes do commit (A1 a A3) estão no fim da tabela.

| # | Ponto | Decisão |
|---|---|---|
| D1 | Hora do ritmo | Vale um só instante por registro: `clientMarkedAt` quando existe, senão `createdAt`. É ele que precisa cair no dia local do registro. Difere um pouco da letra da decisão 1 do prompt. "Pulei" e retroativos ficam fora. |
| D2 | Média da última refeição | Hoje fica fora: às 8h, a "última" ainda é o café. |
| D3 | Toque nas barras | O último dia registrado já abre com o balão. O 1º toque escolhe o dia; o 2º toque, ou tocar no balão, abre o Diário. Com 90 barras finas, abrir no 1º toque levaria ao dia errado. |
| D4 | 3 meses no grátis | O pedido nem é feito. Aparece um exemplo fixo (`PROGRESS_EXAMPLE`), sem dado real por trás do véu. |
| D5 | App e servidor discordam do plano | Vale o servidor: se ele manda `lockedBefore`, a tela bloqueia. |
| D6 | Constância | Pedido próprio de 13 semanas. Trocar o período não a recarrega. |
| D7 | 3º bloco do resumo | Com dieta no período: "—" e "da dieta seguida" (a aderência é do próximo CP). Sem dieta: "dias completos". |
| D8 | Tema claro | A escala inverte (mais escuro = mais perto da meta) e os textos acompanham. |
| D9 | Fundo da tela | Brilho parado (`ScreenGlow`) no lugar da aurora animada. |
| D10 | Dia fora do limite no grátis | `/nutrition/day` responde 403 `plan/pro-required`, porque num dia só não há o que cortar. O app mostra o convite para o Pro. |
| D11 | Quanto o Pro navega para trás no Diário | Até o início dos 90 dias. |
| D12 | Seções antigas (água, suplementos, blends) | Seguem embaixo, sem redesenho. No grátis usam no máximo 30 dias. |
| A1 | Hoje no Resumo | A média de kcal por dia e o "% da meta" deixam hoje de fora até ele terminar (a regra de D2). Os gráficos e os blocos (dias registrados, metas batidas, dias completos) continuam com hoje. Só hoje registrado: o número vira "—" e aparece "A média aparece quando o dia de hoje terminar." O ⓘ do Resumo foi atualizado. "Hoje" é o dia do aparelho (`useToday`), o mesmo que escolhe o período. |
| A2 | Históricos antigos no grátis (era P1) | `/blend-logs/history`, `/hydration-logs/history` e `/supplement-logs/history` cortam no mesmo dia do `/nutrition/history`: uma função só, `planHistoryWindow` (`apps/api/src/utils/planHistory.utils.ts`), com `FREE_HISTORY_DAYS` no fuso da conta. Quando corta, a resposta leva `lockedBefore`; pedido inteiro antes do limite volta sem nenhum dia. |
| A3 | Janela de escrita no PATCH e no DELETE (era P3) | `DATE_RULES.backdateMaxDays` conferido no servidor em PATCH e DELETE de `/food-logs` (manual, blend, marcação da dieta e os outros que se apagam por ali), DELETE de `/blend-logs` e DELETE de `/hydration-logs`. O PATCH confere o dia atual do registro mesmo sem mudar a data; se muda, o dia novo também. Fora da janela: 400 `foodLog/date-out-of-window`, o mesmo erro do POST, e nada muda. A marcação da dieta (POST) já conferia. Registro sem dia gravado (água anterior ao backfill ou blend de teste anterior ao CP-N1.2) ainda pode ser apagado, porque não conta para dia nenhum. |

---

## 1. Kit visual e como reusar

**Tokens:** `packages/shared/src/datavizTokens.ts`. `useColors().dataviz` dá as cores do tema atual; `dataviz` (de `@blendi/shared`) dá medidas, traços e tempos. O contraste dos textos (4,5:1) e a separação das marcas são conferidos em `datavizTokens.test.ts`.

**Peças** (`apps/mobile/src/components/dataviz`):

| Componente | Para quê |
|---|---|
| `ScreenGlow` | Brilho no fundo da tela |
| `HeroCard` | Número principal, com legenda e blocos |
| `StatRow` + `StatTile` | Blocos pequenos de número e rótulo |
| `SectionCard` | Cartão de seção com título, subtítulo e ⓘ |
| `PeriodPills` | Seletor de período, com cadeado opcional |
| `ChartLegend`, `ChartTooltip` | Legenda e balão |
| `LockedOverlay` | Véu de bloqueio sobre um exemplo |

**Gráficos** (`apps/mobile/src/components/charts`):

| Componente | Entrada | Reuso previsto |
|---|---|---|
| `DailyBarsWithBand` | valor, faixa e status por dia | água (N4.2 a N4.4) |
| `DayStrips` | passo 0 a 6 por dia, ou `null` | suplementos, aderência |
| `DotCalendar` | semanas × 7 níveis | aderência |
| `RadialHeatmap` | 7 × 24 contagens | qualquer padrão por hora |
| `ChartTouchLayer` | nº de itens e ponto → índice | toque e leitor de tela de qualquer gráfico |

Regras do kit:
- Gráfico não busca dado e não traduz: recebe tudo pronto. Traduções e formatos ficam em `features/progress`.
- Todo gráfico tocável usa `ChartTouchLayer`. Para o leitor de tela, ele é **um** controle ajustável: a pessoa desliza de dia em dia e ouve valor, meta e status.
- Medida ou cor nova entra no token, nunca no componente. O teste-guarda reprova o contrário.

Exemplo:

```tsx
<SectionCard title={t('...')} info={<ProgressInfoButton name="progressCalories" />}>
  <DailyBarsWithBand days={bars} width={width} selectedIndex={selected} />
</SectionCard>
```

`InfoButton` ganhou a opção `guide`: passos, ressalva e o botão "Entendi".

---

## 2. A tela

Resumo do período, Calorias por dia, Macros, Constância e Ritmo das refeições, cada seção com seu ⓘ.

- **Estados:** carregando (esqueleto), erro (um aviso só, com nova tentativa), vazio (convite para registrar; a Constância continua) e sem internet (o último guardado, com a data).
- **Faixa da meta:** 90% a 110% da meta **daquele dia**, em degraus quando a meta muda.
- **Dia sem registro:** marca tracejada, nunca barra zerada; fica fora das médias.
- **Níveis da Constância** (`completenessLevel`): 0 nada; 1 só água ou suplemento; 2 comida; 3 meta de calorias batida; 4 calorias, 90% da proteína e água.
- **Ritmo:** cada anel é um dia da semana, de segunda (dentro) a domingo (fora).
- **"Reduzir movimento":** as barras aparecem direto no lugar.

**Diário**
- Dia além da janela de escrita (30 dias): só leitura, com aviso, sem editar, apagar, copiar ou marcar.
- Grátis fora do limite: convite que leva ao paywall.

**Eventos no PostHog:** `progress_viewed`, `progress_period_changed` (`period`), `progress_day_opened` (`read_only`) e `history_locked_viewed`. Nenhum leva data, meta ou valor.

---

## 3. Contrato da API

`GET /nutrition/history`, campos novos e opcionais:

| Campo | Conteúdo |
|---|---|
| `days[].completenessLevel` | 0 a 4 |
| `summary.mealRhythm` | `cells` 7×24, `peakHour`, `firstMealAvgMinutes`, `lastMealAvgMinutes`, `sampleSize` |
| `lockedBefore` | só quando o grátis foi cortado: primeiro dia entregue |

- **Grátis:** o intervalo é cortado em 30 dias contando hoje, no fuso da conta. Pedido inteiro fora do limite volta com `days: []`.
- **`GET /nutrition/day`:** 403 `plan/pro-required` para o grátis fora do limite.
- **`GET /nutrition/targets`:** sem limite, porque não leva registro nenhum.
- **Relatório semanal e seed:** usam `getHistory`, que não corta. Nada muda para eles.

| Combinação | O que acontece |
|---|---|
| App novo, API antiga | O app calcula o nível com a mesma regra do shared; o Ritmo some |
| App antigo, API nova, conta grátis | O histórico de 90 dias chega com só 30 |

**Ajustes A2 e A3:** os três históricos antigos ganham `lockedBefore` (opcional, só quando cortam). PATCH e DELETE fora da janela de escrita respondem 400 `foodLog/date-out-of-window`.

**O deploy da API sai com o push na `main`.** O limite do grátis passa a valer nesse momento, também para quem ainda está no app antigo.

---

## 4. Desempenho

Medido no jest (ambiente de teste, em Mac), **não em aparelho**. Servem para comparar, não como tempo real de tela.

| Medida | 7 dias | 30 dias | 90 dias |
|---|---|---|---|
| `<Path>` na tela inteira | 22 | 23 | 22 |
| Nós SVG no total | 56 | 57 | 56 |
| Resposta guardada (JSON, dados de teste) | 3 KB | 12 KB | 33 KB |

- O número de nós não cresce com os dias: as marcas da mesma cor viram um `<Path>` só.
- Remontar a tela com os dados já em memória (período padrão, 30 dias): mediana entre 15 e 29 ms.
- A animação usa só `transform`, no driver nativo.
- Cache no aparelho: a Constância soma 31 KB. Pro que abre os três períodos guarda cerca de 80 KB por dia, 160 KB com ontem. Só hoje e ontem ficam guardados. `CACHE_SCHEMA_VERSION` foi a 8.
- Trocar o período faz uma requisição; abrir a tela faz duas (período e Constância), além das seções antigas.

---

## 5. Problemas relacionados (análise pedida)

### Corrigidos neste CP

| Problema | Conserto |
|---|---|
| A escrita alcança hoje − 30 e o histórico grátis só hoje − 29: a pessoa registraria num dia que não consegue abrir | `oldestFreeReadableDay` usa o mais antigo dos dois para abrir o dia |
| Voltar à aba Dia reabria a última data vinda de outra tela | `DiaryScreen` limpa o pedido de data ao trocar de aba |
| Hoje, ainda incompleto, puxava a média do Resumo para baixo durante o dia | Ajuste A1: fica fora da média e do "% da meta" até terminar |
| As rotas antigas de histórico entregavam 90 dias ao grátis (era P1) | Ajuste A2: o mesmo corte do `/nutrition/history` |
| Editar sem mudar a data e apagar não conferiam a janela de escrita no servidor (era P3) | Ajuste A3: PATCH e DELETE recusam fora da janela |
| A animação das seções antigas disparava num ponto de rolagem fixo, que não servia para a tela nova | Agora dispara quando a seção chega à área visível |

### Para resolver depois

| # | Prioridade | Problema | Sugestão |
|---|---|---|---|
| P2 | Alta | Registro manual feito sem internet recebe a hora do **envio**, não a do toque, e distorce o Ritmo | Campo opcional `loggedAt`, validado contra o dia |
| P4 | Média | No Android, as fontes são registradas como `Syne_800ExtraBold` etc., mas os tokens pedem `Syne` e `DM Sans`: provavelmente o sistema usa a fonte padrão. Já existia e afeta o app todo | Conferir no aparelho e, se confirmado, corrigir num CP próprio |
| P5 | Média | `onlineManager` do React Query não está ligado ao NetInfo: sem rede, as buscas falham em vez de esperar | Ligar os dois num CP de rede |
| P6 | Baixa | Copiar um dia grava a hora da cópia. Cópia feita para hoje entra no Ritmo como se fosse refeição agora | Marcar a origem "cópia" e excluir do Ritmo |
| P7 | Baixa | O fuso não é gravado por registro. Quem viaja vê refeições antigas deslocadas no Ritmo, ou fora dele | Gravar o fuso no registro |
| P8 | Baixa | Se o fuso do aparelho difere do da conta, o dia da borda pode abrir num e bloquear no outro. O app trata o 403 com o convite | Sem ação por ora |
| P9 | Baixa | Com A3, apagar no último instante da janela pode virar 400 se o dia mudar entre o toque e o envio, por exemplo no Desfazer adiado do Diário. O app mostra o erro genérico de apagar | Mensagem própria para `foodLog/date-out-of-window` no apagar e no editar |
| P10 | Baixa | O app antigo do grátis pede 90 dias às rotas antigas e passa a receber 30 (A2). Os gráficos antigos desenham menos dias, sem erro | Sem ação: o app novo já pede 30 |
| P11 | Baixa | Com A1, o Resumo usa o dia do aparelho. Se ele difere do dia da conta, hoje pode entrar ou sair da média um pouco antes ou depois | Sem ação por ora |

### Podem gerar dúvida no suporte

- **"Na faixa" não é "meta batida".** A faixa do gráfico é fixa (90% a 110%); a meta batida depende do objetivo e do piso de calorias. O ⓘ explica.
- **Hoje fica fora da média, mas entra nos blocos** (dias registrados, metas batidas, dias completos) e nos gráficos. O ⓘ explica.
- **Macro acima da meta** fica no topo da escala; a faixa não mostra excesso.

---

## 6. Riscos

- **Corte do grátis:** contas grátis com mais de 30 dias perdem acesso ao histórico antigo assim que a API subir. Os dados não são apagados e voltam com o Pro.
- **Aparelho Android simples:** a tela tem 14 `<Svg>`. A contagem é baixa, mas a fluidez só se confirma no aparelho.
- **Arquivos removidos por substituição:** `MacroBarChart.tsx` (e seu teste) e `PeriodSelector.tsx`, sem outro uso no app. As chaves `history.*` sem uso saíram dos dois idiomas.
- **Divergência do prompt:** o commit base tem a mensagem do CP-N2.1.

---

## 7. Nada hardcoded

`packages/shared/src/progress/progress.guard.test.ts`:
- **Arquivos novos** (telas, kit, gráficos, regras): nenhum número além de 0, 1 e 2 e nenhuma cor.
- **Arquivos alterados** (Diário, ⓘ, hooks, config, API e schemas): nenhuma medida de layout nem cor.

Os valores moram em `datavizTokens.ts`, `tokens.ts` e `progressConstants.ts`. Arquivos de teste e fixtures ficam fora da guarda.

---

## 8. Verificação

| | shared | API | mobile |
|---|---|---|---|
| Testes | 526/526 | 2358/2358 | 2286/2286 |
| Typecheck | limpo | limpo | limpo |
| Lint | limpo | limpo | limpo |

- Testes novos: regras, contraste, guarda, API (corte, 403, ritmo, nível), modelo e geometria, tela Progresso, Diário só leitura e "Reduzir movimento".
- Teste existente ajustado na API: o intervalo de 400 dias passou a usar conta Pro, porque o grátis agora é cortado.
- Ajustes A1 a A3 (rodada de 28/12/2026, depois de typecheck, lint e as três suítes de novo):
  - A1: `progressModel.test.ts` (hoje fora da média; só hoje → sem média) e `HistoryScreen.cpN41.test.tsx` (número e "% da meta" sem hoje, balão com hoje, "—" com a linha, ⓘ novo).
  - A2 e A3: `apps/api/src/controllers/planWindow.cpN41.test.ts`, 14 casos. Para cada rota antiga: nada antes do limite, pedido inteiro fora volta vazio, o Pro recebe tudo e `lockedBefore` é o mesmo do `/nutrition/history`. Para a janela: PATCH sem mudar a data, PATCH para dentro da janela, PATCH de blend, DELETE de manual, blend e marcação da dieta, DELETE de blend-logs e de hydration-logs, sempre com o limite aceito e o dia seguinte recusado.
  - Teste antigo invertido: `diary.cpN21.test.ts` garantia que a água fora da janela era apagada; agora espera o 400 e o registro intacto.
  - A guarda (`progress.guard.test.ts`) passou a cobrir os arquivos alterados da API e exige que os três históricos antigos usem `planHistoryWindow`, sem `FREE_HISTORY_DAYS` próprio.

---

## 9. Teste no aparelho

A URL do app é a de produção: antes do deploy, o app novo fala com a API antiga e o Ritmo não aparece. Para ver tudo, use a API local ou teste depois do deploy.

1. **Pro, escuro, pt-BR:** abrir Diário → Progresso. Conferir as cinco seções, a rolagem e a animação das barras.
2. Trocar 7 dias, 30 dias e 3 meses. A Constância não deve recarregar.
3. Tocar numa barra (o balão muda) e tocar de novo: abre o dia no Diário. Voltar à aba Dia depois não deve reabrir a data velha.
4. Tocar num ponto da Constância com mais de 30 dias: o dia abre só leitura, com aviso e sem botões de editar, apagar ou marcar.
5. Abrir cada ⓘ e fechar em "Entendi".
6. **Tema claro:** repetir 1 e 2. Os textos dizem "mais escuro".
7. **Inglês:** repetir 1 e 5. Nada em português; datas e números no formato inglês.
8. **Grátis:** 3 meses com cadeado mostra o exemplo e leva ao paywall. Na Constância, as semanas antigas ficam cobertas.
9. **Grátis no Diário:** voltar até o limite; além dele, aparece o convite.
   - (A1) Com comida registrada só hoje, o Resumo mostra "—" e a linha de esperar o dia terminar; com dias anteriores, a média não muda ao registrar algo hoje.
10. **Sem internet:** abrir o Progresso já visitado: aparece o último guardado, com a data.
11. **"Reduzir movimento" e leitor de tela:** barras paradas; deslizar para cima ou para baixo no gráfico muda o dia lido.
12. **Android:** conferir se os títulos usam a fonte do app (P4).
