// Troca de modelo no Me: as mesmas 5 opções do onboarding, campo de marca/modelo
// só em "Other" (pré-preenchido com o valor salvo) e o que vai no onConfirm.
import { fireEvent, render } from '@testing-library/react-native';
import { TextInput } from 'react-native';

jest.mock('../../hooks/useColors', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- hoisting do jest
  const { lightColors } = require('@blendi/shared');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- hoisting do jest
  return { useColors: () => lightColors };
});

jest.mock('../../hooks/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

import { EditSettingSheet } from './EditSettingSheet';

const onConfirm = jest.fn<void, [string | number, { otherBlenderModel: string }?]>();
const onClose = jest.fn();

function renderModelSheet(currentValue: string, currentOtherBlenderModel?: string | null) {
  return render(
    <EditSettingSheet
      type="model"
      currentValue={currentValue}
      currentOtherBlenderModel={currentOtherBlenderModel}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}

beforeEach(() => {
  onConfirm.mockReset();
  onClose.mockReset();
});

describe('EditSettingSheet — modelo', () => {
  it('lista as 6 opções na ordem do onboarding, com os badges de potência dos BLENDi', () => {
    const { getAllByText, getByText, queryByText } = renderModelSheet('Lite');

    // CP-N2.2a: Burst, Pro+, Steel, Lite, outro, nenhum — nesta ordem na tela.
    const titles = [
      'onboarding.model.burst.name',
      'onboarding.model.pro_plus.name',
      'onboarding.model.steel.name',
      'onboarding.model.lite.name',
      'onboarding.modelOtherTitle',
      'onboarding.modelNoneTitle',
    ];
    for (const title of titles) {
      expect(getByText(title)).toBeTruthy();
    }
    const shown = getAllByText(/^onboarding\.(model\.\w+\.name|modelOtherTitle|modelNoneTitle)$/).map(node => node.props.children as string);
    expect(shown).toEqual(titles);
    expect(getByText('70W')).toBeTruthy();
    expect(getAllByText('120W')).toHaveLength(2); // Burst e Pro+
    expect(getByText('180W')).toBeTruthy();
    expect(queryByText('Starter')).toBeNull();
  });

  it('só um card selecionado: o da posse atual (conta "other" abre em "Other")', () => {
    const { getAllByRole } = renderModelSheet('other', 'Ninja');
    const selected = getAllByRole('button', { selected: true });
    expect(selected).toHaveLength(1);
  });

  it('campo de texto só aparece em "Other" e vem pré-preenchido com o valor salvo (máx. 60)', () => {
    const { UNSAFE_getAllByType, UNSAFE_queryAllByType, getByText } = renderModelSheet('other', 'Ninja BN401');

    const inputs = UNSAFE_getAllByType(TextInput);
    expect(inputs).toHaveLength(1);
    expect(inputs[0]?.props.value).toBe('Ninja BN401');
    expect(inputs[0]?.props.maxLength).toBe(60);

    fireEvent.press(getByText('onboarding.model.steel.name'));
    expect(UNSAFE_queryAllByType(TextInput)).toHaveLength(0);
  });

  it('conta com "other" sem texto salvo abre o campo vazio', () => {
    const { UNSAFE_getAllByType } = renderModelSheet('other', null);
    expect(UNSAFE_getAllByType(TextInput)[0]?.props.value).toBe('');
  });

  it('salvar "other" com texto editado envia a chave da opção e o texto (com trim)', () => {
    const { UNSAFE_getAllByType, getByRole } = renderModelSheet('other', 'Ninja');

    fireEvent.changeText(UNSAFE_getAllByType(TextInput)[0], '  Oster Blend  ');
    fireEvent.press(getByRole('button', { name: 'me.edit.confirm' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith('other', { otherBlenderModel: 'Oster Blend' });
  });

  it('trocar para "No BLENDi yet" e salvar envia a chave "none"', () => {
    const { getByText, getByRole } = renderModelSheet('Steel');

    fireEvent.press(getByText('onboarding.modelNoneTitle'));
    fireEvent.press(getByRole('button', { name: 'me.edit.confirm' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm.mock.calls[0]?.[0]).toBe('none');
  });

  it('trocar de "Other" para um BLENDi real envia o modelo', () => {
    const { getByText, getByRole } = renderModelSheet('other', 'Ninja');

    fireEvent.press(getByText('onboarding.model.pro_plus.name'));
    fireEvent.press(getByRole('button', { name: 'me.edit.confirm' }));

    expect(onConfirm.mock.calls[0]?.[0]).toBe('ProPlus');
  });
});

describe('EditSettingSheet — outros tipos não mudam', () => {
  it('goal não mostra campo de texto de modelo e confirma sem detalhes', () => {
    const { UNSAFE_queryAllByType, getByRole } = render(
      <EditSettingSheet type="goal" currentValue="Muscle" onConfirm={onConfirm} onClose={onClose} />
    );

    expect(UNSAFE_queryAllByType(TextInput)).toHaveLength(0);

    fireEvent.press(getByRole('button', { name: 'me.edit.confirm' }));
    expect(onConfirm).toHaveBeenCalledWith('Muscle');
  });

  // Proteína, carboidratos, calorias e hidratação saíram daqui (agora na tela
  // "Minhas metas"); a gordura continua existindo, com a linha comentada no Me.
  it('fat continua com campo numérico e confirma o valor digitado como número', () => {
    const { UNSAFE_getAllByType, getByRole } = render(
      <EditSettingSheet type="fat" currentValue={67} onConfirm={onConfirm} onClose={onClose} />
    );

    const inputs = UNSAFE_getAllByType(TextInput);
    expect(inputs).toHaveLength(1);
    expect(inputs[0]?.props.value).toBe('67');
    expect(inputs[0]?.props.keyboardType).toBe('numeric');

    fireEvent.changeText(inputs[0], '80');
    fireEvent.press(getByRole('button', { name: 'me.edit.confirm' }));

    expect(onConfirm).toHaveBeenCalledWith(80);
  });
});

describe('EditSettingSheet — título do modelo (CP-B4)', () => {
  it.each([['blendi'], [undefined]] as const)('posse %s: título atual', (blendiOwnership) => {
    const { getByText, queryByText } = render(
      <EditSettingSheet type="model" currentValue="Lite" blendiOwnership={blendiOwnership} onConfirm={onConfirm} onClose={onClose} />
    );
    expect(getByText('me.edit.modelTitle')).toBeTruthy();
    expect(queryByText('me.edit.modelTitleGeneric')).toBeNull();
  });

  it.each([['other'], ['none']] as const)('posse %s: título neutro', (blendiOwnership) => {
    const { getByText, queryByText } = render(
      <EditSettingSheet type="model" currentValue={blendiOwnership} blendiOwnership={blendiOwnership} onConfirm={onConfirm} onClose={onClose} />
    );
    expect(getByText('me.edit.modelTitleGeneric')).toBeTruthy();
    expect(queryByText('me.edit.modelTitle')).toBeNull();
  });

  it('outros tipos não mudam com a posse', () => {
    const { getByText } = render(
      <EditSettingSheet type="goal" currentValue="Muscle" blendiOwnership="none" onConfirm={onConfirm} onClose={onClose} />
    );
    expect(getByText('me.edit.goalTitle')).toBeTruthy();
  });
});

describe('CP-D1 — EditSettingSheet de tema', () => {
  it('3 opções na ordem Automático, Claro, Escuro', () => {
    const { getAllByText, getByRole } = render(
      <EditSettingSheet type="theme" currentValue="system" onConfirm={onConfirm} onClose={onClose} />
    );
    const labels = getAllByText(/^me\.theme\./).map((node) => (node.props as { children: string }).children);
    expect(labels).toEqual(['me.theme.system', 'me.theme.light', 'me.theme.dark']);
    // o modo salvo (Automático) vem selecionado
    expect(getByRole('button', { name: 'me.theme.system' }).props.accessibilityState).toEqual({ selected: true });
  });

  it.each(['system', 'light', 'dark'] as const)('confirma "%s"', (mode) => {
    const { getByText, getByRole } = render(
      <EditSettingSheet type="theme" currentValue="dark" onConfirm={onConfirm} onClose={onClose} />
    );
    fireEvent.press(getByText(`me.theme.${mode}`));
    fireEvent.press(getByRole('button', { name: 'me.edit.confirm' }));
    expect(onConfirm).toHaveBeenCalledWith(mode);
  });
});
