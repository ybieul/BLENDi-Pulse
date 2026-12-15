# CP-N2.2 — Anéis da Home pelo dia inteiro e botão "+ Registrar"

Base: `d78baf8`. Nada commitado. A API ganhou testes; a única mudança de comportamento é o `macroMismatch` (seção 5, item 3), que vem do shared; nenhuma biblioteca nova.

## 1. Home

- Home e Diário leem a **mesma** query (`hooks/useNutritionDay.ts`, `GET /nutrition/day`). Um registro em qualquer lugar atualiza os dois, e os anéis passam a somar comida, blends e suplementos, com a meta do dia.
- **Anel de calorias** (grande): "X kcal restantes"; na meta, comemora; acima dela, "X kcal acima" em âmbar, nunca vermelho e sem comemoração. Proteína, carboidratos e gordura são anéis menores; a água continua.
- Durante a janela do Desfazer, o item apagado já sai da soma da Home, como no Diário.
- Só o perfil segura a tela. Se o dia não carregar, aparece "Tentar de novo" no lugar dos anéis e o resto da Home funciona.
- Erro ao registrar água agora avisa.

## 2. Como o Blend saiu da barra

A rota `Blend` **continua dentro das abas**; só o botão dela virou o "+ Registrar" (`navigation/RegisterTabButton.tsx`). Por isso:

- todo `navigate('Blend', …)` continua válido, com os mesmos parâmetros;
- a tela não desmonta ao sair, então o timer segue contando;
- `getAppTabsNavigation`, que procura as abas pela rota `Blend`, não mudou.

| Quem abre o Blend | Situação |
|---|---|
| Home (receita), QuickActionTrigger (repetir o último e abrir) | igual |
| PulseAI, Pantry Scanner, Favoritos (receita e favorito) | igual |
| Notificações (duas rotas em `notifications.service.ts`, lista em `App.tsx`) | igual |
| Tutorial (`tutorialScreens.ts`) | igual; âncoras e textos não mudaram |
| "+ Registrar" (`RegisterProvider.tsx`) | novo: opção Blend, timer rodando ou avaliação pendente |

Sem aba, a tela ganhou um cabeçalho com voltar, que leva à última aba usada. O voltar do Android faz o mesmo, menos com o tutorial aberto. Timer, passos, avaliação e envio não mudaram. Mudaram só duas coisas em volta deles:

- depois de gravar, o app recarrega tudo o que o blend afeta (dia, missões, históricos e relatório);
- se o Painel estiver aberto quando o timer acabar, a avaliação espera ele fechar, porque o iOS não mostra duas janelas e o blend só é gravado depois dela.

## 3. Painel e formulários (`features/register/`)

- **Uma folha só**, que troca de passo: Registro rápido, Água, Blend, todos do mesmo tamanho. As próximas opções (blocos 3 e 5) estão só em comentário, em `RegisterMenu.tsx`.
- **Registro rápido:** nome opcional, refeição sugerida pela hora, macros e calorias. Calorias vazias são calculadas (P×4 + C×4 + G×9) e mostradas antes de salvar. Fora da tolerância, só avisa.
- **Água:** "+1 copo" num toque, ou outra quantidade em ml ou fl oz.
- **"+" em cada refeição do Diário**, que abre o registro rápido naquela refeição e naquele dia.
- **Sem internet:** avisa e mantém o que foi digitado. Não há fila para registro manual (CP-N2.3).
- **Sem duplicar:** o id do envio nasce com a folha e vale para todas as tentativas. Se a primeira foi gravada sem a resposta chegar e a pessoa corrigiu algo, o app corrige o registro gravado.
- **Privacidade:** o PostHog recebe só `meal_logged { source: 'manual' }`.

## 4. Schemas novos no shared

- `userProfile.ts`: `userProfileSchema` e `userProfileResponseSchema` (`GET /users/me`).
- `dailyMission.ts`: `dailyMissionSchema` e `dailyMissionItemSchema` (`GET /daily-missions`).

São usados no teste de contrato da API, nos tipos do app e na conferência do cache guardado no aparelho. `CACHE_SCHEMA_VERSION` foi para **3**, porque saíram `blendLogsToday` e `hydrationToday`. Na primeira abertura após atualizar, o app recarrega do servidor.

## 5. Decisões do Gabriel depois da primeira entrega

1. **Água no Painel** abre um segundo passo. Aceito.
2. **"+" com blend por avaliar:** vai direto ao Blend com o timer contando **ou** vencido sem avaliação. Deixa de ir quando o blend entrou na fila de envio ou foi recusado de vez pelo servidor: a tela do Blend fica sem botões nesses casos, e o "+" prenderia a pessoa lá (`hasUnfinishedBlend`, `wasBlendHandedOff`).
3. **Só calorias** (proteína, carboidratos e gordura vazios ou zero) não mostra o aviso de kcal × macros, no app nem no servidor (`macroMismatch: false`). Com qualquer macro, a regra é a mesma. A conta é feita na leitura, então vale também para registros antigos.
4. **Calorias calculadas acima de 5.000** são recusadas. Aceito.
5. **Diário não relê a cada foco.** Aceito. Ao voltar do segundo plano, o app relê o hoje e o dia aberto (`useNutritionDayForegroundRefresh`), para pegar registros de outro aparelho. Usa o `AppState`: ligar o `focusManager` faria o app reler todas as queries vencidas. Abrir só a Central de Controle no iOS não dispara a releitura.

## 6. Problemas relacionados

### Corrigidos
- **Metas antigas na tela:** mudar objetivo, corpo ou metas não recarregava o dia em todas as telas. Agora as três usam `invalidateAfterGoalChange`.
- **Missões desatualizadas ao voltar a internet:** agora são relidas.
- **Erro invisível na edição do Diário:** o aviso saía atrás da folha. Agora aparece dentro dela.
- **"+" preso no Blend:** `isTimerRunning` continua ligado após o tempo acabar se a gravação falhar. O botão confere se o blend já foi entregue, não só essa marca.

### Encontrados e não corrigidos (a tela do Blend não podia mudar)
| Problema | Efeito |
|---|---|
| Falha de gravação com internet deixa a tela concluída sem botões; ao reabrir o app, a avaliação volta com id novo | **Possível blend duplicado**, porque o primeiro já está na fila |
| `activeFavoriteId` não é limpo quando chega uma receita que não é favorita | O blend seguinte pode contar para o favorito errado |
| A receita pode ser trocada com o timer rodando | O blend é gravado com a receita nova |
| `useKeepAwake` vale enquanto a tela estiver montada, e ela nunca desmonta | Depois de abrir o Blend uma vez, o aparelho não apaga a tela no resto da sessão |

### Para lembrar
- `GET /blend-logs/today` e `GET /hydration-logs/today` ficaram sem uso neste app, mas versões antigas ainda as chamam. Não remover agora.
- Blends "Aguardando envio" não entram nos anéis até o servidor receber.
- `blendiModel` é lista fechada no schema: ao entrar o Burst, subir `CACHE_SCHEMA_VERSION`.
- O âmbar tem contraste baixo no tema claro; o texto "acima" diz a mesma coisa sem depender da cor.
- `claude/contador-calorias-plano-mestre.md`, citado no prompt, não está no disco.

## 7. Verificação

- `pnpm typecheck`: shared, api e mobile ok.
- `pnpm lint`: shared, api e mobile ok.
- shared: 228/228. API: 2056/2056. Mobile: 115 suítes, 1583/1583.
- O Jest do mobile avisou, no fim, que um processo não encerrou sozinho (timer aberto em algum teste). Não investiguei a origem; nenhum teste falhou.
- Testes novos: `profileAndMissions.cpN22.test.ts` (shared), `profileAndMissions.contract.cpN22.test.ts` (API), `register.cpN22.test.tsx`, `HomeScreen.cpN22.test.tsx`, `useNutritionDayForegroundRefresh.test.tsx` e `blendLog.handOff.cpN22.test.ts` (app).

**Não testado:** aparelho, simulador e API ao vivo.

## 8. Roteiro no aparelho

1. Home: anel com "kcal restantes" e os mesmos números do Diário. Claro e escuro.
2. "+ Registrar" → Registro rápido: digitar só os macros, conferir a caloria calculada e salvar. Home e Diário sobem juntos.
3. Digitar calorias que não batem com os macros: avisa e deixa salvar. Só calorias, sem macros: não avisa.
4. Passar da meta: "X kcal acima" em âmbar.
5. Modo avião: salvar avisa e mantém os campos. Ligar a rede e salvar de novo: um registro só.
6. Água: +1 copo e outra quantidade, em ml e em fl oz.
7. Diário de ontem, "+" no almoço: a folha diz o dia, e o registro cai em ontem.
8. Iniciar um blend, voltar e tocar "+": volta ao Blend com o tempo certo. Fechar o app com o timer rodando, reabrir depois do fim e tocar "+": vai ao Blend e pede a avaliação.
9. **iPhone:** abrir o Painel pelo "+" de uma refeição com o timer quase no fim. Ao fechar a folha, a avaliação aparece.
10. Abrir o Blend por Favoritos, PulseAI, scanner e notificação; o voltar leva à última aba. No Android, testar também o voltar do sistema.
11. Trocar o objetivo no Perfil: a meta muda na Home e no Diário. Com dois aparelhos, registrar em um, mandar o app do outro para o segundo plano e voltar: o registro aparece.
12. Refazer o tutorial até o fim, com atenção à etapa do Blend.
13. VoiceOver/TalkBack: "Registrar" na barra, as três opções e os avisos da folha.
