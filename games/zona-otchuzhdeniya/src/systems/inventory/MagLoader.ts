/**
 * Постепенная зарядка/разрядка магазина: по одному патрону за loadTime (с навыком «Перезарядка»).
 * Работает и в рейде (в реальном времени, можно двигаться), и в убежище.
 */
import type { ItemInstance, ItemRegistry } from './Item';
import { loadOneRound, removeFromSource, type ItemSource } from './InventoryOps';
import { makeUid } from '../../core/math';

export interface MagTask {
  kind: 'load' | 'unload';
  mag: ItemInstance;
  ammo?: ItemInstance;
  ammoSrc?: ItemSource | null;
  /** Куда складывать выщелкнутые патроны. */
  onRound?: (ammoId: string) => boolean;
  timer: number;
  perRound: number;
}

export class MagLoader {
  task: MagTask | null = null;

  constructor(private readonly reg: ItemRegistry) {}

  get busy(): boolean {
    return !!this.task;
  }

  startLoad(mag: ItemInstance, ammo: ItemInstance, ammoSrc: ItemSource | null, speedMult: number): void {
    const def = this.reg.get(mag.id);
    const per = (def.magazine?.loadTime ?? def.weapon?.reloadTime ?? 0.5) / Math.max(0.1, speedMult);
    this.task = { kind: 'load', mag, ammo, ammoSrc, timer: per, perRound: per };
  }

  /** onRound(ammoId) должен положить патрон куда-то и вернуть false, если места нет. */
  startUnload(mag: ItemInstance, perRound: number, onRound: (ammoId: string) => boolean): void {
    this.task = { kind: 'unload', mag, onRound, timer: perRound, perRound };
  }

  cancel(): void {
    this.task = null;
  }

  /** Возвращает число обработанных патронов в этом кадре. */
  update(dt: number): number {
    const tk = this.task;
    if (!tk) return 0;
    tk.timer -= dt;
    let n = 0;
    while (tk.timer <= 0 && this.task) {
      tk.timer += tk.perRound;
      if (tk.kind === 'load') {
        if (!tk.ammo || !loadOneRound(this.reg, tk.mag, tk.ammo, tk.ammoSrc ?? null)) {
          this.task = null;
          break;
        }
        n++;
        if (tk.ammo.count <= 0) this.task = null;
      } else {
        const id = tk.mag.ammo?.[tk.mag.ammo.length - 1];
        if (!id || !tk.onRound) {
          this.task = null;
          break;
        }
        if (!tk.onRound(id)) {
          this.task = null;
          break;
        }
        tk.mag.ammo?.pop();
        n++;
        if (!tk.mag.ammo?.length) this.task = null;
      }
    }
    return n;
  }

  /** Мгновенно выполнить до конца (для тестов). */
  finish(): void {
    let guard = 0;
    while (this.task && guard++ < 1000) this.update(this.task.perRound);
  }
}

/** Хелпер: создать пачку одного патрона (для разрядки). */
export function singleRound(id: string, fir: boolean): ItemInstance {
  return { uid: makeUid(), id, count: 1, fir };
}

export { removeFromSource };
