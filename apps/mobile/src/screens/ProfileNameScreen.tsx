// apps/mobile/src/screens/ProfileNameScreen.tsx
// Tela "Seu nome" do perfil — teste no build EAS 25-26/11: contas Apple
// nasciam com o começo do e-mail como nome e não havia onde corrigir.
// Mesmo padrão da AllergiesScreen/NutritionGoalsScreen: voltar no topo,
// "Salvar" fixo no rodapé, PATCH /users/me só com firstName/lastName (o
// backend monta o nome completo e tira a marca de "nome a confirmar"),
// duplo toque barrado (isSavingRef) e confirmação ao sair com alteração não
// salva (beforeRemove). Nome é dado pessoal: nada aqui vai para log.
// CP-R2: visual do kit (título grande com voltar, aviso em InlineNotice,
// botão principal do kit, brilho da tela); a lógica é a de antes.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import axios from 'axios';

import { composeFullName, fontSizes, fonts, resolvePersonNameParts, spacing, surface } from '@blendi/shared';

import { api } from '../config/api';
import { QUERY_KEYS } from '../config/cache.config';
import { PersonNameFields } from '../components/profile/PersonNameFields';
import { ScreenGlow } from '../components/dataviz/RadialGlow';
import { InlineNotice, PrimaryButton, ScreenTitle } from '../components/surface';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import type { RootStackParamList } from '../navigation/types';
import { useAuthStore } from '../store/auth.store';
import { getAxiosErrorTranslationKey } from '../utils/error.utils';
import { validatePersonName } from '../utils/personName.utils';
import { showToast } from '../utils/toast.utils';

type ProfileNameScreenProps = NativeStackScreenProps<RootStackParamList, 'ProfileName'>;

export function ProfileNameScreen({ navigation }: ProfileNameScreenProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  const queryClient = useQueryClient();
  const authUser = useAuthStore((state) => state.user);
  const updateUserProfile = useAuthStore((state) => state.updateUserProfile);

  // Conta "a confirmar": o nome salvo é só o começo do e-mail — os campos
  // abrem vazios (com o sobrenome real, se houver) e um aviso explica.
  const needsConfirmation = authUser?.nameNeedsConfirmation === true;
  const saved = useMemo(() => resolvePersonNameParts(authUser ?? {}), [authUser]);
  const [firstName, setFirstName] = useState(needsConfirmation ? '' : saved.firstName);
  const [lastName, setLastName] = useState(saved.lastName);
  const [showErrors, setShowErrors] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);
  const allowLeaveRef = useRef(false);

  const validation = validatePersonName(firstName, lastName);
  const hasChanges =
    needsConfirmation ||
    validation.firstName !== saved.firstName ||
    validation.lastName !== saved.lastName;
  const isDirty = firstName !== (needsConfirmation ? '' : saved.firstName) || lastName !== saved.lastName;
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;

  useEffect(() => {
    return navigation.addListener('beforeRemove', (event) => {
      if (!isDirtyRef.current || allowLeaveRef.current) return;

      event.preventDefault();
      Alert.alert(t('me.name.unsavedTitle'), t('me.name.unsavedMessage'), [
        { text: t('me.name.unsavedKeep'), style: 'cancel' },
        {
          text: t('me.name.unsavedDiscard'),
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

    if (!validation.isValid) {
      setShowErrors(true);
      return;
    }

    isSavingRef.current = true;
    setIsSaving(true);
    setFormError(null);

    try {
      await api.patch('/users/me', { firstName: validation.firstName, lastName: validation.lastName });
      updateUserProfile({
        firstName: validation.firstName,
        lastName: validation.lastName,
        name: composeFullName(validation.firstName, validation.lastName),
        nameNeedsConfirmation: false,
      });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.userProfile });
      showToast(t('me.name.saved'));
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
      <View style={[styles.root, { backgroundColor: colors.background.primary }]} testID="profile-name-screen">
        <ScreenGlow />
        <ScrollView
          contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + surface.screen.topGap }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          style={styles.flex}
        >
          <ScreenTitle
            title={t('me.name.screenTitle')}
            subtitle={t('me.name.subtitle')}
            back={{ label: t('navigation.me'), accessibilityLabel: t('common.actions.back'), onPress: () => { navigation.goBack(); } }}
          />
          {needsConfirmation ? (
            <InlineNotice tone="warning" icon="info" text={t('me.name.confirmHint')} testID="profile-name-confirm-hint" />
          ) : null}

          <PersonNameFields
            firstName={firstName}
            lastName={lastName}
            onChangeFirstName={(value) => {
              setFirstName(value);
              setFormError(null);
            }}
            onChangeLastName={(value) => {
              setLastName(value);
              setFormError(null);
            }}
            firstNameLabel={t('me.name.firstNameLabel')}
            lastNameLabel={t('me.name.lastNameLabel')}
            firstNameError={showErrors ? validation.firstNameError : null}
            lastNameError={showErrors ? validation.lastNameError : null}
            editable={!isSaving}
            onSubmit={() => { void handleSave(); }}
            testIDPrefix="profile-name"
          />
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
          {formError ? (
            <Text style={[styles.error, { color: colors.surface.tones.red.fg }]} accessibilityRole="alert">
              {formError}
            </Text>
          ) : null}
          <PrimaryButton
            label={t('me.name.save')}
            onPress={() => { void handleSave(); }}
            disabled={!hasChanges || isSaving}
            loading={isSaving}
            testID="profile-name-save"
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
