// CP-R2 (decisão 3) — Edição dos ajustes do Perfil pela folha
// (EditSettingSheet), tirada do MeScreen sem mudança de comportamento:
// • tema: só local (sem API);
// • modelo e posse vão juntos (o texto de "outro modelo" só com posse 'other');
// • objetivo e gordura mudam a meta do dia (invalida Home e Diário) e o
//   usuário local recebe as metas devolvidas pelo PATCH;
// • modelo e objetivo limpam o cache do Pulse AI (melhor esforço);
// • erro vira aviso com o texto do erro.
import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import type { UserGoal } from '@blendi/shared';

import { api } from '../../config/api';
import { QUERY_KEYS } from '../../config/cache.config';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import type { SupportedLocale } from '../../locales/i18n';
import { useAuthStore } from '../../store/auth.store';
import { useThemeStore } from '../../store/theme.store';
import { isThemeMode } from '../../theme/themeMode';
import type { EditSettingDetails, EditSettingType, EditSettingValue } from '../../components/me/EditSettingSheet';
import { isBlenderOptionKey, resolveBlenderOption } from '../../utils/blenderOwnership.utils';
import { invalidateAfterGoalChange } from '../../utils/diaryInvalidation.utils';
import { getAxiosErrorTranslationKey } from '../../utils/error.utils';
import { showToast } from '../../utils/toast.utils';
import { pickReturnedTargets, type GoalPatchResponse } from './meProfile';

export function useSettingEdit() {
  const { t, changeLocale } = useAppTranslation();
  const queryClient = useQueryClient();
  const updateUserProfile = useAuthStore(state => state.updateUserProfile);
  const setThemeMode = useThemeStore(state => state.setMode);
  const [editingType, setEditingType] = useState<EditSettingType | null>(null);

  const confirmEdit = useCallback(
    async (nextValue: EditSettingValue, details?: EditSettingDetails) => {
      if (!editingType) return;

      // Tema é preferência 100% local — sem campo no backend e sem API.
      if (editingType === 'theme') {
        if (isThemeMode(nextValue)) setThemeMode(nextValue);
        setEditingType(null);
        return;
      }

      const nextValueKey = String(nextValue);
      const modelOption = editingType === 'model' && isBlenderOptionKey(nextValueKey) ? resolveBlenderOption(nextValueKey) : null;
      const otherBlenderModelText = details?.otherBlenderModel.trim() ?? '';

      let body: Record<string, unknown>;
      switch (editingType) {
        case 'model':
          if (!modelOption) return;
          body = {
            blendiModel: modelOption.blendiModel,
            blendiOwnership: modelOption.blendiOwnership,
            ...(modelOption.blendiOwnership === 'other' && { otherBlenderModel: otherBlenderModelText }),
          };
          break;
        case 'goal':
          body = { goal: nextValue };
          break;
        case 'fat':
          body = { dailyFatTarget: Number(nextValue) };
          break;
        case 'unitSystem':
          body = { unitSystem: nextValue };
          break;
        case 'language':
          body = { preferredLanguage: nextValue };
          break;
        default:
          return;
      }

      try {
        const response = await api.patch<GoalPatchResponse | undefined>('/users/me', body);
        if (editingType === 'goal' || editingType === 'fat') {
          // CP-N2.2: objetivo e gordura mudam a meta do dia (Home e Diário).
          await invalidateAfterGoalChange(queryClient);
        } else {
          await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.userProfile });
        }

        switch (editingType) {
          case 'model':
            if (modelOption) {
              updateUserProfile({
                blendiModel: modelOption.blendiModel,
                blendiOwnership: modelOption.blendiOwnership,
                otherBlenderModel: modelOption.blendiOwnership === 'other' && otherBlenderModelText.length > 0 ? otherBlenderModelText : null,
              });
            }
            break;
          case 'goal':
            // Trocar o goal recalcula as metas no backend: o usuário local
            // recebe só os campos numéricos que vieram na resposta.
            updateUserProfile({ goal: nextValue as UserGoal, ...pickReturnedTargets(response?.data?.data?.user) });
            break;
          case 'fat':
            updateUserProfile({ dailyFatTarget: Number(nextValue) });
            break;
          case 'unitSystem':
            updateUserProfile({ unitSystem: nextValue as 'metric' | 'imperial' });
            break;
          case 'language':
            updateUserProfile({ locale: nextValue as SupportedLocale });
            await changeLocale(nextValue as SupportedLocale);
            break;
        }

        // Receitas em cache podem não servir mais ao liquidificador ou à meta.
        if (editingType === 'model' || editingType === 'goal') {
          try {
            await api.delete('/pulse-ai/cache');
          } catch {
            // melhor esforço
          }
        }
      } catch (error) {
        const translationKey = axios.isAxiosError(error) ? getAxiosErrorTranslationKey(error) : 'errors.network_internal_server_error';
        showToast({ message: t(translationKey), tone: 'error' });
      } finally {
        setEditingType(null);
      }
    },
    [changeLocale, editingType, queryClient, setThemeMode, t, updateUserProfile],
  );

  return { editingType, setEditingType, confirmEdit };
}
