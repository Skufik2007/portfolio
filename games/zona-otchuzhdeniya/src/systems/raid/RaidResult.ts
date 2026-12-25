/** Итог рейда — передаётся из сцены рейда на экран итогов и применяется к профилю. */

export type RaidOutcome = 'survived' | 'runthrough' | 'died' | 'mia';

export interface DamageLogEntry {
  time: number;
  part: string;
  damage: number;
  source: string;
  weapon: string;
  ammo: string;
  penetrated: boolean;
}

export interface KillerInfo {
  name: string;
  faction: string;
  weapon: string;
  ammo: string;
  part: string;
  cause: string;
}

export interface RaidResult {
  outcome: RaidOutcome;
  mapId: string;
  mapName: string;
  night: boolean;
  practice: boolean;
  timeInRaid: number;
  extractName: string | null;
  kills: Array<{ name: string; faction: string; headshot: boolean; weapon: string }>;
  damageDealt: number;
  xpGained: number;
  xpBreakdown: Record<string, number>;
  lootValue: number;
  lostValue: number;
  killer: KillerInfo | null;
  damageLog: DamageLogEntry[];
  questNotes: string[];
}
