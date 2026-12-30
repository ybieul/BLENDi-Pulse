// CP-C2 — Roteiro do tutorial guiado: FONTE ÚNICA.
//
// O backend serve este arquivo em GET /tutorial e o app usa a mesma cópia
// embutida quando o servidor não responde. Nenhum texto de etapa fica nas
// telas. Como adicionar uma etapa: docs/tutorial/README.md.
//
// Regras do texto (Jon): sem travessão, sem exclamação, Title Case nos
// títulos em inglês, dizer o que o produto faz, números de nutrição como
// estimativa, texto neutro para quem não tem BLENDi. Os testes do roteiro
// (packages/shared/src/tutorial/tutorialContent.test.ts) checam essas regras.
//
// Ordem: segue a posição dos elementos de cima para baixo em cada tela, para
// o tour não ficar subindo e descendo a rolagem. `order` com folga de 10.
// CP-N3.5: os temas seguem a ordem de TUTORIAL_TOPICS (home 10-99, register
// 100-199, diary 200-299, diet 300-419, blend 420-499, pulseAi 500-599,
// profile 600-999; fechamento em 1000). Toda etapa tem `topic`.
import type { TutorialContentInput } from '../schemas/tutorial';

/**
 * CP-N3.5 — Ids que já saíram do roteiro. Nunca voltam (nem com outro
 * sentido), e a API continua aceitando-os no PATCH do progresso: um build
 * antigo que ainda mostra a etapa não perde o "visto" (senão o modo novidades
 * reabriria a cada sessão). Ao tirar uma etapa do roteiro, o id vem para cá.
 */
export const TUTORIAL_RETIRED_STEP_IDS = ['home.dailyRecipe', 'pulseAi.pantry', 'pulseAi.pantryPro', 'home.rings', 'me.goals'] as const;

export const TUTORIAL_CONTENT: TutorialContentInput = {
  schemaVersion: 2,
  // 2 (CP-C2a): marcadores nos textos, Pulse AI ilimitado no Pro, Passo a
  // passo explicado no timer.
  // 3 (CP-D2): receitas do dia para deslizar e abrir, card da geladeira na
  // Home e Pantry Scanner como aba do Pulse AI. Etapas com id novo (o modo
  // novidades mostra a quem já viu o tour); os ids antigos home.dailyRecipe,
  // pulseAi.pantry e pulseAi.pantryPro saíram e não podem ser reaproveitados.
  // 4 (CP-N3.5): schemaVersion 2 (tema por etapa, hasDiet/noDiet). Etapas
  // novas de Registrar, Diário, Minha dieta (card Hoje, Listas, tela Minha
  // dieta, prévia do editor) e Blend partindo do Registrar; textos revisados
  // de home.welcome, home.rings, track.history, track.shoppingLists,
  // me.goals, me.replay e end.done; `order` renumerado por tema. Nenhum id
  // saiu. Builds antigos recebem a conversão toLegacyTutorialContent.
  // 5 (CP-R1): o hero da Home trocou os anéis de macro por barras (card do
  // dia com calorias, barras de macro e água). Regra do CP-D2: âncora que
  // muda de forma se aposenta. home.rings saiu (TUTORIAL_RETIRED_STEP_IDS) e
  // entrou home.goals, com âncora nova: o app antigo, que ainda tem os anéis,
  // não conhece a âncora e pula a etapa em vez de mostrar o texto novo sobre
  // a tela antiga. Texto de home.streak corrigido (a sequência conta qualquer
  // registro do dia, não só blend).
  // 6 (CP-R2): o texto de Minhas metas no Perfil ainda falava dos anéis do
  // Início, que o R1 trocou pelo card Seu dia com barras. Texto que muda de
  // sentido ganha id novo (como no R1): me.goals saiu
  // (TUTORIAL_RETIRED_STEP_IDS, a API continua aceitando no PATCH) e entrou
  // me.myGoals, na mesma posição. A âncora (me.nutritionGoals) continua: a
  // linha do Perfil não mudou de forma, e uma âncora nova faria todo build
  // anterior pular a etapa de Minhas metas.
  contentVersion: 6,
  whatsNewIntro: {
    en: {
      title: 'What Is New',
      body: 'This update brings something new to the app. Here is a quick look at what changed and where to find it.',
    },
    'pt-BR': {
      title: 'Novidades',
      body: 'Esta atualização traz novidades para o app. Veja rapidamente o que mudou e onde encontrar.',
    },
  },
  steps: [
    // ─── Home ──────────────────────────────────────────────────────────────
    {
      id: 'home.welcome',
      order: 10,
      screen: 'Home',
      fullTourOnly: true,
      topic: 'home',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Welcome to BLENDi Pulse',
          body: 'Here is a quick tour of the app. We will go through Home, Register, Diary, My Diet, Blend, Pulse AI and Me and show what each part does. It takes a few minutes. You can skip at any time and see any part again later in Me, under Tutorials.',
        },
        'pt-BR': {
          title: 'Boas-vindas ao BLENDi Pulse',
          body: 'Este é um tour rápido pelo app. Vamos passar por Início, Registrar, Diário, Minha dieta, Blend, Pulse AI e Perfil e mostrar o que cada parte faz. Leva alguns minutos. Você pode pular quando quiser e rever qualquer parte depois em Perfil, em Tutoriais.',
        },
      },
    },
    {
      id: 'home.header',
      order: 20,
      screen: 'Home',
      topic: 'home',
      anchor: 'home.header',
      placement: 'below',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Your Level and XP',
          body: 'Blends, missions and goals you hit earn XP. XP raises your level, shown here next to your greeting. Tap the level to see how much XP you need for the next one.',
        },
        'pt-BR': {
          title: 'Seu nível e XP',
          body: 'Blends, missões e metas batidas rendem XP. O XP sobe o seu nível, que aparece aqui ao lado da saudação. Toque no nível para ver quanto XP falta para o próximo.',
        },
      },
    },
    {
      id: 'home.logWater',
      order: 30,
      screen: 'Home',
      topic: 'home',
      anchor: 'home.logWater',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Log Water in One Tap',
          body: 'Each tap logs one {{waterGlass}} glass of water toward your daily hydration goal. The water ring fills as you drink, and Diary shows your whole day.',
        },
        'pt-BR': {
          title: 'Registre água com um toque',
          body: 'Cada toque registra um copo de {{waterGlass}} na sua meta diária de hidratação. O anel de água enche conforme você bebe, e a aba Diário mostra o seu dia inteiro.',
        },
      },
    },
    {
      id: 'home.quickBlend',
      order: 40,
      screen: 'Home',
      topic: 'home',
      anchor: 'home.quickBlend',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Quick Blend',
          body: 'Opens the Blend timer right away. After your first blend, this button repeats your last recipe so you can make it again in seconds.',
        },
        'pt-BR': {
          title: 'Blend rápido',
          body: 'Abre o timer do Blend na hora. Depois do seu primeiro blend, este botão repete a última receita para você fazer de novo em segundos.',
        },
      },
    },
    {
      id: 'home.goals',
      order: 50,
      screen: 'Home',
      topic: 'home',
      // Âncora nova (CP-R1): o app antigo, com os anéis, pula a etapa.
      anchor: 'home.goals',
      addedInVersion: 5,
      text: {
        en: {
          title: 'Your Day',
          body: 'This card shows how many calories you still have for today, with bars for protein, carbs and fat and your water below. They fill as you log meals, blends and water and start over every day. Nutrition values are estimates. Change your targets in Me, under My Goals.',
        },
        'pt-BR': {
          title: 'Seu dia',
          body: 'Este card mostra quantas calorias ainda faltam hoje, com barras de proteína, carboidratos e gordura e a sua água embaixo. Elas enchem conforme você registra refeições, blends e água e recomeçam todo dia. Os valores nutricionais são estimativas. Mude as metas em Perfil, em Minhas metas.',
        },
      },
    },
    {
      id: 'home.streak',
      order: 60,
      screen: 'Home',
      topic: 'home',
      anchor: 'home.streak',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Your Streak',
          body: 'Your streak counts the days in a row with at least one log: a meal, a blend, water or a supplement. Log something every day to keep it going. If a whole day passes without any log, it starts again from zero.',
        },
        'pt-BR': {
          title: 'Sua sequência',
          body: 'A sequência conta os dias seguidos com pelo menos um registro: refeição, blend, água ou suplemento. Registre algo todo dia para mantê-la. Se um dia inteiro passar sem nenhum registro, ela volta para zero.',
        },
      },
    },
    {
      id: 'home.missions',
      order: 70,
      screen: 'Home',
      topic: 'home',
      anchor: 'home.missions',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Daily Missions',
          body: '{{missionsPerDay}} new missions every day, picked for your goal. Complete them to earn extra XP. Progress updates on its own as you blend, drink water and use the app.',
        },
        'pt-BR': {
          title: 'Missões diárias',
          body: '{{missionsPerDay}} missões novas por dia, escolhidas para o seu objetivo. Complete para ganhar XP extra. O progresso atualiza sozinho conforme você faz blends, bebe água e usa o app.',
        },
      },
    },
    {
      id: 'home.protocols',
      order: 80,
      screen: 'Home',
      topic: 'home',
      anchor: 'home.protocols',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Quick Start',
          body: 'Each card opens Pulse AI with a request ready to send. Tap one and Pulse AI creates the recipe for you, adjusted to your profile.',
        },
        'pt-BR': {
          title: 'Início Rápido',
          body: 'Cada card abre o Pulse AI com um pedido pronto para enviar. Toque em um e o Pulse AI cria a receita para você, ajustada ao seu perfil.',
        },
      },
    },
    {
      id: 'home.dailyRecipes',
      order: 90,
      screen: 'Home',
      topic: 'home',
      // Âncora nova: app antigo (card de uma receita) não a tem e pula a
      // etapa sem marcá-la como vista; ela aparece depois da atualização.
      anchor: 'home.dailyRecipes',
      placement: 'above',
      addedInVersion: 3,
      text: {
        en: {
          title: 'Recipes of the Day',
          body: 'New recipes for you every day, already matched to your blender, your diet and your allergies. Swipe to see the options and tap a card to open the ingredients, the steps and the macros before you start the blend. Nutrition values are estimates.',
        },
        'pt-BR': {
          title: 'Receitas do dia',
          body: 'Receitas novas para você todo dia, já de acordo com o seu liquidificador, a sua dieta e as suas alergias. Deslize para ver as opções e toque em um card para abrir os ingredientes, os passos e os macros antes de começar o blend. Os valores nutricionais são estimativas.',
        },
      },
    },
    {
      id: 'home.pantryCard',
      order: 95,
      screen: 'Home',
      topic: 'home',
      anchor: 'home.pantryCard',
      placement: 'above',
      addedInVersion: 3,
      text: {
        en: {
          title: 'Cook with What You Have',
          body: 'Take a photo of your fridge or pantry and get recipes made with what is in it. This card opens the Pantry Scanner in Pulse AI.',
        },
        'pt-BR': {
          title: 'Cozinhe com o que você tem',
          body: 'Tire uma foto da geladeira ou da despensa e receba receitas feitas com o que tem nela. Este card abre o Pantry Scanner no Pulse AI.',
        },
      },
    },
    // ─── Registrar (CP-N3.5) ────────────────────────────────────────────────
    {
      // CP-N3.5 — o botão do meio da barra (a folha que ele abre é Modal: o texto descreve as opções).
      id: 'register.button',
      order: 110,
      screen: 'Home',
      topic: 'register',
      anchor: 'register.button',
      placement: 'above',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Register Anything',
          body: 'Tap Register to log what you ate or drank. It opens a meal from your diet, a quick log with calories and macros, your foods, your saved meals, water and a blend with the timer.',
        },
        'pt-BR': {
          title: 'Registre qualquer coisa',
          body: 'Toque em Registrar para anotar o que você comeu ou bebeu. Ele abre uma refeição da dieta, o registro rápido com calorias e macros, os seus alimentos, as refeições salvas, a água e o blend com o timer.',
        },
      },
    },

    // ─── Pulse AI ──────────────────────────────────────────────────────────
    {
      id: 'pulseAi.input',
      order: 500,
      screen: 'PulseAIChat',
      topic: 'pulseAi',
      anchor: 'pulseAi.input',
      placement: 'above',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Ask for Any Recipe',
          body: 'Type what you want in your own words, like a high protein shake with banana. Everything you ask for goes into the recipe, adjusted to your blender, diet, allergies and goals. Nutrition values are estimates.',
        },
        'pt-BR': {
          title: 'Peça qualquer receita',
          body: 'Escreva o que você quer do seu jeito, como um shake com muita proteína e banana. Tudo o que você pedir entra na receita, ajustada ao seu liquidificador, dieta, alergias e metas. Os valores nutricionais são estimativas.',
        },
      },
    },
    {
      id: 'pulseAi.howToUse',
      order: 510,
      screen: 'PulseAIChat',
      topic: 'pulseAi',
      anchor: 'pulseAi.howToUse',
      placement: 'below',
      addedInVersion: 1,
      text: {
        en: {
          title: 'How to Use',
          body: 'Tap here for tips on writing a good request and for ready examples. Any example can be sent with one tap.',
        },
        'pt-BR': {
          title: 'Como usar',
          body: 'Toque aqui para ver dicas de como escrever um bom pedido e exemplos prontos. Qualquer exemplo pode ser enviado com um toque.',
        },
      },
    },
    {
      id: 'pulseAi.usage',
      order: 520,
      screen: 'PulseAIChat',
      topic: 'pulseAi',
      anchor: 'pulseAi.usage',
      placement: 'above',
      condition: 'notPro',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Your Free Recipes',
          body: 'The free plan includes {{freeAiPerDay}} Pulse AI recipes per day. The dots show how many you have left today, and they refill the next day. Pulse Pro gives you unlimited Pulse AI.',
        },
        'pt-BR': {
          title: 'Suas receitas grátis',
          body: 'O plano grátis inclui {{freeAiPerDay}} receitas do Pulse AI por dia. As bolinhas mostram quantas ainda restam hoje, e elas voltam no dia seguinte. Com o Pulse Pro, o Pulse AI é ilimitado.',
        },
      },
    },
    {
      id: 'pulseAi.history',
      order: 530,
      screen: 'PulseAIChat',
      topic: 'pulseAi',
      anchor: 'pulseAi.history',
      placement: 'below',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Conversation History',
          body: 'Your past conversations are saved here. Open one to see its recipes again or continue from where you stopped.',
        },
        'pt-BR': {
          title: 'Histórico de conversas',
          body: 'As suas conversas anteriores ficam salvas aqui. Abra uma para ver as receitas de novo ou continuar de onde parou.',
        },
      },
    },
    {
      id: 'pulseAi.favorites',
      order: 540,
      screen: 'PulseAIChat',
      topic: 'pulseAi',
      anchor: 'pulseAi.favorites',
      placement: 'below',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Favorites',
          body: 'Recipes you save with the heart show up here. From a favorite you can start the blend again or add its ingredients to a shopping list.',
        },
        'pt-BR': {
          title: 'Favoritos',
          body: 'As receitas que você salva com o coração aparecem aqui. Em um favorito você pode fazer o blend de novo ou mandar os ingredientes para uma lista de compras.',
        },
      },
    },
    {
      id: 'pulseAi.pantryTab',
      order: 550,
      screen: 'PulseAIChat',
      topic: 'pulseAi',
      anchor: 'pulseAi.pantryTab',
      placement: 'below',
      condition: 'notPro',
      addedInVersion: 3,
      text: {
        en: {
          title: 'Pantry Scanner',
          body: 'Open this tab and take a photo of your fridge or pantry. Pulse AI finds the ingredients, you confirm the list and it creates recipes with what you have. Your chat stays here when you switch tabs. The free plan includes {{freeScansPerMonth}} scans per month.',
        },
        'pt-BR': {
          title: 'Pantry Scanner',
          body: 'Abra esta aba e tire uma foto da geladeira ou da despensa. O Pulse AI encontra os ingredientes, você confirma a lista e ele cria receitas com o que você tem. A conversa continua aqui quando você troca de aba. O plano grátis inclui {{freeScansPerMonth}} leituras por mês.',
        },
      },
    },
    {
      id: 'pulseAi.pantryTabPro',
      order: 560,
      screen: 'PulseAIChat',
      topic: 'pulseAi',
      anchor: 'pulseAi.pantryTab',
      placement: 'below',
      condition: 'isPro',
      addedInVersion: 3,
      text: {
        en: {
          title: 'Pantry Scanner',
          body: 'Open this tab and take a photo of your fridge or pantry. Pulse AI finds the ingredients, you confirm the list and it creates recipes with what you have. Your chat stays here when you switch tabs. The camera has lenses and zoom to fit everything in the photo.',
        },
        'pt-BR': {
          title: 'Pantry Scanner',
          body: 'Abra esta aba e tire uma foto da geladeira ou da despensa. O Pulse AI encontra os ingredientes, você confirma a lista e ele cria receitas com o que você tem. A conversa continua aqui quando você troca de aba. A câmera tem lentes e zoom para caber tudo na foto.',
        },
      },
    },

    // ─── Blend ─────────────────────────────────────────────────────────────
    {
      // CP-N3.5 (decisão 4) — o Blend deixou de ser o botão do meio: o tour parte do Registrar.
      id: 'blend.fromRegister',
      order: 420,
      screen: 'Home',
      topic: 'blend',
      anchor: 'register.button',
      placement: 'above',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Blend Is in Register',
          body: 'To make a shake with the timer, tap Register and choose Blend. Quick Blend on Home opens it too.',
        },
        'pt-BR': {
          title: 'O Blend fica no Registrar',
          body: 'Para fazer um shake com o timer, toque em Registrar e escolha Blend. O Blend rápido no Início também abre o timer.',
        },
      },
    },
    {
      id: 'blend.modeToggle',
      // Depois do timer: só aparece com receita com etapas e completa o
      // texto do timer, sem repetir.
      order: 435,
      screen: 'Blend',
      topic: 'blend',
      anchor: 'blend.modeToggle',
      placement: 'below',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Timer or Step by Step',
          body: 'This recipe has steps. Tap Steps to follow it one step at a time, and Timer to go back to the countdown.',
        },
        'pt-BR': {
          title: 'Timer ou passo a passo',
          body: 'Esta receita tem etapas. Toque em Passos para seguir uma etapa por vez e em Timer para voltar à contagem.',
        },
      },
    },
    {
      id: 'blend.timer',
      order: 430,
      screen: 'Blend',
      topic: 'blend',
      anchor: 'blend.timer',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Blend Timer',
          body: 'The timer shows how long to blend. When you open a recipe, the time comes from it; without one, set it with the buttons below. Recipes with steps can also be followed one step at a time: switch between Timer and Steps at the top.',
        },
        'pt-BR': {
          title: 'Timer do blend',
          body: 'O timer mostra quanto tempo bater. Quando você abre uma receita, o tempo vem dela; sem receita, ajuste nos botões abaixo. Receitas com etapas também podem ser seguidas uma etapa por vez: alterne entre Timer e Passos no topo.',
        },
      },
    },
    {
      id: 'blend.log',
      order: 440,
      screen: 'Blend',
      topic: 'blend',
      anchor: 'blend.controls',
      placement: 'above',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Log Your Blend',
          body: 'Press start. When the timer ends, rate the blend or skip and it is logged. Each logged blend fills your rings, earns XP and keeps your streak going. Without a connection it is saved and sent later.',
        },
        'pt-BR': {
          title: 'Registre o seu blend',
          body: 'Aperte para começar. Quando o timer acabar, avalie o blend ou pule e ele fica registrado. Cada blend registrado enche os anéis, rende XP e mantém a sua sequência. Sem conexão, ele fica salvo e é enviado depois.',
        },
      },
    },

    // ─── Diário (rota Track) ────────────────────────────────────────────────
    // CP-N2.1: a aba virou Diário com Dia | Progresso | Listas. As âncoras
    // ficam (pedido do CP): track.history no botão Progresso e
    // track.shoppingLists no botão Listas, no topo; água e stack no Dia.
    // A ordem passa a seguir a tela de cima para baixo (botões primeiro).
    // Textos valem para o app antigo e o novo; contentVersion não sobe
    // (o motor não exige: o ETag vem do conteúdo; ver relatório do CP).
    {
      id: 'track.shoppingLists',
      order: 220,
      screen: 'TrackMain',
      topic: 'diary',
      anchor: 'track.shoppingLists',
      placement: 'below',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Lists',
          body: 'Lists keeps your diet, your foods, your saved meals and your shopping lists. Add ingredients from recipes and favorites to a shopping list and check them off at the store.',
        },
        'pt-BR': {
          title: 'Listas',
          body: 'Listas guarda a sua dieta, os seus alimentos, as refeições salvas e as listas de compras. Mande ingredientes de receitas e favoritos para uma lista de compras e marque no mercado.',
        },
      },
    },
    {
      id: 'diary.mealAdd',
      order: 230,
      screen: 'TrackMain',
      topic: 'diary',
      anchor: 'diary.mealAdd',
      placement: 'below',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Add to a Meal',
          body: 'Each meal of the day has its own plus button. Tap it to log straight into that meal, from your diet, your foods, a saved meal or a quick log.',
        },
        'pt-BR': {
          title: 'Adicione a uma refeição',
          body: 'Cada refeição do dia tem o seu botão de mais. Toque nele para registrar direto naquela refeição, pela dieta, pelos seus alimentos, por uma refeição salva ou pelo registro rápido.',
        },
      },
    },
    {
      id: 'diary.planned',
      order: 240,
      screen: 'TrackMain',
      topic: 'diary',
      anchor: 'diary.planned',
      placement: 'below',
      condition: 'hasDiet',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Planned from Your Diet',
          body: 'With a diet in My Diet, each meal of the Day shows what is planned for it, so you can compare it with what you logged.',
        },
        'pt-BR': {
          title: 'Planejado pela dieta',
          body: 'Com uma dieta em Minha dieta, cada refeição do Dia mostra o que está planejado para ela, para você comparar com o que registrou.',
        },
      },
    },
    {
      id: 'track.hydration',
      order: 250,
      screen: 'TrackMain',
      topic: 'diary',
      anchor: 'track.hydration',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Hydration',
          body: 'Log water here and see how much you drank today and on each of the last 7 days, compared with your daily goal.',
        },
        'pt-BR': {
          title: 'Hidratação',
          body: 'Registre água aqui e veja quanto você bebeu hoje e em cada um dos últimos 7 dias, comparado com a sua meta diária.',
        },
      },
    },
    {
      id: 'track.stack',
      order: 260,
      screen: 'TrackMain',
      topic: 'diary',
      anchor: 'track.stack',
      addedInVersion: 1,
      text: {
        en: {
          title: 'My Supplement Stack',
          body: 'Your supplements for the day. Tap one to log a dose and hold to undo. Use Manage Stack to edit the list, the doses and when to take each one.',
        },
        'pt-BR': {
          title: 'Meu Stack de suplementos',
          body: 'Os seus suplementos do dia. Toque em um para registrar uma dose e segure para desfazer. Use Gerenciar Stack para editar a lista, as doses e quando tomar cada um.',
        },
      },
    },
    // ─── Minha dieta (CP-N3.5) ──────────────────────────────────────────────
    // Sem dieta: os dois formatos. Com dieta: o card Hoje (tocar/segurar) e a
    // tela Minha dieta. Para todos: a entrada em Listas e a prévia do editor
    // de refeição (DietMealPreview: dados de exemplo, nada é salvo).
    {
      id: 'diet.todayCard',
      order: 300,
      screen: 'Home',
      topic: 'diet',
      anchor: 'diet.todayCard',
      condition: 'hasDiet',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Mark a Meal in One Tap',
          body: 'The Today card on Home shows the meals of your diet. Tap a meal to mark it as eaten. Hold it to choose ¼, ½ or ¾, switch the option, or tell that you ate something different or skipped it. Undo shows up right after.',
        },
        'pt-BR': {
          title: 'Marque a refeição com um toque',
          body: 'O card Hoje no Início mostra as refeições da sua dieta. Toque em uma refeição para marcar que comeu. Segure para escolher ¼, ½ ou ¾, trocar a opção, ou avisar que comeu diferente ou pulou. Logo depois aparece Desfazer.',
        },
      },
    },
    {
      id: 'diet.listsEntries',
      order: 310,
      screen: 'TrackLists',
      topic: 'diet',
      anchor: 'diet.listsEntries',
      placement: 'below',
      addedInVersion: 4,
      text: {
        en: {
          title: 'My Diet and Your Foods',
          body: 'In Lists you find My Diet, My Foods with what you eat often and Saved Meals with the combinations you repeat. All of them can be logged from Register.',
        },
        'pt-BR': {
          title: 'Minha dieta e seus alimentos',
          body: 'Em Listas ficam Minha dieta, Meus alimentos com o que você come sempre e Refeições salvas com as combinações que você repete. Tudo isso pode ser registrado pelo Registrar.',
        },
      },
    },
    {
      id: 'diet.empty',
      order: 320,
      screen: 'DietPlan',
      topic: 'diet',
      anchor: 'diet.planEmpty',
      placement: 'below',
      condition: 'noDiet',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Two Ways to Set Up',
          body: 'Only daily targets: type the calories and macros for the day. Build meals: add each meal with its foods and options. Pick the one that matches your plan, from your nutritionist or made by you.',
        },
        'pt-BR': {
          title: 'Dois jeitos de montar',
          body: 'Só metas diárias: digite as calorias e os macros do dia. Montar refeições: cadastre cada refeição com os alimentos e as opções. Escolha o que combina com o seu plano, da nutricionista ou feito por você.',
        },
      },
    },
    {
      id: 'diet.plan',
      order: 330,
      screen: 'DietPlan',
      topic: 'diet',
      anchor: 'diet.planOverview',
      placement: 'below',
      condition: 'hasDiet',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Your Diet',
          body: 'Here you see who made the diet, since when it is valid and the day types, like training and rest days. Each day type can have its own meals.',
        },
        'pt-BR': {
          title: 'A sua dieta',
          body: 'Aqui você vê quem montou a dieta, desde quando ela vale e os tipos de dia, como treino e descanso. Cada tipo de dia pode ter as suas refeições.',
        },
      },
    },
    {
      id: 'diet.planTotals',
      order: 340,
      screen: 'DietPlan',
      topic: 'diet',
      anchor: 'diet.planTotals',
      condition: 'hasDiet',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Day Total and Targets',
          body: 'The total of the meals for the selected day type, next to the targets of the diet, so you can check that they add up. Values are estimates.',
        },
        'pt-BR': {
          title: 'Total do dia e metas',
          body: 'O total das refeições do tipo de dia escolhido, ao lado das metas da dieta, para você conferir se fecham. Os valores são estimativas.',
        },
      },
    },
    {
      id: 'diet.preview',
      order: 350,
      screen: 'DietMealPreview',
      topic: 'diet',
      anchor: 'dietPreview.banner',
      placement: 'below',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Meal Editor Preview',
          body: 'This is how a meal of your diet looks inside. The data here is only an example and nothing is saved. Let us go through each part.',
        },
        'pt-BR': {
          title: 'Prévia do editor de refeição',
          body: 'É assim que uma refeição da dieta fica por dentro. Os dados aqui são só um exemplo e nada é salvo. Vamos passar por cada parte.',
        },
      },
    },
    {
      id: 'diet.previewNameTime',
      order: 360,
      screen: 'DietMealPreview',
      topic: 'diet',
      anchor: 'dietPreview.nameTime',
      placement: 'below',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Name and Time',
          body: 'Give the meal a name and, if you want, a time. The time keeps the meals in order during the day.',
        },
        'pt-BR': {
          title: 'Nome e horário',
          body: 'Dê um nome à refeição e, se quiser, um horário. O horário deixa as refeições em ordem ao longo do dia.',
        },
      },
    },
    {
      id: 'diet.previewDayTypes',
      order: 370,
      screen: 'DietMealPreview',
      topic: 'diet',
      anchor: 'dietPreview.dayTypes',
      placement: 'below',
      condition: 'isPro',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Day Types',
          body: 'Choose on which day types this meal happens, like training or rest days. Each day type can have its own meals.',
        },
        'pt-BR': {
          title: 'Tipos de dia',
          body: 'Escolha em quais tipos de dia esta refeição acontece, como treino ou descanso. Cada tipo de dia pode ter as suas refeições.',
        },
      },
    },
    {
      id: 'diet.previewDayTypesFree',
      order: 375,
      screen: 'DietMealPreview',
      topic: 'diet',
      anchor: 'dietPreview.dayTypes',
      placement: 'below',
      condition: 'notPro',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Day Types',
          body: 'Day types, like training or rest days, let each day have its own meals. The lock shows they are part of Pulse Pro. On the free plan, every meal counts for every day.',
        },
        'pt-BR': {
          title: 'Tipos de dia',
          body: 'Tipos de dia, como treino ou descanso, deixam cada dia com as suas refeições. O cadeado mostra que eles fazem parte do Pulse Pro. No plano grátis, toda refeição vale para todos os dias.',
        },
      },
    },
    {
      id: 'diet.previewMode',
      order: 380,
      screen: 'DietMealPreview',
      topic: 'diet',
      anchor: 'dietPreview.mode',
      placement: 'below',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Totals or Foods',
          body: 'Fill an option by totals, typing the calories and macros, or by foods, choosing each food and its amount. With foods, the total is added up for you.',
        },
        'pt-BR': {
          title: 'Por totais ou por alimentos',
          body: 'Preencha uma opção por totais, digitando as calorias e os macros, ou por alimentos, escolhendo cada alimento e a quantidade. Com alimentos, o total é somado para você.',
        },
      },
    },
    {
      id: 'diet.previewOptions',
      order: 390,
      screen: 'DietMealPreview',
      topic: 'diet',
      anchor: 'dietPreview.options',
      placement: 'below',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Meal Options',
          body: 'A meal can have more than one option, like eggs or yogurt for breakfast. The star marks the option used for your targets. An option with a lock is part of Pulse Pro.',
        },
        'pt-BR': {
          title: 'Opções A, B e C',
          body: 'Uma refeição pode ter mais de uma opção, como ovos ou iogurte no café da manhã. A estrela marca a opção usada nas metas. Opção com cadeado faz parte do Pulse Pro.',
        },
      },
    },
    {
      id: 'diet.previewFoods',
      order: 400,
      screen: 'DietMealPreview',
      topic: 'diet',
      anchor: 'dietPreview.foods',
      placement: 'above',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Foods and Amounts',
          body: 'Each food shows its amount and unit, like grams, milliliters or units. Change the amount and the total follows.',
        },
        'pt-BR': {
          title: 'Alimentos e quantidades',
          body: 'Cada alimento mostra a quantidade e a unidade, como gramas, mililitros ou unidades. Mude a quantidade e o total acompanha.',
        },
      },
    },
    {
      id: 'diet.previewTotal',
      order: 410,
      screen: 'DietMealPreview',
      topic: 'diet',
      anchor: 'dietPreview.total',
      placement: 'above',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Meal Total',
          body: 'The calories and macros of this option, added up from the foods you chose. Values are estimates.',
        },
        'pt-BR': {
          title: 'Total da refeição',
          body: 'As calorias e os macros desta opção, somados a partir dos alimentos escolhidos. Os valores são estimativas.',
        },
      },
    },
    {
      id: 'diary.segments',
      order: 200,
      screen: 'TrackMain',
      topic: 'diary',
      anchor: 'diary.segments',
      placement: 'below',
      addedInVersion: 4,
      text: {
        en: {
          title: 'Day, Progress and Lists',
          body: 'Diary is split into Day, Progress and Lists. Day shows what you logged today, Progress shows your history in charts and Lists keeps your diet, your foods and your shopping lists.',
        },
        'pt-BR': {
          title: 'Dia, Progresso e Listas',
          body: 'O Diário se divide em Dia, Progresso e Listas. Dia mostra o que você registrou hoje, Progresso mostra o histórico em gráficos e Listas guarda a sua dieta, os seus alimentos e as listas de compras.',
        },
      },
    },
    {
      id: 'track.history',
      order: 210,
      screen: 'TrackMain',
      topic: 'diary',
      anchor: 'track.history',
      placement: 'below',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Progress and Charts',
          body: 'Progress shows your meals, macros, water, blends and supplements over time in charts, so you can spot your habits.',
        },
        'pt-BR': {
          title: 'Progresso e gráficos',
          body: 'Progresso mostra as suas refeições, macros, água, blends e suplementos ao longo do tempo em gráficos, para enxergar os seus hábitos.',
        },
      },
    },

    // ─── Me ────────────────────────────────────────────────────────────────
    {
      id: 'me.level',
      order: 600,
      screen: 'Me',
      topic: 'profile',
      anchor: 'me.level',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Your Progress',
          body: 'Your current streak, total blends, best streak and level are all here, with the XP you need for the next level.',
        },
        'pt-BR': {
          title: 'Seu progresso',
          body: 'A sua sequência atual, o total de blends, a melhor sequência e o nível ficam aqui, com o XP que falta para o próximo nível.',
        },
      },
    },
    {
      id: 'me.weeklyReport',
      order: 610,
      screen: 'Me',
      topic: 'profile',
      anchor: 'me.weeklyReport',
      placement: 'below',
      condition: 'isPro',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Weekly Report',
          body: 'Every week you get a summary of your blends, macros and habits, with your highlights. Open it here.',
        },
        'pt-BR': {
          title: 'Relatório Semanal',
          body: 'Toda semana você recebe um resumo dos seus blends, macros e hábitos, com os seus destaques. Abra aqui.',
        },
      },
    },
    {
      id: 'me.weeklyReportFree',
      order: 620,
      screen: 'Me',
      topic: 'profile',
      anchor: 'me.weeklyReport',
      placement: 'below',
      condition: 'notPro',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Weekly Report',
          body: 'A weekly summary of your blends, macros and habits, with your highlights. The full report is part of Pulse Pro.',
        },
        'pt-BR': {
          title: 'Relatório Semanal',
          body: 'Um resumo semanal dos seus blends, macros e hábitos, com os seus destaques. O relatório completo faz parte do Pulse Pro.',
        },
      },
    },
    {
      id: 'me.badges',
      order: 630,
      screen: 'Me',
      topic: 'profile',
      anchor: 'me.badges',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Achievements',
          body: 'Badges unlock as you reach milestones, like a number of blends or a long streak. Tap a badge to see what it takes to earn it.',
        },
        'pt-BR': {
          title: 'Conquistas',
          body: 'As medalhas são liberadas conforme você chega a marcos, como um número de blends ou uma sequência longa. Toque em uma para ver o que falta para ganhar.',
        },
      },
    },
    {
      id: 'me.modelGoal',
      order: 640,
      screen: 'Me',
      topic: 'profile',
      anchor: 'me.modelGoal',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Blender and Goal',
          body: 'Change the blender you use and your goal here. Recipes follow what your blender can handle, and your goal shapes your targets and missions.',
        },
        'pt-BR': {
          title: 'Liquidificador e objetivo',
          body: 'Mude aqui o liquidificador que você usa e o seu objetivo. As receitas respeitam o que o seu liquidificador aguenta, e o objetivo define as suas metas e missões.',
        },
      },
    },
    {
      id: 'me.myGoals',
      order: 650,
      screen: 'Me',
      topic: 'profile',
      anchor: 'me.nutritionGoals',
      addedInVersion: 6,
      text: {
        en: {
          title: 'My Goals',
          body: 'Choose how your daily targets are set: BLENDi calculates them from your body and goal, they follow the diet in My Diet, or you type them yourself. The Your Day card on Home, with the bars for protein, carbs and fat, follows these targets, and My Goals shows each one for today.',
        },
        'pt-BR': {
          title: 'Minhas metas',
          body: 'Escolha como as metas do dia são definidas: o BLENDi calcula pelo seu corpo e objetivo, elas seguem a dieta de Minha dieta, ou você digita. O card Seu dia no Início, com as barras de proteína, carboidratos e gordura, segue essas metas, e Minhas metas mostra cada uma de hoje.',
        },
      },
    },
    {
      id: 'me.allergies',
      order: 660,
      screen: 'Me',
      topic: 'profile',
      anchor: 'me.allergies',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Allergies',
          body: 'Tell us your allergies. Recipes from Pulse AI, the Pantry Scanner and the recipe of the day leave these ingredients out. Always check the ingredients too.',
        },
        'pt-BR': {
          title: 'Alergias',
          body: 'Conte as suas alergias. As receitas do Pulse AI, do scanner da despensa e a receita do dia deixam esses ingredientes de fora. Sempre confira os ingredientes também.',
        },
      },
    },
    {
      id: 'me.preferences',
      order: 670,
      screen: 'Me',
      topic: 'profile',
      anchor: 'me.preferences',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Units, Language and Theme',
          body: 'Choose metric or imperial units, the app language and a light or dark theme.',
        },
        'pt-BR': {
          title: 'Unidades, idioma e tema',
          body: 'Escolha unidades métricas ou imperiais, o idioma do app e o tema claro ou escuro.',
        },
      },
    },
    {
      id: 'me.replay',
      order: 680,
      screen: 'Me',
      topic: 'profile',
      anchor: 'me.replay',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Tutorials',
          body: 'Open Tutorials to see the full tour again or just one part, like My Diet or Register. Each part lists how many steps it has for you.',
        },
        'pt-BR': {
          title: 'Tutoriais',
          body: 'Abra Tutoriais para ver o tour completo de novo ou só uma parte, como Minha dieta ou Registrar. Cada parte mostra quantas etapas tem para você.',
        },
      },
    },
    {
      id: 'me.planPro',
      order: 690,
      screen: 'Me',
      topic: 'profile',
      anchor: 'me.plan',
      condition: 'isPro',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Pulse Pro',
          body: 'Your Pulse Pro plan is active. You get unlimited Pulse AI, more Pantry scans and the full weekly report.',
        },
        'pt-BR': {
          title: 'Pulse Pro',
          body: 'O seu plano Pulse Pro está ativo. Você tem Pulse AI ilimitado, mais leituras da despensa e o relatório semanal completo.',
        },
      },
    },
    {
      id: 'me.planFree',
      order: 700,
      screen: 'Me',
      topic: 'profile',
      anchor: 'me.plan',
      condition: 'notPro',
      addedInVersion: 1,
      text: {
        en: {
          title: 'Pulse Pro',
          body: 'Pulse Pro gives you unlimited Pulse AI, more Pantry scans and the full weekly report. If you already subscribed, restore your purchase here.',
        },
        'pt-BR': {
          title: 'Pulse Pro',
          body: 'O Pulse Pro dá Pulse AI ilimitado, mais leituras da despensa e o relatório semanal completo. Se você já assinou, restaure a compra aqui.',
        },
      },
    },

    // ─── Fim ───────────────────────────────────────────────────────────────
    {
      id: 'end.done',
      order: 1000,
      screen: 'Home',
      fullTourOnly: true,
      topic: 'home',
      addedInVersion: 1,
      text: {
        en: {
          title: 'You Are All Set',
          body: 'That is the tour. Start by logging your first meal or ask Pulse AI for a recipe. You can see any part of this tour again in Me, under Tutorials.',
        },
        'pt-BR': {
          title: 'Tudo pronto',
          body: 'Esse foi o tour. Comece registrando a sua primeira refeição ou peça uma receita ao Pulse AI. Você pode rever qualquer parte deste tour em Perfil, em Tutoriais.',
        },
      },
    },
  ],
};
