// CP-N4.1 — Textos curtos de um DIA DE CALENDÁRIO (LocalDate) e de uma hora
// do relógio. Diferente de useDateFormat, que converte INSTANTES para o fuso:
// aqui não há instante, então o cálculo é todo em UTC e o fuso não muda nada.
// Formatadores criados uma vez por idioma (criar Intl é caro no Hermes, e o
// Progresso escreve dezenas de datas).

import { MINUTES_PER_HOUR, type LocalDate } from '@blendi/shared';

import type { SupportedLocale } from '../locales/i18n';
import { toIntlLocale } from './intlLocale';

const UTC = 'UTC';
const NOON = 'T12:00:00.000Z';

export interface LocalDateFormat {
  /** "23 nov" / "Nov 23". */
  dayMonth: (date: LocalDate) => string;
  /** "Sex 19" / "Fri 19". */
  weekdayDay: (date: LocalDate) => string;
  /** "Sex, 19 dez" / "Fri, Dec 19". */
  weekdayDayMonth: (date: LocalDate) => string;
  /** "nov" / "Nov". */
  month: (date: LocalDate) => string;
  /** "S" (segunda) / "M". */
  weekdayInitial: (date: LocalDate) => string;
  /** "sexta-feira" / "Friday". */
  weekdayLong: (date: LocalDate) => string;
  /** CP-N4.4 — "dezembro" / "December". */
  monthLong: (date: LocalDate) => string;
  /** CP-N4.4 — "Sex" / "Fri". */
  weekdayShort: (date: LocalDate) => string;
  /** CP-N4.4 — dia do mês: "19". */
  dayOfMonth: (date: LocalDate) => string;
  /** "12h" / "12 PM". */
  hour: (hour: number) => string;
  /** Minutos desde 00:00: "08:10" / "8:10 AM". */
  timeOfDay: (minutes: number) => string;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function build(locale: SupportedLocale): LocalDateFormat {
  const intl = toIntlLocale(locale);
  const formatter = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(intl, { timeZone: UTC, ...options });
  const dayMonthParts = formatter({ day: 'numeric', month: 'short' });
  const weekdayShort = formatter({ weekday: 'short' });
  const weekdayNarrow = formatter({ weekday: 'narrow' });
  const weekdayLong = formatter({ weekday: 'long' });
  const monthShort = formatter({ month: 'short' });
  const monthLong = formatter({ month: 'long' });
  const time = formatter({ timeStyle: 'short' });
  const hourOnly = formatter({ hour: 'numeric' });

  const at = (date: LocalDate) => new Date(`${date}${NOON}`);
  const atMinutes = (minutes: number) => new Date(Date.UTC(1, 0, 1, 0, minutes));
  const month = (date: LocalDate) => monthShort.format(at(date)).replace('.', '');
  const weekday = (date: LocalDate) => capitalize(weekdayShort.format(at(date)).replace('.', ''));
  // Só dia e mês, na ordem do idioma: sem o "de" e o ponto do pt-BR.
  const dayMonth = (date: LocalDate) =>
    dayMonthParts
      .formatToParts(at(date))
      .filter(part => part.type === 'day' || part.type === 'month')
      .map(part => part.value.replace('.', ''))
      .join(' ');

  return {
    dayMonth,
    weekdayDay: date => `${weekday(date)} ${at(date).getUTCDate()}`,
    weekdayDayMonth: date => `${weekday(date)}, ${dayMonth(date)}`,
    month,
    weekdayInitial: date => weekdayNarrow.format(at(date)).toUpperCase(),
    weekdayLong: date => weekdayLong.format(at(date)),
    monthLong: date => monthLong.format(at(date)),
    weekdayShort: weekday,
    dayOfMonth: date => String(at(date).getUTCDate()),
    hour: hour => (locale === 'en' ? hourOnly.format(atMinutes(hour * MINUTES_PER_HOUR)) : `${hour}h`),
    timeOfDay: minutes => time.format(atMinutes(minutes)),
  };
}

const cache = new Map<SupportedLocale, LocalDateFormat>();

export function localDateFormat(locale: SupportedLocale): LocalDateFormat {
  const known = cache.get(locale);
  if (known) return known;
  const created = build(locale);
  cache.set(locale, created);
  return created;
}
