# CP-N2.3a — Consertos do teste do bloco 2: suplemento que não desmarca no dia seguinte, segmento que volta para Dia e água offline pelo Diário

Data: 16/12/2026 · Base: `4f770ab` (CP-N2.3) · Status: implementado, não commitado.
Só app. Nenhuma mudança na API nem no shared, nenhuma biblioteca nova, nada novo em log ou no PostHog.

---

## 1. Suplemento marcado ontem continuava marcado hoje

**Causa.** O servidor estava certo: `GET /supplement-stack` calcula `checkedToday` e `consumedTodayCount` pelo dia de hoje. O app guardava a resposta em `['supplementStack']`, **sem a data**, com prazo de 24 h e persistida no aparelho. Na virada do dia a chave era a mesma e o prazo não tinha vencido, então nada buscava de novo e a tela mostrava o check de ontem.

**Conserto.**
- Novo `hooks/useSupplementStack.ts`: a chave passa a ser `['supplementStack', hoje]` (`supplementStackKey(dia)`), com `hoje` vindo de `useToday()`. Leem por ele:
  - o Diário (`DiaryDayView`);
  - o Gerenciar stack (`ManageStackRoute` em `TrackNavigator.tsx`, que agora é exportado para o teste).
- **Atualização otimista** (check/descheck no Diário): o dia vai junto no toque (`localDate` nas variáveis da mutation). A chave, o desfazer em caso de erro e a invalidação usam esse dia, então uma virada no meio do envio não troca de chave.
- **Invalidações** continuam pela raiz `['supplementStack']`, que pega qualquer dia: `diaryInvalidation`, a fila (`reconnectSync`) e o `updateStack` do Gerenciar. As metas (`invalidateAfterGoalChange`) não mexem no stack, nem antes nem agora.
- **Na virada**, enquanto a resposta do dia novo não chega, aparece a lista de ontem **desmarcada** (`placeholderData`), com o check travado. Isso evita a lista vazia piscando e, sem internet na virada, mostra o que o servidor vai mesmo dizer. A resposta de ontem do jeito que estava nunca mais aparece.
- **Volta ao primeiro plano:** `useNutritionDayForegroundRefresh` (o mesmo gatilho do CP-N2.2, pelo AppState) agora relê o stack de hoje junto com o dia.

**Cache:**

| Item | Antes | Agora | Por quê |
|---|---|---|---|
| `SUPPLEMENT_STACK_TTL` | 24 h | **60 s** (igual a `NUTRITION_DAY_TTL`) | A resposta é um dado "do dia". Quem marca invalida, e 60 s cobrem um check feito em outro aparelho ao reabrir a tela. |
| Chave | `['supplementStack']` | `['supplementStack', hoje]` | O check é do dia. |
| Persistência | qualquer chave, até 30 dias | **só a chave de hoje** (`isTodaySupplementStackKey` em `queryClient.ts`), prazo `NUTRITION_DAY_PERSIST_MAX_AGE` (7 dias, o mesmo dos dias recentes do Diário) | A chave de um dia que passou nunca mais é lida. Manter a de hoje preserva o uso offline (abrir o Diário sem rede e ver o stack). |
| Conferência ao restaurar | nenhuma (`null`) | `isSupplementStackData` em `persistedQueryValidation.ts`, campo a campo, seguindo o tipo `SupplementStackItem` | O shared não tem o schema da **resposta** (só o da entrada do PUT). Adicioná-lo mexeria no shared, então a conferência ficou no app. Quando o shared ganhar o schema, é só trocar por `matches(...)`. |
| `CACHE_SCHEMA_VERSION` | 4 | **5** | Mudaram o formato da chave e `PERSISTED_QUERY_MAX_AGES`. Sem subir, a entrada antiga (sem data) seria restaurada e ficaria guardada sem nenhuma tela ler. Custo: na primeira abertura depois da atualização, o app começa sem cache (offline, mostra vazio até a rede voltar), como nas versões anteriores. |

**Também no Diário:** o check de suplemento **não tem fila**, porque vai direto ao servidor. Antes, sem internet, ele marcava e desmarcava sozinho, sem aviso. Agora mostra "Esta ação requer conexão" e não marca. Se o servidor recusar, aparece a mensagem do erro em vez de desfazer em silêncio.

## 2. Criar ou abrir lista de compras voltava para o segmento Dia

**Causa.** `DiaryScreen` usava `useFocusEffect`, e a limpeza dele (confirmar o apagar e voltar a Dia) rodava em **qualquer** perda de foco. Abrir o detalhe da lista, o Gerenciar stack (mesma pilha), o Upgrade ou o Relatório (pilha raiz, por cima) também tira o foco.

**Conserto.** Novo `navigation/useLeaveAppTab.ts`: ouve o evento `state` do **navegador das abas** (achado por `getAppTabsNavigation`, sem contar níveis) e chama a saída só quando a aba selecionada deixa de ser `Track`.
- Por que não o `blur` da rota da aba: o React Navigation repassa o blur do pai aos filhos, então abrir o Upgrade na raiz também dispararia.
- Por que não conferir o estado da pilha: abrir o Upgrade não muda a pilha do Diário, e o problema continuaria.
- O evento `state` sai a cada troca de aba, com ou sem foco. Uma troca de aba feita de dentro de uma tela por cima também conta.

**Apagar pendente (Desfazer):**
- Confirmado ao **trocar de aba** e em **segundo plano**, como antes. Ao desmontar também.
- Ao abrir uma tela da pilha ou por cima, **a janela é mantida**. O toast é global e o relógio de 5 s do `diaryUndo` continua correndo. Confirmar ali só encurtaria o Desfazer de quem foi, por exemplo, gerenciar o stack.

**Uma decisão para você conferir:** se a pessoa troca de aba com o **detalhe de uma lista aberto**, o apagar é confirmado, mas o segmento fica em Listas. A pilha da aba é mantida, então na volta ela vê o detalhe e, ao fechar, a lista de onde veio. Voltar para Dia por baixo do detalhe faria o "voltar" cair num lugar inesperado. Se preferir Dia mesmo assim, é uma linha em `DiaryScreen.tsx`.

## 3. Água sem internet pelo Diário não entrava na fila

**Causa.** O Diário passava `onLogWater` → `logWaterOrQueue` (certo). Mas o botão é do componente antigo `components/track/HydrationSection.tsx`: sem internet, ele mostrava "ação requer conexão" e **retornava antes** de chamar `onLogWater`. Os testes do N2.3 chamavam a mutation direto, sem tocar no botão.

**Conserto.**
- O botão **sempre** chama `onLogWater`, e quem decide entre enviar e guardar na fila é o `logWaterOrQueue`. O aviso "Salvo — será enviado quando houver internet" vem do Diário. Saíram o toast de conexão e o retorno antecipado.
- A animação continua. A **nuvem riscada** ao lado do "+250 ml" continua também: agora quer dizer "guardado no aparelho" e não impede nada.
- O critério de offline do componente passou a ser o mesmo da fila: desconectado **ou** internet inalcançável.
- `HydrationSection` só é usado no Diário.

**Outros botões com bloqueio offline** (procurei `isConnected` e `actionRequiresConnection` no app):

| Onde | O que faz sem internet | Situação |
|---|---|---|
| `HydrationSection` (Diário) | bloqueava a água | **corrigido** (este bug) |
| `QuickActionTrigger` (Home, água) | já ia para a fila | ok; só a nuvem usa `isConnected` sozinho (cosmético, não mexi) |
| `WaterForm` / `QuickLogForm` (painel +) | fila | ok |
| `BlendScreen` | fila (decide por `isConnected`; sem internet com Wi-Fi conectado, tenta, dá erro de rede e vai para a fila) | ok |
| Check de suplemento (Diário) | marcava e desmarcava em silêncio | **corrigido**: avisa antes |
| `ManageStackScreen`, `ShoppingListsScreen` (criar, renomear, apagar), `FavoritesListScreen`, `RecipeCard` (favoritar), `DiaryEditSheet` (editar), copiar | bloqueia com aviso | correto: não têm fila (editar e copiar por decisão do N2.3) |

## 4. Problema do mesmo tipo encontrado: missões do dia

As missões da Home (`['dailyMissions']`) têm o mesmo desenho que causou o bug 1:
- chave **sem data**;
- guardadas no aparelho;
- a Home fica montada nas abas.

Depois da meia-noite, ou ao voltar ao app de manhã, as missões de ontem (com "concluída") ficavam na tela até algum registro invalidar.

**Conserto mínimo, sem mexer na Home:** `useNutritionDayForegroundRefresh` relê as missões na volta do segundo plano **e** na virada do dia com o app aberto (pelo `useToday`). Ponto em aberto: se o app abrir **sem internet** no dia seguinte, as missões de ontem continuam até a rede voltar. A solução definitiva é dar data à chave, como no stack. Deixei para um CP próprio, porque mexe na Home, no observador de celebrações e na versão do cache.

## 5. Riscos que ficam (não corrigidos aqui; pedem API ou decisão)

1. **Fuso do aparelho × fuso da conta.** O "hoje" do app (chave do stack, `useToday`) é o do aparelho. O check e o `checkedToday` do servidor usam o fuso da conta. Os dois se alinham quando o `timezone.service` sincroniza ao voltar ao app. Numa viagem, até essa sincronização, o check pode cair num dia e a tela mostrar outro. O gráfico de 7 dias do `HydrationSection` também usa o fuso da conta.
2. **O check de suplemento não manda `localDate` nem id de envio.** Um toque às 23:59:59 que chega depois da meia-noite conta no dia novo. Sem id, não dá para pôr o check na fila offline com segurança. As duas coisas pedem mudança na API.
3. **Streak e XP do perfil** (`userProfile`, prazo de 15 min) não são relidos na virada do dia. O número pode ficar defasado até 15 min ou até o próximo registro.

## 6. Testes

| Arquivo | O que prova |
|---|---|
| `components/diary/diaryFixes.cpN23a.test.tsx` | Diário real, botões reais, relógio do app sob relógio falso, fila real. **Bug 1:** marcado em D → na virada para D+1 a chave muda, a busca nova sai e o item aparece desmarcado (servidor de D+1); otimista continua; Gerenciar stack lê a mesma chave (uma busca só); sem internet avisa e não marca. **Bug 3:** sem internet, tocar no **botão** põe o copo na fila com o dia aberto (hoje e dia passado), aparece "Aguardando envio" e não sai o aviso de conexão; com internet, envio normal. |
| `screens/DiaryScreen.segment.cpN23a.test.tsx` | Navegadores reais (raiz → abas → pilha do Diário). Listas → abrir ou criar lista → voltar = Listas; Listas → Upgrade → voltar = Listas; Dia → Gerenciar ou cadeado de copiar → voltar = Dia; Progresso → Relatório → voltar = Progresso; Listas → aba Home → voltar = Dia, com o apagar confirmado; troca de aba com o detalhe aberto. |
| `config/persistedQueryValidation.test.ts` | Só o stack de hoje vai para o aparelho; conferência do formato guardado. |
| `config/cacheSchemaVersion.test.ts` | Retrato da versão 5. |
| `hooks/useNutritionDayForegroundRefresh.test.tsx` | Volta do segundo plano relê dia, stack e missões; virada do dia relê as missões; só `inactive` não relê nada. |

**Os testes pegam os bugs:** com o código antigo, os testes de cada bug **falham**. Conferi trocando temporariamente o `HydrationSection`, o `DiaryScreen` e a chave/prazo do stack pelas versões do `4f770ab`.

**Verificação:**

| Passo | Resultado |
|---|---|
| typecheck (shared, API, mobile) | limpo |
| lint (3 workspaces) | limpo |
| suíte do shared | 242/242 |
| suíte da API | 2111/2111 |
| suíte do mobile | 122 arquivos, 1674/1674 |

## 7. Roteiro no aparelho

**Suplemento (bug 1)**
1. Marque um suplemento no Diário.
2. Ajuste o relógio do aparelho para 23:58 (ou espere a meia-noite) com o app aberto no Diário.
3. Depois da virada: o item aparece desmarcado na hora e continua desmarcado depois que a resposta chega.
4. Abra o Gerenciar stack: mesma lista.
5. Mande o app para o segundo plano, marque o suplemento em outro aparelho e volte: o check aparece.
6. Sem internet, toque no suplemento: aparece "Esta ação requer conexão" e ele não marca.

**Segmento (bug 2)**
1. Listas → abrir uma lista → voltar: continua em Listas.
2. Listas → criar lista → voltar: continua em Listas.
3. Dia → Gerenciar stack → voltar: Dia.
4. Progresso → Relatório semanal → fechar: Progresso.
5. Listas → aba Home → aba Diário: Dia.
6. Apague um registro, abra o Gerenciar stack e volte em menos de 5 s: o "Desfazer" ainda funciona. Apague outro e troque de aba: o registro some de vez.

**Água offline (bug 3)**
1. Modo avião, Diário de hoje → "+ água": aparece "Salvo — será enviado quando houver internet", a nuvem riscada e o copo com "Aguardando envio".
2. Repita num dia passado (seta para trás): o copo pendente aparece naquele dia.
3. Desligue o modo avião: os copos são enviados, o selo some e o total soma.
4. Com internet: "+ água" grava direto.

**Missões (item 4)**
- Com a Home aberta, passe da meia-noite (ou volte ao app de manhã): as missões do dia novo aparecem.
