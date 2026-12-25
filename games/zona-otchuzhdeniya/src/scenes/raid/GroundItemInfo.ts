/**
 * Карточка предмета на земле: при наведении курсора на видимый предмет показываются его
 * характеристики (как тултип в инвентаре). Неизвестный предмет можно осмотреть, не подбирая (G).
 */
import { items } from '../../config/GameData';
import { G } from '../../core/GameState';
import { keyLabel } from '../../core/Input';
import { dist } from '../../core/math';
import { t } from '../../i18n';
import { uiRoot } from '../../ui/dom';
import { itemInfoEl, placeFloating } from '../../ui/inventory/InventoryView';
import type { GroundItem } from '../../systems/raid/RaidWorld';
import type { RaidSession } from '../../systems/raid/RaidSession';

/** Насколько близко к предмету должен быть курсор (в тайлах). */
const HOVER_RADIUS_TILES = 0.7;
/** С какого расстояния можно осмотреть предмет на земле (в тайлах). */
const EXAMINE_RANGE_TILES = 2.5;

export class GroundItemInfo {
  private el: HTMLDivElement | null = null;
  private key = '';

  constructor(private readonly session: RaidSession) {}

  /** Ближайший к курсору предмет на земле, который игрок сейчас видит. */
  hovered(wx: number, wy: number): GroundItem | null {
    const w = this.session.world;
    let best: GroundItem | null = null;
    let bestD = HOVER_RADIUS_TILES * w.grid.tileSize;
    for (const g of w.groundItems) {
      const d = dist(g.x, g.y, wx, wy);
      if (d < bestD && w.playerVision.contains(g.x, g.y)) {
        best = g;
        bestD = d;
      }
    }
    return best;
  }

  canExamine(g: GroundItem): boolean {
    const w = this.session.world;
    const p = w.player;
    return dist(g.x, g.y, p.x, p.y) <= EXAMINE_RANGE_TILES * w.grid.tileSize;
  }

  /**
   * Показ карточки. hover — предмет под курсором (или null), pickup — предмет, который сейчас
   * подберётся по F, clientX/clientY — позиция курсора на экране.
   */
  update(hover: GroundItem | null, pickup: GroundItem | null, clientX: number, clientY: number): void {
    if (!hover) {
      this.hide();
      return;
    }
    const s = this.session;
    const known = s.isKnown(hover.item);
    const b = G.settings.bindings;
    const footer: string[] = [];
    if (pickup === hover) footer.push(`${keyLabel(b.interact)} — подобрать`);
    if (!known) {
      if (s.world.player.action?.kind === 'examine') footer.push(t('raid.examining'));
      else footer.push(this.canExamine(hover) ? t('raid.interactExamine', { key: keyLabel(b.examine) }) : t('raid.examineTooFar'));
    }
    const key = `${hover.id}|${known}|${footer.join('|')}`;
    if (!this.el || key !== this.key) {
      this.hide();
      const price = known ? items().get(hover.item.id).price * hover.item.count : null;
      this.el = itemInfoEl(hover.item, { known, inRaid: true, price, footer });
      uiRoot().appendChild(this.el);
      this.key = key;
    }
    placeFloating(this.el, clientX, clientY);
  }

  hide(): void {
    this.el?.remove();
    this.el = null;
    this.key = '';
  }
}
