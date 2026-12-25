/**
 * Общий «хост» инвентаря для хаба: экипировка игрока + тайник. Используется страницами
 * «Персонаж» и «Торговцы». Поддерживает мгновенную зарядку/разрядку магазинов, осмотр,
 * использование медицины (лечит между рейдами), модификацию оружия, вложенные контейнеры.
 */
import { Balance, items } from '../../config/GameData';
import { G } from '../../core/GameState';
import { characterGrids, type Equipment } from '../../systems/inventory/Equipment';
import { findSpace, place } from '../../systems/inventory/Grid';
import { loadOneRound, removeFromSource, unloadMagazine, type ItemSource } from '../../systems/inventory/InventoryOps';
import { makeUid } from '../../core/math';
import { forEachNested, type GridState, type ItemInstance } from '../../systems/inventory/Item';
import { applyMedical, medUseful } from '../../systems/health/MedicalSystem';
import type { HealthConfig } from '../../systems/health/BodyParts';
import { profileHealth } from '../../systems/profile/ProfileExt';
import { itemValue } from '../../systems/economy/Pricing';
import type { InvAction, InvHost } from '../inventory/InventoryView';
import { confirmDialog } from '../dom';
import { notify } from '../Notifications';
import type { Profile } from '../../systems/profile/Profile';

export class StashHost {
  openContainers: ItemInstance[] = [];
  weaponOpen: ItemInstance | null = null;
  /** Доп. действия (продажа, страховка) — задаёт страница. */
  extra: ((it: ItemInstance, src: ItemSource) => InvAction[]) | null = null;
  matches: ((it: ItemInstance) => boolean) | null = null;

  constructor(
    readonly profile: Profile,
    private readonly onChange: () => void,
  ) {}

  get eq(): Equipment {
    return this.profile.equipment;
  }

  get stash(): GridState {
    return this.profile.stash;
  }

  private playerGridSet(): Set<GridState> {
    const set = new Set<GridState>();
    const visit = (it: ItemInstance | null) => {
      if (!it) return;
      for (const g of it.grids ?? []) {
        set.add(g);
        for (const p of g.items) visit(p.item);
      }
    };
    Object.values(this.eq.slots).forEach((it) => visit(it));
    for (const g of this.eq.pockets) {
      set.add(g);
      for (const p of g.items) visit(p.item);
    }
    return set;
  }

  isKnown(it: ItemInstance): boolean {
    return it.examined !== false || this.profile.examined.includes(it.id);
  }

  host(): InvHost {
    const p = this.profile;
    return {
      inRaid: false,
      playerEq: this.eq,
      isKnown: (it) => this.isKnown(it),
      changed: () => this.onChange(),
      otherTargets: () => [{ grid: this.stash, owner: null }],
      playerTargets: () => characterGrids(this.eq, { includeSecure: true }).map((r) => ({ grid: r.grid, owner: r.owner })),
      isPlayerSource: (src) => {
        if (src.kind === 'slot') return src.eq === this.eq;
        if (src.kind === 'grid') return this.playerGridSet().has(src.grid);
        return false;
      },
      discard: async (it, src) => {
        if (!(await confirmDialog(`Уничтожить «${items().get(it.id).name}»?`, 'Да', 'Нет'))) return;
        removeFromSource(src, it);
        this.onChange();
      },
      examine: (it) => {
        it.examined = true;
        if (!p.examined.includes(it.id)) p.examined.push(it.id);
        notify(`Осмотрено: ${items().get(it.id).name}`, 'good');
        this.onChange();
      },
      use: (it, src) => {
        const def = items().get(it.id);
        const h = profileHealth(p);
        if (!medUseful(def, h)) {
          notify('Сейчас это не нужно');
          return;
        }
        const r = applyMedical(def, it, h, Balance.health as unknown as HealthConfig);
        if (r.applied && r.depleted) removeFromSource(src, it);
        this.onChange();
      },
      // В убежище магазины заряжаются и разряжаются мгновенно (в рейде — по времени)
      loadAmmo: (mag, ammo, src) => {
        let n = 0;
        while (loadOneRound(items(), mag, ammo, src)) n++;
        if (n) notify(`Заряжено патронов: ${n}`, 'good');
        this.onChange();
      },
      unload: (mag) => {
        const n = this.unloadToStash(mag);
        if (n) notify(`Разряжено патронов: ${n}`, 'good');
        if (mag.ammo?.length) notify('Не хватило места в тайнике', 'bad');
        this.onChange();
      },
      openContainer: (it) => {
        if (!this.openContainers.includes(it)) this.openContainers.push(it);
        this.onChange();
      },
      openWeapon: (it) => {
        this.weaponOpen = it;
        this.onChange();
      },
      priceOf: (it) => (this.isKnown(it) ? Math.round(itemValue(items(), it)) : null),
      extraActions: (it, src) => this.extra?.(it, src) ?? [],
      matches: this.matches ? (it) => (this.matches ? this.matches(it) : true) : undefined,
    };
  }

  /** Положить один патрон в тайник: в подходящий стак или новой пачкой. */
  private putRound(ammoId: string, fir: boolean): boolean {
    const db = items();
    for (const pl of this.stash.items) {
      if (pl.item.id === ammoId && !!pl.item.fir === fir && pl.item.count < db.get(ammoId).stack) {
        pl.item.count++;
        return true;
      }
    }
    const round: ItemInstance = { uid: makeUid(), id: ammoId, count: 1, fir };
    const spot = findSpace(db, this.stash, round);
    if (!spot) return false;
    place(this.stash, round, spot.x, spot.y, spot.r);
    return true;
  }

  /** Мгновенная разрядка магазина (или встроенного магазина) в тайник. Возвращает число патронов. */
  unloadToStash(mag: ItemInstance): number {
    let n = 0;
    while (mag.ammo?.length) {
      const id = mag.ammo[mag.ammo.length - 1];
      if (!this.putRound(id, !!mag.fir)) break;
      mag.ammo.pop();
      n++;
    }
    return n;
  }

  /** Патроны нужного калибра в тайнике (включая кейсы): id → количество. */
  ammoInStash(caliber: string): Map<string, number> {
    const db = items();
    const out = new Map<string, number>();
    const visit = (g: GridState) => {
      for (const pl of g.items) {
        const a = db.get(pl.item.id).ammo;
        if (a && a.caliber === caliber) out.set(pl.item.id, (out.get(pl.item.id) ?? 0) + pl.item.count);
        for (const sub of pl.item.grids ?? []) visit(sub);
      }
    };
    visit(this.stash);
    return out;
  }

  /** Мгновенно зарядить магазин патронами ammoId из тайника. Возвращает число патронов. */
  loadFromStash(mag: ItemInstance, ammoId: string): number {
    let n = 0;
    const visit = (g: GridState, owner: ItemInstance | null): boolean => {
      for (const pl of [...g.items]) {
        if (pl.item.id === ammoId) {
          while (loadOneRound(items(), mag, pl.item, { kind: 'grid', grid: g, owner })) n++;
          if (pl.item.count > 0) return true; // магазин полон
        }
        for (const sub of pl.item.grids ?? []) if (visit(sub, pl.item)) return true;
      }
      return false;
    };
    visit(this.stash, null);
    return n;
  }

  /** Разрядить мгновенно в тайник (используется при продаже магазинов). */
  unloadInstant(mag: ItemInstance): void {
    for (const pack of unloadMagazine(items(), mag, !!mag.fir)) {
      const spot = findSpace(items(), this.stash, pack);
      if (spot) place(this.stash, pack, spot.x, spot.y, spot.r);
    }
  }

  /** Сортировка тайника: по категории и размеру. Если не влезает — откат. */
  sortStash(): boolean {
    const db = items();
    const order = ['money', 'weapon', 'armor', 'helmet', 'rig', 'backpack', 'secure', 'case', 'mod', 'magazine', 'ammo', 'grenade', 'medical', 'food', 'key', 'barter', 'quest', 'special', 'headphones', 'nvg', 'face', 'armband', 'melee', 'map'];
    const backup = this.stash.items.slice();
    const list = backup.map((pl) => pl.item);
    list.sort((a, b) => {
      const da = db.get(a.id);
      const dbb = db.get(b.id);
      return order.indexOf(da.category) - order.indexOf(dbb.category) || dbb.w * dbb.h - da.w * da.h || da.name.localeCompare(dbb.name);
    });
    this.stash.items = [];
    for (const it of list) {
      const spot = findSpace(db, this.stash, it);
      if (!spot) {
        this.stash.items = backup;
        return false;
      }
      place(this.stash, it, spot.x, spot.y, spot.r);
    }
    return true;
  }

  dispose(): void {}
}

/** Все предметы тайника (включая вложенные). */
export function stashItems(stash: GridState): ItemInstance[] {
  const out: ItemInstance[] = [];
  for (const p of stash.items) forEachNested(p.item, (it) => out.push(it));
  return out;
}

export function isDebug(): boolean {
  return G.debug.enabled;
}
