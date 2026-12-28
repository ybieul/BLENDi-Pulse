import type { LocalDate } from '@blendi/shared';

import { localDateFormat } from './localDateFormat';

const d = (value: string) => value as LocalDate;

describe('CP-N4.1 — datas curtas do calendário', () => {
  it('pt-BR', () => {
    const format = localDateFormat('pt-BR');
    expect(format.dayMonth(d('2026-11-23'))).toBe('23 nov');
    expect(format.weekdayDay(d('2026-06-19'))).toBe('Sex 19');
    expect(format.month(d('2026-12-01'))).toBe('dez');
    expect(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'].map(x => format.weekdayInitial(d(x))).join('')).toBe('STQQSSD');
    expect(format.hour(12)).toBe('12h');
    expect(format.timeOfDay(490)).toBe('08:10');
  });
  it('en', () => {
    const format = localDateFormat('en');
    expect(format.dayMonth(d('2026-11-23'))).toBe('Nov 23');
    expect(format.weekdayDay(d('2026-06-19'))).toBe('Fri 19');
    expect(format.hour(12).replace(/\s/g, ' ')).toBe('12 PM');
    expect(format.hour(0).replace(/\s/g, ' ')).toBe('12 AM');
    expect(format.timeOfDay(490).replace(/\s/g, ' ')).toBe('8:10 AM');
  });
});
