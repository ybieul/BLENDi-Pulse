// apps/mobile/src/navigation/pulseAiTabsLayout.ts
// CP-D2a — Medida que as telas das abas do Pulse AI precisam do navegador.
//
// sceneTop: distância (pt) do topo do navegador até o topo das telas, ou seja,
// a altura do seletor de abas (com o inset do topo). Como a pilha do Pulse AI
// ocupa a tela inteira (sem cabeçalho nativo), é também o Y das telas na
// janela.
//
// Para que serve: o KeyboardAvoidingView do React Native mede a própria
// posição em relação ao PAI, não à janela. Dentro de uma aba, o pai começa
// abaixo do seletor, então o teclado "parece" mais baixo do que é e cobre o
// conteúdo. Quem usa KeyboardAvoidingView numa aba passa
// `keyboardVerticalOffset={usePulseAITabsSceneTop()}`.
//
// Fora do navegador (testes, telas soltas) vale 0: o mesmo de antes.
import { createContext, useContext } from 'react';

export const PulseAITabsSceneTopContext = createContext(0);

export function usePulseAITabsSceneTop(): number {
  return useContext(PulseAITabsSceneTopContext);
}
