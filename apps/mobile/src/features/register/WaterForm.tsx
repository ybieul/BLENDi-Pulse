// CP-N2.2 — Água pelo Painel: "+1 copo" num toque, ou outra quantidade na
// unidade da conta (ml ou fl oz; a API grava ml inteiro).

import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { QUICK_WATER_GLASS_ML, type LocalDate } from '@blendi/shared';

import { NumericKeyboardAccessory } from '../../components/ui/NumericKeyboardAccessory';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { useNumericFieldChain } from '../../hooks/useNumericFieldChain';
import { useUnits } from '../../hooks/useUnits';
import type { TranslationKey } from '../../locales/i18n';
import { HydrationServiceError, deleteHydrationLog, logWater } from '../../services/hydration.service';
import { logWaterOrQueue } from '../../utils/offlineSubmit.utils';
import { invalidateAfterDiaryChange } from '../../utils/diaryInvalidation.utils';
import { createHydrationSubmissionIds } from '../../utils/hydrationSubmission.utils';
import { showToast } from '../../utils/toast.events';
import { readWaterAmountMl, waterAmountRange } from './quickLog.utils';
import { useRegisterFormStyles } from './useRegisterFormStyles';

const FIELDS = ['amount'] as const;
const ACCESSORY_ID = 'register-water-accessory';

export interface WaterFormProps {
  localDate: LocalDate;
  onDone: () => void;
}

export function WaterForm({ localDate, onDone }: WaterFormProps) {
  const styles = useRegisterFormStyles();
  const { t } = useAppTranslation();
  const { formatDecimal } = useFormatNumbers();
  const { displayVolume, volumeUnit } = useUnits();
  const queryClient = useQueryClient();
  const { fieldProps, accessoryProps } = useNumericFieldChain(FIELDS, ACCESSORY_ID);

  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  const mountedRef = useRef(true);
  const idsRef = useRef(createHydrationSubmissionIds(new Date(), localDate));
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const submit = async (amountMl: number) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setIsSaving(true);
    setMessage(null);
    try {
      // CP-N2.3: sem internet, erro de rede, 5xx ou 429 → fila (dia do registro).
      const outcome = await logWaterOrQueue(amountMl, idsRef.current);
      if (outcome.status === 'queued') {
        showToast({ message: t('register.queued'), forceCustom: true });
        if (mountedRef.current) onDone();
        return;
      }
      const saved = outcome.result.data.log;
      if (saved.amountMl !== amountMl) {
        // Uma tentativa anterior foi gravada sem a resposta chegar e a pessoa
        // escolheu outra quantidade: troca, em vez de ficar com a antiga.
        await deleteHydrationLog(saved.id);
        idsRef.current = createHydrationSubmissionIds(new Date(), localDate);
        await logWater(amountMl, idsRef.current);
      }
      showToast({ message: t('register.saved'), forceCustom: true });
      if (mountedRef.current) onDone();
      await invalidateAfterDiaryChange(queryClient, [localDate], 'water');
    } catch (error) {
      const key = error instanceof HydrationServiceError ? error.translationKey : 'errors.network.server';
      const text = t(key as TranslationKey);
      if (mountedRef.current) setMessage(text);
      else showToast({ message: text, forceCustom: true, tone: 'error' });
      // Só a falha destrava: gravado, um toque na folha descendo não reenvia.
      savingRef.current = false;
      if (mountedRef.current) setIsSaving(false);
    }
  };

  const handleOther = () => {
    const amountMl = readWaterAmountMl(amount, volumeUnit);
    if (amountMl === null) {
      const { min, max } = waterAmountRange(volumeUnit);
      setMessage(t('diary.edit.invalidNumber', { min: formatDecimal(min), max: formatDecimal(max) }));
      return;
    }
    void submit(amountMl);
  };

  const canSaveOther = amount.trim() !== '' && !isSaving;

  return (
    <View style={styles.form} testID="water-form">
      <Pressable
        testID="water-add-glass"
        accessibilityRole="button"
        accessibilityState={{ disabled: isSaving, busy: isSaving }}
        disabled={isSaving}
        onPress={() => void submit(QUICK_WATER_GLASS_ML)}
        style={[styles.button, styles.primary, isSaving && styles.disabled]}
      >
        <Text style={[styles.buttonText, styles.primaryText]}>
          {t('register.water.addGlass', { glass: displayVolume(QUICK_WATER_GLASS_ML) })}
        </Text>
      </Pressable>

      <View>
        <Text style={styles.label}>{t('register.water.other', { unit: volumeUnit })}</Text>
        <TextInput
          testID="water-amount"
          value={amount}
          onChangeText={value => {
            setMessage(null);
            setAmount(value);
          }}
          keyboardType={volumeUnit === 'ml' ? 'number-pad' : 'decimal-pad'}
          style={styles.input}
          accessibilityLabel={t('register.water.other', { unit: volumeUnit })}
          {...fieldProps('amount')}
        />
      </View>

      {message ? (
        <Text style={styles.error} testID="water-message" accessibilityRole="alert" accessibilityLiveRegion="assertive">
          {message}
        </Text>
      ) : null}

      <Pressable
        testID="water-save"
        accessibilityRole="button"
        accessibilityState={{ disabled: !canSaveOther, busy: isSaving }}
        disabled={!canSaveOther}
        onPress={handleOther}
        style={[styles.button, !canSaveOther && styles.disabled]}
      >
        <Text style={styles.buttonText}>{t('register.water.save')}</Text>
      </Pressable>

      <NumericKeyboardAccessory nativeID={ACCESSORY_ID} {...accessoryProps} />
    </View>
  );
}
