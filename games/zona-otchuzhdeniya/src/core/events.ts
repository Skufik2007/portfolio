/** Карта игровых событий. Системы публикуют, квесты/статистика/UI подписываются. */
import type { SoundEvent } from '../systems/perception/SoundSystem';

export interface ShotFiredEvent {
  shooterId: string;
  x: number;
  y: number;
  angle: number;
  weaponId: string;
  ammoId: string;
  suppressed: boolean;
}

export interface HitEvent {
  targetId: string;
  shooterId: string;
  part: string;
  damage: number;
  penetrated: boolean;
  armorHit: boolean;
  ammoId: string;
  weaponId: string;
  x: number;
  y: number;
  /** Направление прилёта пули (рад). */
  fromAngle: number;
  distance: number;
}

export interface KillEvent {
  killerId: string;
  victimId: string;
  victimFaction: string;
  victimName: string;
  weaponId: string;
  ammoId: string;
  part: string;
  distance: number;
  mapId: string;
  night: boolean;
  headshot: boolean;
}

export interface GameEvents {
  shot_fired: ShotFiredEvent;
  hit: HitEvent;
  sound_emitted: SoundEvent;
  item_picked: { characterId: string; defId: string; uid: string; fir: boolean };
  item_examined: { defId: string };
  container_searched: { containerId: string; table: string };
  body_searched: { bodyId: string };
  enemy_killed: KillEvent;
  character_died: { id: string; faction: string };
  player_died: { killerName: string; cause: string };
  extracted: { extractId: string; extractName: string; mapId: string };
  raid_started: { mapId: string; night: boolean };
  raid_ended: { outcome: string; mapId: string };
  zone_entered: { zoneId: string };
  zone_left: { zoneId: string };
  item_placed_in_zone: { zoneId: string; defId: string; uid: string };
  item_used: { characterId: string; defId: string };
  door_opened: { doorIndex: number; byId: string };
  door_unlocked: { doorIndex: number; keyId: string; byId: string };
  switch_activated: { switchId: string };
  flare_used: { x: number; y: number };
  notify: { text: string; kind?: 'info' | 'good' | 'bad' | 'quest' };
  profile_changed: Record<string, never>;
  quest_progress: { questId: string; objectiveId: string; value: number; target: number };
  quest_completed: { questId: string };
  skill_up: { skill: string; level: number };
  level_up: { level: number };
}
