// CP-N3.5 (Tarefa 6) — o ⓘ abre a explicação, fecha pelo X e pelo fundo,
// pausa o tutorial enquanto aberto e diz ao leitor de tela do que se trata.
import { fireEvent, render } from '@testing-library/react-native';
import { Text } from 'react-native';

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => lightColors };
});

jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key}:${JSON.stringify(params)}` : key),
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import { getTutorialBlockerCount } from '../../features/tutorial/tutorialRegistry';
import { InfoButton, WithInfo } from './InfoButton';
import { INFO_TOPICS, InfoTopicButton } from './infoTopics';

function button() {
  return <InfoButton topic="a base" title="Como preencher" body={['Primeiro.', 'Segundo.']} testID="info-x" />;
}

describe('InfoButton', () => {
  it('começa fechado e abre a folha com título e parágrafos', () => {
    const view = render(button());
    expect(view.queryByTestId('info-x-sheet')).toBeNull();
    fireEvent.press(view.getByTestId('info-x'));
    expect(view.getByTestId('info-x-sheet')).toBeTruthy();
    expect(view.getByText('Como preencher')).toBeTruthy();
    expect(view.getByText('Primeiro.')).toBeTruthy();
    expect(view.getByText('Segundo.')).toBeTruthy();
  });

  it('fecha pelo X e pelo fundo', () => {
    const view = render(button());
    fireEvent.press(view.getByTestId('info-x'));
    fireEvent.press(view.getByTestId('info-x-sheet-close'));
    expect(view.queryByTestId('info-x-sheet')).toBeNull();
    fireEvent.press(view.getByTestId('info-x'));
    fireEvent.press(view.getByTestId('info-x-sheet-backdrop', { includeHiddenElements: true }));
    expect(view.queryByTestId('info-x-sheet')).toBeNull();
  });

  it('pausa o tutorial só enquanto a folha está aberta', () => {
    const view = render(button());
    const before = getTutorialBlockerCount();
    fireEvent.press(view.getByTestId('info-x'));
    expect(getTutorialBlockerCount()).toBe(before + 1);
    fireEvent.press(view.getByTestId('info-x-sheet-close'));
    expect(getTutorialBlockerCount()).toBe(before);
    fireEvent.press(view.getByTestId('info-x'));
    view.unmount();
    expect(getTutorialBlockerCount()).toBe(before);
  });

  it('leitor de tela: botão "Saiba mais sobre <tema>" com alvo de toque mínimo', () => {
    const view = render(button());
    const info = view.getByTestId('info-x');
    expect(info.props.accessibilityRole).toBe('button');
    expect(info.props.accessibilityLabel).toBe('info.a11yLabel:{"topic":"a base"}');
    expect(info.props.hitSlop).toBeGreaterThan(0);
  });

  it('WithInfo mantém o rótulo e põe o ⓘ ao lado', () => {
    const view = render(
      <WithInfo info={button()}>
        <Text>Rótulo</Text>
      </WithInfo>,
    );
    expect(view.getByText('Rótulo')).toBeTruthy();
    expect(view.getByTestId('info-x')).toBeTruthy();
  });

  it('InfoTopicButton usa os textos do tema e o testID info-<tema>', () => {
    for (const name of Object.keys(INFO_TOPICS) as (keyof typeof INFO_TOPICS)[]) {
      const view = render(<InfoTopicButton name={name} />);
      fireEvent.press(view.getByTestId(`info-${name}`));
      expect(view.getByText(INFO_TOPICS[name].title)).toBeTruthy();
      expect(view.getByText(INFO_TOPICS[name].body)).toBeTruthy();
      view.unmount();
    }
  });
});
