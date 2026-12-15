// packages/shared/src/schemas/dailyMission.ts
// CP-N2.2 — Resposta de GET /daily-missions (`data.dailyMission`), usada pelo
// teste de contrato da API e pela conferência do cache guardado no aparelho.
// Campos internos do banco (_id, userId, __v) vêm na resposta e são ignorados.

import { z } from 'zod';

export const dailyMissionItemSchema = z.object({
  missionId: z.string().min(1),
  type: z.string().min(1),
  titleKey: z.string().min(1),
  descriptionKey: z.string().min(1),
  requirement: z.number().int().min(1),
  progress: z.number().int().min(0),
  completed: z.boolean(),
  xpReward: z.number(),
});
export type DailyMissionItem = z.infer<typeof dailyMissionItemSchema>;

export const dailyMissionSchema = z.object({
  missionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  // Sem tamanho fixo: o total por dia é regra do servidor (DAILY_MISSIONS_PER_DAY).
  missions: z.array(dailyMissionItemSchema).min(1),
  bonusAwarded: z.boolean(),
  xpAvailable: z.number(),
  completedCount: z.number().int().min(0),
  createdAt: z.string().optional(),
});
export type DailyMissionData = z.infer<typeof dailyMissionSchema>;
