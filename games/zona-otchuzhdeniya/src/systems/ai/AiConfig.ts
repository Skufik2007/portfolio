/** Профили поведения ИИ и общие настройки (data/ai/profiles.json). Отдельно от директора — без циклических импортов. */
import profilesJson from '../../data/ai/profiles.json';

export interface AiProfile {
  static: boolean;
  hostileTo: string[];
  visionRange: number;
  fovDeg: number;
  reaction: [number, number];
  accuracy: number;
  warmupShots: number;
  courage: number;
  fleeHp: number;
  useCover: number;
  flank: number;
  suppress: number;
  grenadeChance: number;
  heal: number;
  loot: number;
  hearingMult: number;
  patrol: boolean;
  holdPosition?: boolean;
  group: [number, number];
  guards?: number;
  guardProfile?: string;
  /** «Игрок»-ИИ: бродит по всей карте и уходит через эвакуацию. */
  roamer?: boolean;
  leaveAtFraction?: [number, number];
  damageMultCasual?: number;
  /** Множитель численности ночью (ночью другой состав ИИ). */
  nightCountMult?: number;
  names: string[];
  voice: Record<string, string[]>;
}

export const AI_CFG = profilesJson as unknown as {
  profiles: Record<string, AiProfile>;
  perception: { tickInterval: number; hearingTickInterval: number; forgetAfter: number; searchTime: number; suspiciousTime: number; reactionDistanceMult: number; lostSightToSearch: number };
  combat: {
    preferredRangeMeters: Record<string, number>;
    burst: Record<string, [number, number]>;
    burstPause: [number, number];
    aimJitterDeg: number;
    movingTargetMult: number;
    selfMovingMult: number;
    woundedMult: number;
    distanceSpreadPerMeter: number;
    coverSearchRadius: number;
    coverRepositionTime: [number, number];
    healThreshold: number;
    friendlyFireRadius: number;
    maxEngageMeters: number;
  };
  pathfinding: { maxExpansionsPerFrame: number; maxNodesPerSearch: number; repathInterval: number; doorCost: number; bushCost: number };
};
