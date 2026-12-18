# Tutorial guiado (coach marks)

O tour que passa por Home, + Registrar, Diário (Dia, Listas, Minha dieta), Blend, Pulse AI e Perfil. O **roteiro é dado**: um arquivo só, servido pela API e embutido no app. O **motor** (mobile) não sabe nada de etapas específicas: lê o roteiro, navega, espera a âncora, destaca e mostra o balão.

| Peça | Onde |
|---|---|
| Schema (formato, limites, condições) | `packages/shared/src/schemas/tutorial.ts` |
| Roteiro (fonte única, en e pt-BR) | `packages/shared/src/tutorial/tutorial.content.ts` |
| API | `apps/api/src/routes/tutorial.ts`, `controllers/tutorial.controller.ts`, `services/tutorial.service.ts`, `models/TutorialProgress.ts` |
| Motor | `apps/mobile/src/features/tutorial/`. O `TutorialProvider` envolve o stack raiz no `RootNavigator` (não só o AppFlow), com `active` ligado só no ramo do app: assim rotas da raiz, como a página Tutoriais, leem o motor. |
| Catálogo de âncoras desta versão do app | `apps/mobile/src/features/tutorial/tutorialAnchors.ts` |
| Telas por onde o tour passa | `apps/mobile/src/features/tutorial/tutorialScreens.ts` |
| Página Tutoriais (Perfil) | `apps/mobile/src/features/tutorial/TutorialsScreen.tsx` |
| Prévia do editor da refeição (só exemplo) | `apps/mobile/src/features/diet/screens/DietMealPreviewScreen.tsx` |
| Botão ⓘ e folha de explicação | `apps/mobile/src/components/ui/InfoButton.tsx`, temas em `infoTopics.tsx` |
| Rotas | `docs/api/endpoints.md`, seção "Tutorial" |

## Como adicionar uma etapa

1. **Marque a âncora na tela.** Embrulhe o elemento:

   ```tsx
   import { TutorialAnchor } from '../features/tutorial/TutorialAnchor';

   <TutorialAnchor id="track.newThing">
     <NewThing />
   </TutorialAnchor>
   ```

   - O id segue `area.nome` (camelCase, separado por ponto).
   - Se o elemento dependia do pai para o layout (`flex: 1` numa linha, padding de seção), passe o mesmo estilo para a âncora (`style={styles.rowPad}`) e tire do filho. O layout tem que ficar igual.
   - Elemento dentro de uma tela com rolagem: a tela já registra o `ScrollView` (`useTutorialScrollRef`). Tela nova com rolagem precisa registrar também.
   - **Ancore o que a pessoa vê, não o contêiner.** `measureInWindow` mede a caixa da View, e o que transborda dela (margem negativa, `overflow` visível) fica fora do destaque. Ex.: o "+" da barra sobe para fora do item, então `register.button` fica no círculo, não no item inteiro (CP-N3.5).
   - **Elemento mais alto que a tela** (lista longa): ancore um pedaço representativo, como a primeira linha (`dietPreview.foods`). Com a âncora inteira, o destaque corta no fim da área visível e o balão não tem onde ficar sem cobrir o destaque.
   - **Elemento fora da rolagem** (barra de abas, cabeçalho fixo): funciona. O motor detecta que a âncora não está no conteúdo da rolagem e não rola a tela por causa dela.
   - **Ícone de aba:** a barra desenha o ícone duas vezes no mesmo lugar (`focused` true/false). Ponha a âncora em uma cópia só.
   - Folha ou modal novo (`<Modal>`): chame `useTutorialBlockingSurface(visível)` no componente. Sem isso, o tour pode tentar abrir com a folha aberta.

2. **Ponha o id no catálogo** (`tutorialAnchors.ts`). O teste `tutorialAnchors.test.ts` quebra se a âncora do roteiro não estiver no catálogo ou se o catálogo tiver id que nenhuma tela usa.

3. **Escreva a etapa no roteiro** (`tutorial.content.ts`):

   ```ts
   {
     id: 'track.newThing',          // estável; nunca reaproveite id de etapa removida
     topic: 'diary',                 // tema da página Tutoriais (TUTORIAL_TOPICS)
     order: 255,                     // posição dentro da faixa do tema; deixe folga (5 ou 10)
     screen: 'TrackMain',            // uma das telas de tutorialScreens.ts
     anchor: 'track.newThing',       // sem anchor = balão no centro, sem destaque
     placement: 'below',             // above | below | auto (padrão auto)
     condition: 'notPro',            // opcional: isPro | notPro | hasBlendi | noBlendi | hasDiet | noDiet
     addedInVersion: 5,              // a contentVersion em que a etapa entrou
     text: {
       en: { title: 'New Thing', body: 'What it does, in one or two sentences.' },
       'pt-BR': { title: 'Coisa nova', body: 'O que faz, em uma ou duas frases.' },
     },
   },
   ```

   Regras do texto (o teste `packages/shared/src/tutorial/tutorialContent.test.ts` checa): sem travessão, sem exclamação, Title Case no título em inglês, título até 48 caracteres e texto até 300 (medidos com cada marcador no maior valor possível), número de limite sempre por marcador (nunca escrito à mão), os dois idiomas obrigatórios, "no ice" nunca (o Lite é "made for powders and fresh fruit"), números de nutrição como estimativa, texto neutro para quem não tem BLENDi (nada de "seu BLENDi" sem `condition: 'hasBlendi'`).

4. **Número no texto? Use marcador** (seção abaixo).

   **Tema e ordem (CP-N3.5).** Toda etapa tem `topic`, um de `TUTORIAL_TOPICS` (home, register, diary, diet, blend, pulseAi, profile). A ordem do tour completo segue a ordem dessa lista, com uma faixa de `order` por tema: home 10–99, register 100–199, diary 200–299, diet 300–419, blend 420–499, pulseAi 500–599, profile 600–999, e o fechamento em 1000. O teste do shared quebra se, em ordem de `order`, os temas não seguirem a ordem de `TUTORIAL_TOPICS`. `fullTourOnly: true` marca abertura e fechamento (só no tour completo, nunca no tour de um tema). Etapa em tela da pilha do Diário (`TrackMain`, `TrackLists`, `DietPlan`, `DietMealPreview`) só acha a âncora com aquela rota em foco.

   **Prévia do editor.** Etapa sobre o editor da refeição aponta para `screen: 'DietMealPreview'`, uma tela só de exemplo (faixa "Exemplo", nada gravado) que o tour abre e fecha. Não aponte para `DietMealEditor`: ele mexe no rascunho de verdade.

5. **Suba `contentVersion`** no topo do roteiro (está em 4). Mudou só um texto? Suba também: é o que diz "este roteiro mudou". O ETag da API é calculado do conteúdo, então o app baixa o roteiro novo mesmo se alguém esquecer.

6. **Rode os testes:** `pnpm test` na raiz (build do shared + suítes do shared, da API e do mobile), ou cada um: `pnpm --filter @blendi/shared test`, `pnpm --filter @blendi/api test`, `pnpm --filter @blendi/mobile test`.

Condição nova ou mudança no formato: suba `TUTORIAL_SCHEMA_VERSION` (está em 2) e mantenha a conversão para os apps antigos (seção abaixo).

## Apps antigos (negociação pelo cabeçalho, CP-N3.5)

O app até o CP-N3.4 valida o roteiro com `schemaVersion: 1` e uma lista fechada de condições. Se recebesse `hasDiet`/`noDiet` ou `schemaVersion: 2`, recusaria o roteiro inteiro (ficaria com a cópia embutida, que já tem os temas antigos). Para ele continuar recebendo correções de texto:

- O app novo manda `x-tutorial-schema: 2` no `GET /tutorial` (`tutorialHttpRemote.ts`).
- Sem o cabeçalho (ou com valor menor), a API serve `toLegacyTutorialContent(roteiro)`: tira as etapas com condição que o app antigo não conhece, apaga `topic`/`fullTourOnly` e põe `schemaVersion: 1`. O resultado é validado com o schema antigo antes de sair.
- ETag diferente por variante (`"tutorial-<schema>-<contentVersion>-<hash>"`) e `Vary: x-tutorial-schema`, para cache nenhum trocar uma pela outra.
- O `PATCH /tutorial/progress` aceita os ids do roteiro atual mais `TUTORIAL_RETIRED_STEP_IDS` (ids que saíram), então a fila de progresso de um app antigo nunca trava em 400.
- Nunca remova id de etapa do roteiro sem pôr em `TUTORIAL_RETIRED_STEP_IDS`; o teste "builds antigos" do shared confere.
- **Campo novo no PATCH do progresso sai primeiro na API.** O `updateTutorialProgressSchema` é `.strict()`: campo desconhecido vira 400. A fila de progresso do app (`tutorialProgressSync.flush`) para no primeiro erro, 4xx incluído, e a operação recusada continua no começo da fila: cada envio novo bate no mesmo 400 e tudo o que vem depois fica preso no aparelho. Ordem obrigatória: (1) API aceitando o campo, publicada; (2) só então o app mandando o campo. Vale também para valor novo de enum (`status`, por exemplo).

Mudou o formato de novo (schemaVersion 3)? Faça a mesma coisa: a API resolve a versão pelo cabeçalho (`resolveTutorialSchemaVersion`) e converte para cada versão que ainda tem app instalado.

## Marcadores no texto

Número de limite do plano ou quantidade que depende da conta não vai escrito no texto: vai como marcador, e o app preenche na hora de mostrar a etapa.

| Marcador | Vira | Fonte |
|---|---|---|
| `{{waterGlass}}` | copo da ação rápida na unidade da conta: "250 ml" (métrico) ou "8.5 fl oz" (imperial; "8,5 fl oz" em pt-BR, CP-L1) | `QUICK_WATER_GLASS_ML` formatado por `useUnits().displayVolume`, o mesmo formatador do botão |
| `{{freeAiPerDay}}` | receitas do Pulse AI por dia no plano grátis | `FREE_PULSE_AI_MESSAGES_PER_DAY` |
| `{{freeScansPerMonth}}` | scans do Pantry por mês no plano grátis | `FREE_PANTRY_SCANS_PER_MONTH` |
| `{{missionsPerDay}}` | missões diárias | `DAILY_MISSIONS_PER_DAY` |

Os números ficam em `packages/shared/src/planLimits.ts`, a fonte única que a API e o app também usam para aplicar os limites. Mudou um limite lá, o tour acompanha sozinho.

Escreva exatamente `{{nome}}`, sem espaços. Marcador desconhecido, chave solta (`{{` ou `}}` sobrando) ou marcador vazio deixam o roteiro inválido no schema.

### Como criar um marcador novo

1. Ponha o nome em `TUTORIAL_MARKERS` e o tamanho máximo do valor preenchido em `TUTORIAL_MARKER_MAX_LENGTH` (`packages/shared/src/schemas/tutorial.ts`). O limite do balão é medido com esse tamanho.
2. Se for um número do produto, crie a constante em `planLimits.ts` e use-a também onde a API/app aplicam a regra.
3. Preencha o valor em `apps/mobile/src/features/tutorial/tutorialMarkers.ts` (`buildTutorialMarkerValues`). Valor que depende da conta (unidade, idioma) vem do `TutorialProvider`.
4. **Suba `TUTORIAL_SCHEMA_VERSION`.** O app antigo não conhece o marcador: recusa o roteiro do servidor (schemaVersion maior) e usa a cópia embutida dele, que não tem o marcador. Nunca mostra `{{...}}` cru. Como segunda proteção, se sobrar marcador depois de preencher, a etapa é pulada (`invalidText`).
5. Teste em `packages/shared/src/tutorial/tutorialContent.test.ts` e em `apps/mobile/src/features/tutorial/tutorialMarkers.test.tsx`.

A schemaVersion 1 nunca foi publicada sem marcadores (CP-C2 e CP-C2a saem juntos), então ela já inclui os quatro acima.

## O que acontece com quem já viu o tour

- O progresso fica na conta (`tutorial_progress`): `seenStepIds` são as etapas já tratadas.
- Ao **Concluir** ou **Pular**, todas as etapas que aquela versão do app sabe mostrar entram em `seenStepIds`, inclusive as de condição falsa e as cuja âncora não apareceu. Assim o tour não volta sozinho.
- Na próxima abertura da Home depois de uma atualização, entram só as etapas com id ainda não visto (**modo novidades**), com a abertura `whatsNewIntro`. Sem etapa nova aplicável, nada aparece.
- Etapa que aponta para tela ou âncora que a versão instalada não tem (roteiro do servidor mais novo que o app) **não** entra em `seenStepIds`: aparece como novidade quando a pessoa atualizar o app.
- Mudou só o texto de uma etapa existente: quem já viu não vê de novo (o id é o mesmo). Para mostrar de novo, crie uma etapa com id novo.
- **Elemento que mudou de forma ou de lugar: âncora nova também, não só id de etapa novo** (CP-D2). O servidor entrega o roteiro novo também para quem ainda está no app antigo; com a âncora antiga, o app antigo acharia o elemento antigo e mostraria o texto novo em cima dele. Com âncora nova, o app antigo pula a etapa sem marcá-la como vista e ela aparece depois da atualização. A âncora antiga sai do catálogo e não volta (`tutorialAnchors.test.ts`, "âncoras aposentadas"). Ex.: `home.dailyRecipe` → `home.dailyRecipes` (carrossel) e `pulseAi.pantry` → `pulseAi.pantryTab` (aba).
- **Publique a API antes (ou junto) do app** quando o roteiro ganhar etapas para telas novas: com a API antiga, o app novo recebe o roteiro antigo do servidor (o servidor vence a cópia embutida) e as etapas novas só aparecem depois do deploy.
- **Perfil → Tutoriais** abre a página dos tutoriais. "Tutorial completo" apaga o progresso e começa da primeira etapa (como o antigo "Ver tutorial de novo"). Cada tema roda só as etapas daquele tema que se aplicam à pessoa (sem abertura nem fechamento) e, ao concluir ou pular, marca o tema todo como visto **sem** `status` e **sem** `lastStepId`: não dispensa nem conclui o tour completo, não mexe no ponto de retomada e não é retomado depois de fechar o app. A lista sai do plano (roteiro + condições): tema sem etapa aplicável não aparece; sem rede, sai da cópia embutida.
- Ao fim de qualquer tour, a pilha do Diário volta como estava: a prévia sai sempre, e o que o tour abriu (Minha dieta) sai se a pilha estava na raiz quando o tour começou.

## Geometria do destaque (CP-N3.5)

- **Rolagem:** se a âncora não está inteira na área visível, a tela rola até o topo dela ficar a 20% da área. Âncora mais alta que a área só conta como visível com o topo nessa parte de cima. Antes bastava o topo estar em qualquer ponto, e uma lista com o topo no fim da tela não rolava.
- **Recorte:** a âncora dentro da rolagem é recortada pela área visível dela. O destaque nunca cobre a barra de abas nem o que a rolagem esconde.
- **Âncora fora da rolagem:** se `measureLayout` falha, a âncora não está no conteúdo. Então não rola e não recorta. Antes, um plano B rolava a Home até a altura da barra de abas.

Testes: `tutorialMeasure.cpN35.test.ts`.

## Como testar

- **Automático:** `features/tutorial/*.test.ts(x)` usam um roteiro de teste (`testUtils/tutorialTestKit.ts`), não o real. O roteiro real é testado por `tutorialAnchors.test.ts` e `tutorialMarkers.test.tsx` no mobile (âncoras, telas, marcadores preenchidos) e no shared por `tutorialContent.test.ts` (schema, marcadores, regras de texto). A API testa o serviço (`tutorial.service.test.ts`) e as rotas.
- **No aparelho, tour completo:** Perfil → Tutoriais → Tutorial completo. Um tema: Perfil → Tutoriais → o tema.
- **Modo novidades no aparelho (dev):** adicione uma etapa com id novo no roteiro, suba `contentVersion`, rode a API local e abra o app numa conta que já concluiu o tour.
- **Sem rede:** com o modo avião, o app usa o último roteiro baixado ou a cópia embutida; o progresso fica no aparelho e vai para o servidor quando a rede volta.
- Logs em dev: `[tutorial] etapa pulada: <id> (<motivo>)`. Motivos: `condition`, `route`, `anchorUnknown`, `anchorTimeout`, `duplicate`, `invalidText`.

## Quando o tour abre (e quando não)

- Na Home, uma vez por sessão do app, 0,9 s depois de a Home ficar livre.
- Nunca com folha/modal aberto, celebração de nível, rota de raiz por cima (paywall, Minhas metas, Alergias...) ou alerta do sistema (app `inactive`). Se um desses aparecer no meio, o tour pausa e retoma a mesma etapa.
- Durante o tour, abrir Minha dieta não reabre o convite do card Hoje que a pessoa dispensou (`isTutorialTourActive`).
- Âncora que não aparece em 5 s (tela sem dados, elemento condicional como o seletor Timer/Passo a passo sem receita) é pulada em silêncio.

## Analytics (PostHog)

`tutorial_started` (`mode`: full, whatsNew, review, topic), `tutorial_topic_started` (`topic`, `steps`; CP-N3.5, junto com o `tutorial_started` de modo topic), `tutorial_step_viewed` (`step_id`, `index`, `total`), `tutorial_skipped` (`step_id`, `mode`), `tutorial_completed` (`mode`), `tutorial_step_unavailable` (`step_id`, `reason`). Nenhum dado pessoal.
