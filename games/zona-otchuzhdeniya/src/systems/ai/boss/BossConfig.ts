/**
 * Конфиг боссов со свитой (data/ai/bosses.json). Поле brain выбирает поведение:
 *  - director (по умолчанию) — «подвижная стена» со щитом и охраной (DirectorBrain/GuardBrain);
 *  - ben — тактический отряд: командир и штурмовая группа (squad/*).
 */
import bossesJson from '../../../data/ai/bosses.json';
import type { ShieldConfig } from '../../combat/Shield';
import type { GatedLoot } from '../../raid/QuestHooks';

/** Общие поля любого босса. */
export interface BossBaseConfig {
  id: string;
  brain?: 'director' | 'ben';
  name: string;
  map: string;
  spawnChance: number;
  spawnDelaySec: number;
  zone: string;
  profile: string;
  loadout: string;
  hpMultiplier: number;
  radiusMeters: number;
  /** Гарантированный лут; сюжетные предметы — с условиями по заданиям (см. QuestHooks.GatedLoot). */
  guaranteedLoot: GatedLoot[];
  lootTable: string;
}

/** Босс со щитом и охраной («Директор»). */
export interface BossConfig extends BossBaseConfig {
  guardName: string;
  moveSpeedMultiplier: number;
  canSprint: boolean;
  turnSpeedDegPerSec: number;
  doorCost: number;
  preferredRange: [number, number];
  minRange: number;
  patrolPauseSec: [number, number];
  healHpFraction: number;
  healNoContactSec: number;
  checkOrderAfterSec: number;
  backToWallProbeMeters: number;
  voiceCooldownSec: number;
  loudness: { stepRadiusMult: number; shieldRattleEverySteps: number };
  shield: ShieldConfig;
  coverSlot: {
    maxOccupants: number;
    maxSec: number;
    cooldownSec: number;
    offset: { back: number; side: number };
    peekEverySec: [number, number];
    peekHoldSec: [number, number];
    leaveIfBossTurnDegPerSec: number;
    leaveIfBossRetreatSpeed: number;
  };
  guards: {
    count: number;
    profile: string;
    leashOverflowTiles: number;
    maxDistanceFromBoss: number;
    grenadeCooldownSec: number;
    formation: Array<{ back: number; side: number }>;
    loadoutPool: Array<{ id: string; w: number }>;
    uniqueItems: Array<{ id: string; chance: number }>;
  };
  intel: { delaySec: [number, number]; errorMeters: number };
  voice: Record<string, string[]>;
  guardVoice: Record<string, string[]>;
}

export type SquadRole = 'assault' | 'support' | 'breacher' | 'grenadier';

export type TacticId =
  | 'suppressManeuver'
  | 'fakeAssault'
  | 'fakeRetreat'
  | 'grenadeThenWait'
  | 'silentPause'
  | 'altRouteFlank'
  | 'doubleGrenade'
  | 'rocketThroughCover'
  | 'punishVulnerability'
  | 'holdExits';

export interface NvgGlowConfig {
  glowColor: string;
  glowIntensity: number;
  lootable: boolean;
}

export interface TacticsConfig {
  grenadeCooldownSec: number;
  rocketCooldownSec: number;
  rocketMinCampTimeSec: number;
  rocketMaxRangeMeters: number;
  silentPauseSec: [number, number];
  noRepeatLastTactics: number;
  tacticDurationSec: [number, number];
  decisionPauseSec: [number, number];
  grenadeWaitSec: [number, number];
  doubleGrenadePauseSec: [number, number];
  breachDelaySec: [number, number];
  fakeRetreatSec: [number, number];
  holdExitsSec: [number, number];
  punishWindowSec: number;
  campRadiusMeters: number;
  weights: Record<TacticId, number>;
}

export interface SquadMemoryConfig {
  dangerRadiusMeters: number;
  dangerTtlSec: number;
  dangerPathCost: number;
  confidenceDecayPerSec: number;
  searchTimeSec: number;
  corpseClearSec: number;
  lostContactSec: number;
}

/** Босс «Бен» (Бенджамин) и его штурмовой отряд. */
export interface BenConfig extends BossBaseConfig {
  brain: 'ben';
  fullName: string;
  replaces: string;
  spawnPoints: string[];
  patrolRoutes: string[];
  difficulty: number;
  leashOverflowTiles: number;
  ben: {
    nvg: NvgGlowConfig;
    commandPositionRange: [number, number];
    commandRepositionSec: number;
    shootAtPlayerWithinMeters: number;
    activationThreshold: number;
    walkStepLoudness: number;
    sneakStepLoudness: number;
    sneakSpeedMult: number;
    hunterMode: {
      retreatAfterFailedAttack: boolean;
      attackOnPlayerVulnerable: boolean;
      fakeRetreatChance: number;
      disengageSec: [number, number];
      stalkDistanceMeters: [number, number];
      waitForOpeningSec: [number, number];
      strikeSec: number;
      failedAttackDamage: number;
      healHpFraction: number;
      aggressiveWhenPlayerHurt: number;
      flashbangBeforeStrikeChance: number;
      tauntChance: number;
      tauntRadiusMult: number;
      fakeRetreatLoudMeters: number;
      vulnerabilityMemorySec: number;
    };
  };
  squad: Array<{ role: SquadRole; name: string; profile: string; loadout: string; rockets?: number }>;
  marchOrder: Array<SquadRole | 'commander'>;
  formation: { spacingMeters: number; cornerCheckSec: [number, number]; listenEverySec: [number, number]; listenSec: [number, number]; maxLagMeters: number };
  squadStepLoudness: number;
  squadNvg: NvgGlowConfig;
  panzerfaustLootable: boolean;
  intel: { delaySec: [number, number]; errorMeters: number };
  tactics: TacticsConfig;
  memory: SquadMemoryConfig;
  voice: { file: string; language: string; showTranslation: boolean; minIntervalPerSpeakerSec: number; minIntervalGroupSec: number };
  uniqueItems: Array<{ id: string; chance: number }>;
}

const ALL = (bossesJson as unknown as { bosses: Array<BossBaseConfig> }).bosses;

/** Боссы со щитом и охраной (как Директор). */
export const BOSSES: BossConfig[] = ALL.filter((b) => (b.brain ?? 'director') === 'director') as BossConfig[];

/** Боссы с тактическим отрядом (как Бен). */
export const BEN_BOSSES: BenConfig[] = ALL.filter((b) => b.brain === 'ben') as BenConfig[];

export function bossById(id: string): BossConfig | undefined {
  return BOSSES.find((b) => b.id === id);
}

export function benById(id: string): BenConfig | undefined {
  return BEN_BOSSES.find((b) => b.id === id);
}

export function bossesForMap(mapId: string): BossConfig[] {
  return BOSSES.filter((b) => b.map === mapId);
}

export function benBossesForMap(mapId: string): BenConfig[] {
  return BEN_BOSSES.filter((b) => b.map === mapId);
}
