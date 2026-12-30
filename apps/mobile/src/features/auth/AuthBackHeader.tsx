// CP-R3 — Cabeçalho "voltar" das telas de entrada sem barra de passos
// (código, esqueci a senha, nova senha). Mesmo botão do StepHeader; volta só
// quando há tela anterior (igual ao AuthScreenLayout de antes).
import { StyleSheet, View } from 'react-native';
import { spacing } from '@blendi/shared';
import { useNavigation } from '@react-navigation/native';

import { IconButton } from '../../components/surface';
import { useAppTranslation } from '../../hooks/useAppTranslation';

export function AuthBackHeader({ onBack, testID = 'auth-back' }: { onBack?: () => void; testID?: string }) {
  const { t } = useAppTranslation();
  const navigation = useNavigation();

  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    if (navigation.canGoBack()) {
      navigation.goBack();
    }
  };

  return (
    <View style={styles.row}>
      <IconButton variant="ghost" icon="back" onPress={handleBack} accessibilityLabel={t('common.actions.back')} testID={testID} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', marginLeft: -spacing.md },
});
