// apps/mobile/src/features/diet/hooks/useDietFormat.ts
// CP-N3.2 — Formatação da dieta no idioma da conta, sem número solto:
// • formatActiveFrom('2026-12-16') → "16/12" (pt-BR) / "12/16" (en). A data é
//   LOCAL (YYYY-MM-DD): useDateFormat a lê ao meio-dia no fuso da conta —
//   `new Date(activeFrom)` mostraria o dia anterior em UTC−3 (risco F1).
// • weekdayShort(iso) / weekdayLong(iso): ISO 1 = segunda … 7 = domingo, a
//   partir de uma data REAL da semana atual (addDays + localDateWeekday do
//   shared) — nunca getDay() cru.
// • formatMealTime('07:30') → "07:30" (pt-BR) / "7:30 AM" (en): a dieta
//   guarda 'HH:MM' 24 h; a exibição segue o idioma.
// • unitLabel(unit, quantidade): FOOD_UNITS traduzidas com plural (risco c).
// • formatQuantity: até 2 casas, vírgula no pt-BR.
// • listText / sentencesText: juntam textos (rótulos do leitor de tela) com a
//   pontuação do idioma (diet.a11y.*) — nada de ', ' / '. ' no código.
//   (Intl.ListFormat não existe no Hermes deste RN.)
// • totalsA11y: "1 grama de proteína" / "2 gramas…" — plural por nutriente.

import { useCallback, useMemo } from 'react';
import {
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_MACRO_DECIMALS,
  DIET_QUANTITY_DECIMALS,
  addDays,
  localDateWeekday,
  roundNutrient,
  type FoodUnit,
  type NutrientTotals,
} from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useDateFormat } from '../../../hooks/useDateFormat';
import { useFormatNumbers } from '../../../hooks/useFormatNumbers';
import { useToday } from '../../../hooks/useToday';
import { toIntlLocale } from '../../../utils/intlLocale';

// Casas decimais (quantidade e macros): fonte única no shared (dietConstants),
// reexportadas aqui para as telas que já importam deste hook.
export { DIET_MACRO_DECIMALS, DIET_QUANTITY_DECIMALS };

const TIME_PARTS = /^(\d{2}):(\d{2})$/;

export function useDietFormat() {
  const { t, locale } = useAppTranslation();
  const { formatShortDate } = useDateFormat();
  const { formatDecimal, formatCount } = useFormatNumbers();
  const today = useToday();
  const intlLocale = toIntlLocale(locale);

  const weekdayFormatters = useMemo(
    () => ({
      short: new Intl.DateTimeFormat(intlLocale, { weekday: 'short', timeZone: 'UTC' }),
      long: new Intl.DateTimeFormat(intlLocale, { weekday: 'long', timeZone: 'UTC' }),
      time: new Intl.DateTimeFormat(intlLocale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }),
      // Texto de CAMPO: sem separador de milhar ("1.500" viraria 1,5 no pt-BR — risco G1).
      input: (decimals: number) =>
        new Intl.NumberFormat(intlLocale, { minimumFractionDigits: 0, maximumFractionDigits: decimals, useGrouping: false }),
    }),
    [intlLocale],
  );

  /** Data (YYYY-MM-DD) da semana de hoje que cai no dia ISO pedido. */
  const dateOfWeekday = useCallback(
    (isoWeekday: number) => addDays(today, isoWeekday - localDateWeekday(today)),
    [today],
  );

  const formatWeekday = useCallback(
    (isoWeekday: number, style: 'short' | 'long') => {
      const [year, month, day] = dateOfWeekday(isoWeekday).split('-').map(Number);
      const date = new Date(0);
      date.setUTCFullYear(year, month - 1, day);
      const text = weekdayFormatters[style].format(date).replace('.', '');
      return text.charAt(0).toLocaleUpperCase(intlLocale) + text.slice(1);
    },
    [dateOfWeekday, intlLocale, weekdayFormatters],
  );

  return useMemo(
    () => ({
      formatActiveFrom: (localDate: string) => formatShortDate(localDate),
      weekdayShort: (isoWeekday: number) => formatWeekday(isoWeekday, 'short'),
      weekdayLong: (isoWeekday: number) => formatWeekday(isoWeekday, 'long'),
      formatMealTime: (time: string | null | undefined): string | null => {
        const match = time ? TIME_PARTS.exec(time) : null;
        if (!match) return null;
        const date = new Date(0);
        date.setUTCHours(Number(match[1]), Number(match[2]), 0, 0);
        return weekdayFormatters.time.format(date);
      },
      unitLabel: (unit: FoodUnit, quantity: number) =>
        t(`diet.units.${unit}`, { count: quantity }),
      formatQuantity: (quantity: number) => formatDecimal(quantity, DIET_QUANTITY_DECIMALS),
      formatMacro: (grams: number) => formatDecimal(grams, DIET_MACRO_DECIMALS),
      formatKcal: (kcal: number) => formatCount(Math.round(kcal)),
      /** Valor para pôr DENTRO de um campo (sem milhar; aceito por parseStrictDecimal). */
      formatInputNumber: (value: number, decimals: number) => weekdayFormatters.input(decimals).format(value),
      /**
       * Nome exibido de um tipo de dia: o padrão (all_days) SEMPRE pelo i18n
       * do idioma atual — o nome gravado é o do idioma em que a dieta nasceu.
       */
      dayTypeLabel: (type: { id: string; name: string }) =>
        type.id === DIET_DEFAULT_DAY_TYPE_ID ? t('diet.dayTypes.allDays') : type.name,
      /** Junta partes de um rótulo do leitor de tela com o separador de lista do idioma. */
      listText: (parts: ReadonlyArray<string>) => parts.join(t('diet.a11y.listSeparator')),
      /** Junta frases de um rótulo do leitor de tela com o separador de frase do idioma. */
      sentencesText: (parts: ReadonlyArray<string>) => parts.join(t('diet.a11y.sentenceSeparator')),
      /** Totais lidos pelo leitor de tela, com plural por nutriente ("1 grama", "2 gramas"). */
      totalsA11y: (totals: NutrientTotals) => {
        const kcal = Math.round(totals.calories);
        const macro = (grams: number) => ({ count: roundNutrient(grams), value: formatDecimal(grams, DIET_MACRO_DECIMALS) });
        return t('diet.totals.a11y', {
          kcal: t('diet.totals.a11yKcal', { count: kcal, value: formatCount(kcal) }),
          protein: t('diet.totals.a11yProtein', macro(totals.protein)),
          carbs: t('diet.totals.a11yCarbs', macro(totals.carbs)),
          fat: t('diet.totals.a11yFat', macro(totals.fat)),
        });
      },
    }),
    [formatCount, formatDecimal, formatShortDate, formatWeekday, t, weekdayFormatters],
  );
}
