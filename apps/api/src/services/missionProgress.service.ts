import { XP_EVENTS, DAILY_MISSIONS_PER_DAY, FREE_PANTRY_SCANS_PER_MONTH } from '@blendi/shared';
import { DailyMissionModel, type IDailyMissionItem, type DailyMissionDocument } from '../models/DailyMission';
import { UserModel } from '../models/User';
import { FavoriteModel } from '../models/Favorite';
import { awardXP } from './xp.service';
import { MISSION_DEFINITIONS, MISSION_POOLS, FALLBACK_MISSION_TYPES } from '../config/missionDefinitions';
import { todayLocalDateKey } from '../utils/timezone.utils';

import { ENTITLEMENT_PROJECTION, getEntitlement } from '../utils/entitlement.utils';
const MISSION_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_RESULT = {
  missionUpdated: false,
  missionCompleted: false,
  allMissionsCompleted: false,
  totalXPAwarded: 0,
};

type MissionXPType = Parameters<typeof awardXP>[1];

type MissionGenerationUser = {
  goal: keyof typeof MISSION_POOLS;
  supplementStack?: Array<{ isActive?: boolean }>;
  scanCount?: number;
  isPro?: boolean;
};

function isDuplicateKeyError(err: unknown): err is { code: number } {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 11000;
}

// CP-N0.3a: dia local de `now` pelo módulo de datas do shared (mesmo
// formato 'YYYY-MM-DD' de antes). Fica igual à chave do XP (xp.service).
export function formatMissionDate(timezone: string, now: Date = new Date()): string {
  return todayLocalDateKey(timezone, now);
}

function shuffleInPlace(values: string[]): void {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [values[index], values[randomIndex]] = [values[randomIndex], values[index]];
  }
}

function getMissionDefinition(type: string) {
  const definition = MISSION_DEFINITIONS.find(item => item.type === type);

  if (!definition) {
    throw new Error(`Mission definition not found for type: ${type}`);
  }

  return definition;
}

function resolveMissionXPReward(xpRewardType: string): number {
  // xpRewardType vem de MissionDefinition.xpRewardType (string simples, não
  // restrito a keyof XP_EVENTS em tempo de compilação) — os 10 valores
  // mission*/missionBonus usados em missionDefinitions.ts são um subset já
  // verificado de XP_EVENTS (@blendi/shared), a única fonte de verdade de
  // recompensas de XP do projeto. Antes desta correção, este arquivo mantinha
  // uma cópia manual duplicada (MISSION_XP_REWARDS) usada só para exibição —
  // removida para eliminar o risco de as duas tabelas divergirem no futuro.
  const xpReward = XP_EVENTS[xpRewardType as keyof typeof XP_EVENTS];

  if (!Number.isInteger(xpReward) || xpReward <= 0) {
    throw new Error(`Mission XP reward not found for type: ${xpRewardType}`);
  }

  return xpReward;
}

async function reconcileMissionBonus(
  userId: string,
  timezone: string,
  dailyMissionDocument: DailyMissionDocument
): Promise<{ allMissionsCompleted: boolean; totalXPAwarded: number }> {
  // Leitura fresca em vez do snapshot do findOneAndUpdate que chamou esta função:
  // sob escritas concorrentes, o snapshot pode não refletir uma missão completada
  // por outra requisição no meio-tempo — o findById sempre reflete o estado mais
  // recente já commitado no MongoDB.
  const freshDocument = await DailyMissionModel.findById(dailyMissionDocument._id).lean();

  if (!freshDocument) {
    return {
      allMissionsCompleted: false,
      totalXPAwarded: 0,
    };
  }

  const allMissionsCompleted = freshDocument.missions.every(item => item.completed);

  if (!allMissionsCompleted || freshDocument.bonusAwarded) {
    return {
      allMissionsCompleted,
      totalXPAwarded: 0,
    };
  }

  const bonusXPResult = await awardXP(userId, 'missionBonus' as MissionXPType, timezone);
  let totalXPAwarded = 0;

  if (bonusXPResult.awarded) {
    totalXPAwarded += bonusXPResult.amount;
  }

  await DailyMissionModel.updateOne(
    {
      _id: freshDocument._id,
      bonusAwarded: false,
    },
    {
      $set: {
        bonusAwarded: true,
      },
    }
  );

  return {
    allMissionsCompleted: true,
    totalXPAwarded,
  };
}

async function generateDailyMissions(
  user: MissionGenerationUser,
  localDate: string
): Promise<[IDailyMissionItem, IDailyMissionItem, IDailyMissionItem]> {
  if (!MISSION_DATE_PATTERN.test(localDate)) {
    throw new Error(`Invalid mission date: ${localDate}`);
  }

  const goalPool = MISSION_POOLS[user.goal];

  if (!goalPool) {
    throw new Error(`Mission pool not found for goal: ${String(user.goal)}`);
  }

  const activeSupplementCount = Array.isArray(user.supplementStack)
    ? user.supplementStack.filter(item => item?.isActive === true).length
    : 0;
  const favoriteCount = await FavoriteModel.countDocuments({ userId: userIdFromGenerationUser(user) });
  const shouldRemoveScanPantry = !getEntitlement(user).isPro && (user.scanCount ?? 0) >= FREE_PANTRY_SCANS_PER_MONTH;

  const filteredPool = goalPool.filter(entry => {
    if (entry.type === 'completeSuppStack' && activeSupplementCount === 0) {
      return false;
    }

    if (entry.type === 'makeBlendFromFavorite' && favoriteCount === 0) {
      return false;
    }

    if (entry.type === 'scanPantry' && shouldRemoveScanPantry) {
      return false;
    }

    return true;
  });

  const normalizedPool = [...filteredPool];
  const selectedTypeSet = new Set(normalizedPool.map(entry => entry.type));

  for (const fallbackType of FALLBACK_MISSION_TYPES) {
    if (selectedTypeSet.size >= DAILY_MISSIONS_PER_DAY) {
      break;
    }

    if (!selectedTypeSet.has(fallbackType)) {
      normalizedPool.push({ type: fallbackType, weight: 1 });
      selectedTypeSet.add(fallbackType);
    }
  }

  if (selectedTypeSet.size < DAILY_MISSIONS_PER_DAY) {
    throw new Error(`Unable to build a mission pool with at least ${DAILY_MISSIONS_PER_DAY} unique mission types.`);
  }

  const expandedPool = normalizedPool.flatMap(entry => Array(entry.weight).fill(entry.type));
  shuffleInPlace(expandedPool);

  const selectedTypes: string[] = [];
  const seenTypes = new Set<string>();

  for (const type of expandedPool) {
    if (seenTypes.has(type)) {
      continue;
    }

    selectedTypes.push(type);
    seenTypes.add(type);

    if (selectedTypes.length === DAILY_MISSIONS_PER_DAY) {
      break;
    }
  }

  if (selectedTypes.length < DAILY_MISSIONS_PER_DAY) {
    throw new Error(`Unable to select ${DAILY_MISSIONS_PER_DAY} unique daily mission types.`);
  }

  return selectedTypes.map(type => {
    const definition = getMissionDefinition(type);

    return {
      missionId: globalThis.crypto.randomUUID(),
      type: definition.type,
      titleKey: definition.titleKey,
      descriptionKey: definition.descriptionKey,
      requirement: definition.requirement,
      progress: 0,
      completed: false,
      xpReward: resolveMissionXPReward(definition.xpRewardType),
    };
  }) as [IDailyMissionItem, IDailyMissionItem, IDailyMissionItem];
}

function userIdFromGenerationUser(user: MissionGenerationUser & { _id?: unknown }): unknown {
  if (!('_id' in user) || user._id == null) {
    throw new Error('User _id is required to generate daily missions.');
  }

  return user._id;
}

async function findOrCreateDailyMission(userId: string, missionDate: string): Promise<DailyMissionDocument> {
  const existingMissionDocument = await DailyMissionModel.findOne({ userId, missionDate });

  if (existingMissionDocument) {
    return existingMissionDocument;
  }

  const user = await UserModel.findById(userId).select({
    goal: 1,
    supplementStack: 1,
    scanCount: 1,
    ...ENTITLEMENT_PROJECTION,
  });

  if (!user) {
    throw new Error('User not found.');
  }

  const missions = await generateDailyMissions(user as MissionGenerationUser & { _id: unknown }, missionDate);

  try {
    await DailyMissionModel.insertOne({
      userId,
      missionDate,
      missions,
      bonusAwarded: false,
    });
  } catch (err) {
    if (!isDuplicateKeyError(err)) {
      throw err;
    }
  }

  const createdMissionDocument = await DailyMissionModel.findOne({ userId, missionDate });

  if (!createdMissionDocument) {
    throw new Error('Daily mission document could not be created.');
  }

  return createdMissionDocument;
}

export async function updateMissionProgress(userId: string, missionType: string, timezone: string) {
  const missionDate = formatMissionDate(timezone);
  const dailyMissionDocument = await findOrCreateDailyMission(userId, missionDate);
  const mission = dailyMissionDocument.missions.find(item => item.type === missionType);

  if (!mission) {
    const bonusResult = await reconcileMissionBonus(userId, timezone, dailyMissionDocument);

    return {
      missionUpdated: false,
      missionCompleted: false,
      allMissionsCompleted: bonusResult.allMissionsCompleted,
      totalXPAwarded: bonusResult.totalXPAwarded,
    };
  }

  if (mission.completed) {
    const bonusResult = await reconcileMissionBonus(userId, timezone, dailyMissionDocument);

    return {
      missionUpdated: false,
      missionCompleted: false,
      allMissionsCompleted: bonusResult.allMissionsCompleted,
      totalXPAwarded: bonusResult.totalXPAwarded,
    };
  }

  const incrementedMissionDocument = await DailyMissionModel.findOneAndUpdate(
    {
      _id: dailyMissionDocument._id,
      'missions.type': missionType,
      'missions.completed': false,
    },
    {
      $inc: {
        'missions.$.progress': 1,
      },
    },
    {
      new: true,
    }
  );

  if (!incrementedMissionDocument) {
    return DEFAULT_RESULT;
  }

  const incrementedMission = incrementedMissionDocument.missions.find(item => item.type === missionType);

  if (!incrementedMission) {
    return DEFAULT_RESULT;
  }

  let missionCompleted = false;
  let allMissionsCompleted = false;
  let totalXPAwarded = 0;
  let currentMissionDocument = incrementedMissionDocument;

  if (incrementedMission.progress >= incrementedMission.requirement) {
    const completedMissionDocument = await DailyMissionModel.findOneAndUpdate(
      {
        _id: incrementedMissionDocument._id,
        'missions.type': missionType,
        'missions.completed': false,
      },
      {
        $set: {
          'missions.$.completed': true,
        },
      },
      {
        new: true,
      }
    );

    if (completedMissionDocument) {
      currentMissionDocument = completedMissionDocument;
      missionCompleted = true;

      const missionDefinition = getMissionDefinition(missionType);
      const missionXPResult = await awardXP(userId, missionDefinition.xpRewardType as MissionXPType, timezone);

      if (missionXPResult.awarded) {
        totalXPAwarded += missionXPResult.amount;
      }
    }
  }

  const bonusResult = await reconcileMissionBonus(userId, timezone, currentMissionDocument);
  allMissionsCompleted = bonusResult.allMissionsCompleted;
  totalXPAwarded += bonusResult.totalXPAwarded;

  return {
    missionUpdated: true,
    missionCompleted,
    allMissionsCompleted,
    totalXPAwarded,
  };
}

export async function getDailyMissionsForUser(userId: string, timezone: string): Promise<DailyMissionDocument> {
  const missionDate = formatMissionDate(timezone);
  return findOrCreateDailyMission(userId, missionDate);
}
