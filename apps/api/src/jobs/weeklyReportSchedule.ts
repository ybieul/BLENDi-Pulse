// apps/api/src/jobs/weeklyReportSchedule.ts
// CP-N4.0 — Quando o relatório semanal é gerado (segunda-feira local, a
// partir das 9h). Saiu de notifications.jobs.ts para um módulo leve: o job
// e o seed de demonstração (services/demoSeed) usam o MESMO horário sem o
// seed importar o job inteiro (cron, env, push).

/** Dia da semana da geração (getUTCDay da hora local: 1 = segunda). */
export const WEEKLY_REPORT_LOCAL_MONDAY_WEEKDAY = 1;
/** Primeira hora local da geração. */
export const WEEKLY_REPORT_LOCAL_MONDAY_HOUR = 9;
