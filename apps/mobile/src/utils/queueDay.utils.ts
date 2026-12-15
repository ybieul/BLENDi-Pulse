// CP-N2.3 — "12/12" (no formato do idioma) do dia gravado num item da fila.
// Arquivo leve (sem i18n nem API): o aviso da fila e o envio usam.

import type { LocalDate } from '@blendi/shared';

export function formatQueueDay(localDate: LocalDate, language?: string): string {
  const [year, month, day] = localDate.split('-').map(Number);
  const date = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1));
  try {
    return new Intl.DateTimeFormat(language, { day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(date);
  } catch {
    return localDate;
  }
}
