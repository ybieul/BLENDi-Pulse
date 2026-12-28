// CP-N4.4 (decisão 1) — Frases prontas da capa do relatório, uma por regra
// (WEEKLY_HEADLINE_KEYS), em en e pt-BR. O servidor escolhe a CHAVE e os
// parâmetros (weeklyHeadline, weeklyReportRules.ts); o app monta o texto com
// formatWeeklyHeadline.
//
// Regras do texto (o teste weeklyReportRules.test.ts confere): uma frase
// curta (até WEEKLY_HEADLINE_MAX_CHARS com os parâmetros no maior valor), sem
// travessão, sem "!", em tom de incentivo, sem comemorar calorias baixas nem
// peso.

import type { Locale } from '../types';
import type { WeeklyHeadlineKey } from './weeklyReportConstants';

export type WeeklyHeadlineParams = Readonly<Record<string, number>>;

export const WEEKLY_HEADLINES: Readonly<Record<Locale, Readonly<Record<WeeklyHeadlineKey, string>>>> = {
  en: {
    noLogs: 'A new week starts now. One log already makes a difference.',
    roundWeek: 'A well-rounded week, goals hit almost every day.',
    dietStrong: 'Diet followed in {{percent}}% of planned meals.',
    steadyProteinClose: 'A steady week, protein almost there.',
    steadyProteinHit: 'A steady week with protein on track.',
    waterWeekendMissing: 'Water on track, just the weekend left to log.',
    waterStrong: 'Water on track on {{days}} of {{total}} days.',
    weekendMissing: 'Weekdays logged, the weekend is up next.',
    steady: 'A steady week, {{days}} of {{total}} days logged.',
    supplementsStrong: 'Supplements on track all week.',
    caloriesInRange: 'Calories in range on {{days}} days this week.',
    started: 'Logs on {{days}} of {{total}} days this week.',
  },
  'pt-BR': {
    noLogs: 'Uma semana nova começa. Um registro já faz diferença.',
    roundWeek: 'Semana redonda, metas batidas quase todo dia.',
    dietStrong: 'Dieta seguida em {{percent}}% das refeições planejadas.',
    steadyProteinClose: 'Semana constante, proteína quase lá.',
    steadyProteinHit: 'Semana constante e proteína em dia.',
    waterWeekendMissing: 'Água em dia, faltou registrar o fim de semana.',
    waterStrong: 'Água em dia em {{days}} dos {{total}} dias.',
    weekendMissing: 'Dias úteis registrados, o fim de semana fica para a próxima.',
    steady: 'Semana constante, {{days}} de {{total}} dias registrados.',
    supplementsStrong: 'Suplementos em dia na semana.',
    caloriesInRange: 'Calorias na faixa em {{days}} dias da semana.',
    started: 'Registros em {{days}} de {{total}} dias da semana.',
  },
};

const PLACEHOLDER = /\{\{(\w+)\}\}/g;

/**
 * O texto da frase no idioma (en quando o idioma não é conhecido). Parâmetro
 * que falta fica vazio; `formatNumber` formata os números (o app passa o do
 * idioma). Chave desconhecida (API mais nova): null, e o app mostra a frase
 * padrão.
 */
export function formatWeeklyHeadline(
  key: string,
  params: WeeklyHeadlineParams,
  locale: string,
  formatNumber: (value: number) => string = String
): string | null {
  const texts = WEEKLY_HEADLINES[(locale in WEEKLY_HEADLINES ? locale : 'en') as Locale];
  const template = (texts as Readonly<Record<string, string>>)[key];
  if (template === undefined) return null;
  return template.replace(PLACEHOLDER, (_match, name: string) => {
    const value = params[name];
    return typeof value === 'number' && Number.isFinite(value) ? formatNumber(value) : '';
  });
}
