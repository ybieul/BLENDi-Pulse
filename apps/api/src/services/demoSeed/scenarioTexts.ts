// apps/api/src/services/demoSeed/scenarioTexts.ts
// CP-N4.0 — TODOS os textos do cenário de demonstração (pt-BR), num lugar
// só (decisão 5 do Gabriel): nomes de alimentos, refeições, tipos de dia,
// receitas, registros rápidos e suplementos. Os números ficam em
// scenario.ts; aqui só texto.

export const DEMO_TEXTS = {
  foods: {
    oats: 'Aveia em flocos',
    skimMilk: 'Leite desnatado',
    banana: 'Banana prata',
    egg: 'Ovo cozido',
    wholeBread: 'Pão integral (fatia)',
    rice: 'Arroz branco cozido',
    beans: 'Feijão carioca cozido',
    chicken: 'Peito de frango grelhado',
    oliveOil: 'Azeite de oliva',
    sweetPotato: 'Batata-doce cozida',
    yogurt: 'Iogurte natural',
    whey: 'Whey protein',
  },
  dayTypes: {
    training: 'Treino',
    rest: 'Descanso',
  },
  meals: {
    breakfast: 'Café da manhã',
    lunch: 'Almoço',
    snack: 'Lanche da tarde',
    dinner: 'Jantar',
  },
  savedMeals: {
    yogurtBowl: 'Iogurte com aveia e banana',
  },
  totals: {
    snackOption: 'Lanche da nutricionista',
    salad: 'Salada verde',
    feijoada: 'Feijoada (prato)',
    burger: 'Hambúrguer artesanal',
    sushi: 'Sushi (10 peças)',
  },
  quickLogs: {
    pizza: 'Pizza de muçarela (2 fatias)',
    cheeseBread: 'Pão de queijo (3 unidades)',
    coffeeWithMilk: 'Café com leite',
    cerealBar: 'Barra de cereal',
    chocolate: 'Chocolate ao leite (25 g)',
  },
  blends: {
    bananaWhey: 'Vitamina de banana com whey',
    berries: 'Smoothie de frutas vermelhas',
    peanut: 'Shake de pasta de amendoim',
    green: 'Suco verde com gengibre',
  },
  supplements: {
    creatine: 'Creatina',
    whey: 'Whey',
    vitaminD: 'Vitamina D',
  },
  supplementDosages: {
    creatine: '5 g',
    whey: '30 g',
    vitaminD: '2000 UI',
  },
} as const;
