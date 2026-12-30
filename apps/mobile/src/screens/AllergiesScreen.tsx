// apps/mobile/src/screens/AllergiesScreen.tsx
// CP-B6 — tela "Alergias" do perfil, separada das preferências de dieta.
// Aberta pela linha "Alergias" do Me e pelo convite único ("Isso é
// alergia?"). Mesmo padrão da NutritionGoalsScreen: voltar no topo, "Salvar"
// fixo no rodapé, PATCH /users/me só com `allergies` (substitui o campo
// inteiro), duplo toque barrado (isSavingRef) e confirmação ao sair com
// alteração não salva (beforeRemove). Alergia é dado de saúde: nada aqui vai
// para log nem analytics.
// CP-R2: visual do kit (título grande com voltar, seletor com
// appearance="surface", botão principal do kit, brilho da tela); a lógica é
// a de antes.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import axios from 'axios';

import { fontSizes, fonts, isSameAllergyItem, spacing, surface, type UserAllergies } from '@blendi/shared';

import { api } from '../config/api';
import { QUERY_KEYS } from '../config/cache.config';
import { AllergiesPicker } from '../components/allergies/AllergiesPicker';
import { ScreenGlow } from '../components/dataviz/RadialGlow';
import { PrimaryButton, ScreenTitle } from '../components/surface';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import type { RootStackParamList } from '../navigation/types';
import { useAuthStore } from '../store/auth.store';
import { readProfileAllergies } from '../utils/allergies.utils';
import { getAxiosErrorTranslationKey } from '../utils/error.utils';
import { showToast } from '../utils/toast.utils';

type AllergiesScreenProps = NativeStackScreenProps<RootStackParamList, 'Allergies'>;

function sameAllergies(a: UserAllergies, b: UserAllergies): boolean {
  return (
    a.common.length === b.common.length &&
    a.common.every(code => b.common.includes(code)) &&
    a.custom.length === b.custom.length &&
    a.custom.every(item => b.custom.some(other => isSameAllergyItem(item, other)))
  );
}

export function AllergiesScreen({ navigation }: AllergiesScreenProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  const queryClient = useQueryClient();
  const authUser = useAuthStore((state) => state.user);
  const updateUserProfile = useAuthStore((state) => state.updateUserProfile);

  const saved = useMemo(() => readProfileAllergies(authUser), [authUser]);
  const [draft, setDraft] = useState<UserAllergies>(saved);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);
  const allowLeaveRef = useRef(false);
  const hasChanges = !sameAllergies(draft, saved);
  const hasChangesRef = useRef(hasChanges);
  hasChangesRef.current = hasChanges;

  useEffect(() => {
    return navigation.addListener('beforeRemove', (event) => {
      if (!hasChangesRef.current || allowLeaveRef.current) return;

      event.preventDefault();
      Alert.alert(t('allergies.profile.unsavedTitle'), t('allergies.profile.unsavedMessage'), [
        { text: t('allergies.profile.unsavedKeep'), style: 'cancel' },
        {
          text: t('allergies.profile.unsavedDiscard'),
          style: 'destructive',
          onPress: () => {
            allowLeaveRef.current = true;
            navigation.dispatch(event.data.action);
          },
        },
      ]);
    });
  }, [navigation, t]);

  const handleSave = async () => {
    if (isSavingRef.current || !hasChanges) return;
    isSavingRef.current = true;
    setIsSaving(true);
    setFormError(null);

    try {
      await api.patch('/users/me', { allergies: draft });
      updateUserProfile({ allergies: draft });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.userProfile });
      showToast(t('allergies.profile.saved'));
      allowLeaveRef.current = true;
      navigation.goBack();
    } catch (error) {
      setFormError(
        t(axios.isAxiosError(error) ? getAxiosErrorTranslationKey(error) : 'errors.network_internal_server_error'),
      );
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.flex}>
      <View style={[styles.root, { backgroundColor: colors.background.primary }]} testID="allergies-screen">
        <ScreenGlow />
        <ScrollView
          contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + surface.screen.topGap }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          style={styles.flex}
        >
          <ScreenTitle
            title={t('allergies.profile.screenTitle')}
            subtitle={t('allergies.picker.subtitle')}
            back={{ label: t('navigation.me'), accessibilityLabel: t('common.actions.back'), onPress: () => { navigation.goBack(); } }}
          />

          <AllergiesPicker value={draft} onChange={setDraft} disabled={isSaving} appearance="surface" />
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
          {formError ? (
            <Text style={[styles.error, { color: colors.surface.tones.red.fg }]} accessibilityRole="alert">
              {formError}
            </Text>
          ) : null}
          <PrimaryButton
            label={t('allergies.profile.save')}
            onPress={() => { void handleSave(); }}
            disabled={!hasChanges || isSaving}
            loading={isSaving}
            testID="allergies-save"
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1 },
  scrollContent: { paddingHorizontal: surface.screen.paddingX, paddingBottom: spacing['4xl'], gap: spacing.lg },
  footer: { paddingHorizontal: surface.screen.paddingX, paddingTop: spacing.md, gap: spacing.sm },
  error: { fontFamily: fonts.body, fontSize: fontSizes.sm },
});
