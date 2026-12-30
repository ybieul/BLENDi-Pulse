# Roteiro de teste no aparelho — redesign completo (R0 a R9)

Um roteiro só para conferir o redesign inteiro num aparelho de verdade. Ele junta os roteiros dos relatórios do R1, R2 e R3 e acrescenta o que o R9 mudou: listas de compras, folhas, avisos, balão do tutorial e o fundo único.

Tudo o que os testes automáticos já conferem (cores do tema, rótulos, contraste dos tokens, âncoras do tutorial, guarda do app inteiro) fica de fora. Aqui entra o que só dá para ver na tela: toque, teclado, animação, leitor de tela, fonte do sistema e o desenho.

## Antes de começar

- [ ] **Build nativo**, não Expo Go. No Android o Expo Go não roda o plugin de fontes (R0), e a Syne e a DM Sans caem no Roboto. Use o build de desenvolvimento ou de preview que você já usa.
- [ ] Dois aparelhos: **iPhone** (de preferência um com Face ID e um com botão Home) e **Android**.
- [ ] Uma conta **grátis** e uma **Pro**. A Pro pode ser a do sandbox.
- [ ] VoiceOver (iPhone) e TalkBack (Android) já configurados, para a passada do leitor de tela.

## As passadas

Faça o roteiro inteiro na **passada 1**. Nas outras, repita só os itens marcados com a letra da passada.

| Passada | Como | Itens |
|---|---|---|
| 1 | Tema **claro**, português, fonte normal, iPhone | todos |
| 2 | Tema **escuro**, português, fonte normal, Android | todos |
| E | App em **inglês** (tela menor que tiver) | os marcados **(E)** |
| F | **Fonte do sistema no máximo** | os marcados **(F)** |
| L | **Leitor de tela** ligado | os marcados **(L)** |

Ao terminar uma passada, anote o aparelho e a versão do sistema no fim deste arquivo.

---

## 1. Instalar e abrir

- [ ] Abre sem tela branca. O splash mostra "BLENDi Pulse" e o indicador de carregando no rosa do tema.
- [ ] Desligue a internet com o app aberto. A faixa vermelha "Sem conexão com a internet" desce no topo, e o texto fica legível no claro e no escuro. **(L)** O leitor anuncia a faixa.
- [ ] Ligue a internet de novo. A faixa fica verde ("Conexão restaurada — sincronizando...") e some sozinha em uns 2,5 s. **(L)** O leitor anuncia a volta.
- [ ] **Toasts.** Um erro (ex.: trocar a foto do Perfil sem internet ou com falha) mostra o toast com borda e ícone vermelhos, legível no claro e no escuro. Avisos e sucessos (ex.: "precisa de internet", "salvo") continuam neutros, sem ícone. No Android, os toasts curtos são os nativos do sistema e não têm cor, como antes. **(L)** O leitor anuncia o texto, igual a antes.
- [ ] Com o app aberto, uma notificação recebida aparece como toast no topo por uns 4 s e some ao tocar, como antes.

## 2. Entrada: login e cadastro

- [ ] **Login.** O rótulo fica acima do campo, aparece o ✓ verde com um e-mail válido e dá para mostrar e ocultar a senha. **(L)** O erro de senha é anunciado.
- [ ] iOS: o botão da Apple é branco no escuro e preto no claro. O Google tem o "G" colorido, e os dois têm a mesma altura. No Android aparece só o Google.
- [ ] **Esqueci a senha → Código → Nova senha.** O voltar tem nome no leitor. As seis caixas aceitam colar e o preenchimento automático do iOS. O erro balança e o "Reenviar" libera depois de 60 s. Na nova senha aparecem o medidor de força e o aviso de sucesso (falado). **(L)**
- [ ] **Cadastro.** A barra mostra "1 de 2", o medidor de força funciona e os links dos termos e da privacidade abrem. No Android o teclado não cobre "Confirmar senha". **(F)**

## 3. Onboarding

- [ ] Os 8 passos: a barra e o "N de M" estão certos, o voltar funciona em cada passo e o "Continuar" fica fixo embaixo. **(E)**
- [ ] A opção marcada fica nítida nos dois temas.
- [ ] **Corpo e Macros.** Trocar métrico ↔ imperial limpa os campos, e a unidade fica dentro do campo. Com Weight Loss o objetivo de peso fica travado (esmaecido e lido como desabilitado). O "Próximo" do teclado segue a ordem peso → altura → data. **(F)**
- [ ] **Consentimento.** O texto é o mesmo de antes. Aceitar e recusar mostram "ocupado" enquanto enviam, e o erro de rede aparece no aviso.
- [ ] **Montando o plano.** O anel gira, os passos marcam, os fatos trocam e o app segue sozinho no mesmo tempo de antes. **(F)**

## 4. Home

- [ ] A saudação ocupa 2 linhas. O hero (kcal, barras de macro, gota de água) muda quando você registra algo. O ⓘ abre o guia. **(E)**
- [ ] Com dieta Pro e tipo de dia hoje, o overline mostra "Seu dia · <tipo>". Sem tipo, só "Seu dia".
- [ ] A semana da sequência mostra hoje em destaque. Missões, Quick Start, receita, geladeira e banner de metas aparecem.
- [ ] Concluir uma missão: o bloco fica verde, aparece o ✓ e o anel completa. O toast verde "+N XP — Missão Completa!" desce do topo. **(L)** O leitor anuncia o XP.
- [ ] **Receita do dia → tocar no card** (R9): a folha do kit abre com alça, título e ✕, os chips de macro, os ingredientes em lista e os passos numerados. "Iniciar blend" e "Não tem esses ingredientes? Fotografe sua geladeira" funcionam. Tocar fora fecha. **(F)** **(L)** O ✕ e o véu têm nome.
- [ ] Sem internet, com algo na fila: a linha "N registros aguardando envio" aparece abaixo das ações rápidas. Ao tocar, a folha lista tipo, dia e hora. "Tentar enviar agora" sem internet mostra o aviso. **(L)** A linha é lida como botão.

## 5. Registrar (o "+")

- [ ] O "+" no centro da barra tem anel e sombra, e a aba ativa fica legível nos dois temas.
- [ ] "Seguir a minha dieta" aparece em destaque, numa grade 2×N. A cota "N de M" só aparece no grátis. Os subtítulos ficam em até 2 linhas. **(E)**
- [ ] Grátis: "Copiar de outro dia" com cadeado abre o paywall. Pro: abre "Copiar de qual dia?" (R9: folha do kit, dias em lista, "Cancelar" embaixo), e escolher ontem copia para hoje.
- [ ] Registro rápido, água, alimento meu e refeição salva: abrem, salvam e fecham como antes. A roda de horário (R9: folha do kit) confirma a hora escolhida.
- [ ] Toast de "Registro apagado" ou de "Salvo localmente" (R9): cartão na cor da folha do tema, e não mais vermelho para tudo. A ação "Desfazer" funciona. **(L)** O aviso é anunciado.

## 6. Diário

- [ ] **Fundo** (R9): o brilho do kit no topo, sem a Aurora. Dia, Progresso e Listas usam o mesmo fundo.
- [ ] **Dia.** Segmentado Dia | Progresso | Listas. O hero mostra "de X kcal" e a pílula faltam/acima. As refeições vêm em cartões com kcal; o "+" da refeição funciona e arrastar apaga. Água: 10 copos e "+250 ml" offline e online. Stack: check quadrado.
- [ ] **Dia de dieta** (R9): "Marcar" e o tracejado da refeição planejada nas cores do tema. A folha de marcar mostra os cadeados e o ✓ nas cores novas.
- [ ] Dados antigos do cache: "Atualizado há Nh" aparece no canto do cartão. Depois de 1 dia vira "Atualizado ontem", em âmbar, e a partir de 2 dias vira "Atualizado há N dias" (ainda âmbar). O texto não encosta no conteúdo do cartão. **(F)**
- [ ] **Progresso.** Desenho igual ao aprovado. Só o fundo mudou um pouco (decisão 2). Os cadeados das pílulas de período e do bloqueio são os mesmos desenhos.
- [ ] **Relatório semanal.** Voltar, compartilhar ou cadeado, setas de semana: os mesmos desenhos. Grátis: tocar no bloqueio e em compartilhar abre o paywall.

## 7. Listas (Diário → Listas) — novo no R9

- [ ] As 3 entradas (Minha dieta, Meus alimentos, Refeições salvas) aparecem com ícone em quadrado e status. **(L)**
- [ ] **Listas de compras.** Título grande; um cartão por lista com carrinho, nome, data e a etiqueta de itens; "…" ao lado do cartão (**(L)** "Opções da lista <nome>").
- [ ] Criar lista: a folha abre com o teclado, o campo "Nome da lista" e o "Criar". No grátis, no limite, o "+" abre o paywall (`quota_exhausted`). Renomear, arquivar e apagar pelo "…". A seção "Arquivadas" abre e fecha (**(L)** expandido/recolhido).
- [ ] **Detalhe da lista.** As seções "Comprar" e "No Carrinho". Marcar um item leva para "No Carrinho" riscado. A lixeira fica fora do check (**(L)** "Remover <item>"). As ações do topo ("Limpar comprados", "Importar dos Favoritos") ficam à direita.
- [ ] O rodapé com "Item", "Quantidade" e o "+" fica acima do teclado, e a lista rola por baixo sem esconder o último item. **(F)**
- [ ] Offline: marcar um item salva localmente (toast neutro, sem ícone). Apagar offline mostra o toast de erro (borda e ícone vermelhos) e volta o item, como antes.
- [ ] **Importar dos favoritos.** Escolher a receita, marcar os ingredientes e "Adicionar". O voltar volta para as receitas.
- [ ] **Adicionar à lista** (a partir de uma receita do Pulse AI): com uma lista só, adiciona direto. Com várias, a folha pede a lista. "Criar lista" funciona.

## 8. Dieta

- [ ] **Minha dieta.** "‹ Listas", o hero com totais e diferença, os cartões das refeições com hora e A/B/C, o menu "…", "+ Adicionar refeição" e Salvar.
- [ ] **Editor de refeição.** Nome e hora lado a lado, a roda de horário abre, as abas de opção têm a estrela na referência, Total/Por alimentos e ⓘ. O Salvar fica visível com o teclado aberto. **(F)**
- [ ] Folhas da dieta (R9: alça, título e ✕ do kit): abrem e fecham. Fechar e já abrir outra ação continua funcionando.
- [ ] O ✓ nos chips "Vale para", com o cadeado tendo prioridade. Alimentos meus, refeições salvas, tipos de dia e desvio funcionam.

## 9. Metas (Perfil → Metas)

- [ ] "‹ Perfil" e os 3 modos em cartões com rádio.
- [ ] Modo BLENDi: grade 2×2 editável. Tocar no quadro abre o teclado, o "Próximo" avança na ordem e o erro aparece embaixo do quadro. A barra do teclado numérico (iOS, R9) usa as cores do tema.
- [ ] Modos dieta e manual: os 4 quadros só de leitura mudam com a base ou com o que se digita. Aparecem o aviso do piso em âmbar e os tipos de dia (Pro) ou o cadeado (grátis).
- [ ] Sem internet: os modos ficam travados e o marcado continua nítido.

## 10. Pulse AI

- [ ] **Fundo** (R9): o do tema com o brilho do kit atrás do seletor e das duas abas, sem emenda e sem piscar ao trocar de aba.
- [ ] Nova conversa, histórico e favoritos. O selo mostra "9+" com 10 ou mais favoritos. As sugestões quebram linha com fonte grande. **(F)**
- [ ] As confirmações de idade e alergia: o véu não fecha. "Como usar" abre.

## 11. Pantry

- [ ] Permissão negada e concedida. Foco ao tocar.
- [ ] Fechar a última prévia (alvo de 44 pt).
- [ ] A lista com "Outros itens", adicionar e remover. Gerar com e sem scans restantes, e regenerar.

## 12. Blend

- [ ] Abrir de cada aba e conferir o voltar. Overline com e sem liquidificador.
- [ ] Timer até o fim (anel verde + ✓), ±5 e modo Passos com Pulsar. **(F)** Os dígitos cabem no anel.
- [ ] Avaliação com estrelas e lembrete de limpeza. **(L)**

## 13. Perfil

- [ ] Herói, nível (tocar abre a folha com a barra certa) e conquistas (tocar abre o detalhe).
- [ ] Interruptores. **(L)** O leitor diz ligado ou desligado.
- [ ] Editar nome, alergias e metas. Excluir conta: só abrir, digitar a confirmação e cancelar.
- [ ] **Grátis** (R9): o card de upgrade mostra as **3 primeiras** vantagens do paywall (Opções B e C, Metas por tipo de dia, Histórico completo), e não mais os 3 textos antigos. **(E)**
- [ ] **Pro**: a linha do plano aparece no lugar do card.
- [ ] Completar perfil (conta sem corpo real): os campos vêm pré-preenchidos, o Salvar fica fixo embaixo e volta ao Perfil com o toast.

## 14. Paywall

- [ ] Abrir de cada gatilho: Pulse AI, Pantry, dieta, relatório, Perfil e listas de compras.
- [ ] Topo plum com o texto legível ao rolar. **(F)**
- [ ] As **6 vantagens**, na mesma ordem e com os mesmos textos das 3 do Perfil.
- [ ] O anual vem marcado com o selo de economia, o preço da loja e o equivalente mensal.
- [ ] Comprar no sandbox, Restaurar, e Termos e Privacidade abrindo. **(L)** O fechar tem nome.

## 15. Tutorial

- [ ] Perfil → Tutoriais → tour completo. Os balões (R9: na cor da folha do tema, com borda e sombra) apontam para os mesmos elementos na Home, na barra, no Diário, em Minha dieta e no Perfil.
- [ ] O contorno do recorte é rosa e o véu escurece bem nos dois temas.
- [ ] "Pular", "Voltar" (desligado na 1ª etapa) e "Próximo"/"Concluir" funcionam, e o contador "N de M" está certo. **(E)** **(F)** Os botões não cortam.
- [ ] **(L)** A cada etapa o foco vai para o texto do balão, que é lido com o contador.
- [ ] Um tour por tema (ex.: Dieta). A página fecha antes do tour começar.
- [ ] Com uma folha aberta (fila, cópia, receita do dia), o tour pausa. Ao fechar, continua.

## 16. Tela de erro (se aparecer)

- [ ] Se algum erro de tela acontecer, a tela "Ocorreu um erro inesperado." usa o ícone de alerta e o botão "Tentar novamente" do kit, nos dois temas. **(L)** A mensagem é anunciada.

---

## Registro das passadas

| Passada | Aparelho e sistema | Data | Quem | Problemas encontrados |
|---|---|---|---|---|
| 1 — claro, pt, iPhone | | | | |
| 2 — escuro, pt, Android | | | | |
| E — inglês | | | | |
| F — fonte máxima | | | | |
| L — leitor de tela | | | | |
