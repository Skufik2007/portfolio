/**
 * Превращает ввод игрока в команды мира: движение/прицел (Intent), перезарядки (R — быстрая,
 * двойное R — тактическая, Alt+R — проверка), режим огня (B), задержки (V), оружие (1–4),
 * быстрые слоты (5–0: медицина, еда, гранаты), гранаты (G, удержание — выбор колесом), фонарь/ПНВ, взаимодействие (F).
 */
import { Balance, items } from '../../config/GameData';
import { G } from '../../core/GameState';
import type { Action } from '../../core/Input';
import { t } from '../../i18n';
import { QUICK_KEYS, characterGrids, findByUid } from '../../systems/inventory/Equipment';
import type { ItemInstance } from '../../systems/inventory/Item';
import { iconUrl } from '../../ui/inventory/ItemIcons';
import { useConsumable } from '../../systems/health/UseItem';
import type { WeaponSlot } from '../../systems/raid/Character';
import type { Interaction, RaidWorld } from '../../systems/raid/RaidWorld';
import type { Hud } from '../../ui/raid/Hud';

const SLOT_ACTIONS: Array<[Action, WeaponSlot]> = [
  ['slot1', 'primary'],
  ['slot2', 'secondary'],
  ['slot3', 'holster'],
  ['slot4', 'melee'],
];
const QUICK_ACTIONS: Action[] = ['quick5', 'quick6', 'quick7', 'quick8', 'quick9', 'quick0'];

export class PlayerController {
  private pendingReloadAt = -1;
  private healthPanelUntil = 0;
  /** Выбранный тип гранаты (id предмета). */
  grenadeId: string | null = null;
  /** G удерживается: открыт селектор; отмена — ПКМ. */
  private grenadeHeld = false;
  private grenadeCancel = false;

  constructor(
    private readonly w: RaidWorld,
    private readonly hud: Hud,
  ) {}

  get showHealth(): boolean {
    return this.w.time < this.healthPanelUntil;
  }

  showHealthFor(seconds: number): void {
    this.healthPanelUntil = Math.max(this.healthPanelUntil, this.w.time + seconds);
  }

  /** Гранаты по типам в разгрузке, карманах и рюкзаке (не в защищённом контейнере). */
  grenadeOptions(): Array<{ id: string; count: number; item: ItemInstance }> {
    const out = new Map<string, { id: string; count: number; item: ItemInstance }>();
    for (const ref of characterGrids(this.w.player.equipment))
      for (const pl of ref.grid.items) {
        const def = items().get(pl.item.id);
        if (!def.grenade) continue;
        const o = out.get(def.id);
        if (o) o.count += pl.item.count;
        else out.set(def.id, { id: def.id, count: pl.item.count, item: pl.item });
      }
    return [...out.values()];
  }

  /**
   * G: короткое нажатие — бросить выбранную гранату в курсор. Удержание — селектор гранат
   * (колесо листает), отпустить — бросить выбранную, ПКМ во время удержания — отмена.
   */
  private handleGrenades(mouseWorld: { x: number; y: number }): void {
    const input = G.input;
    const w = this.w;
    const opts = this.grenadeOptions();
    if (!opts.some((o) => o.id === this.grenadeId)) this.grenadeId = opts[0]?.id ?? null;
    if (input.pressed('grenade')) {
      this.grenadeHeld = true;
      this.grenadeCancel = false;
    }
    if (this.grenadeHeld && input.isDown('grenade')) {
      const open = input.heldMs('grenade') > 180;
      if (open && opts.length) {
        const dw = input.mouse.wheel;
        if (dw) {
          const i = Math.max(0, opts.findIndex((o) => o.id === this.grenadeId));
          this.grenadeId = opts[(((i + Math.sign(dw)) % opts.length) + opts.length) % opts.length].id;
          input.mouse.wheel = 0;
        }
        if (input.mouse.rightPressed) this.grenadeCancel = true;
      }
      this.hud.setGrenadeSelector(open && !this.grenadeCancel ? opts.map((o) => ({ name: items().get(o.id).name, short: items().get(o.id).short, count: o.count, icon: iconUrl(items().get(o.id)), selected: o.id === this.grenadeId })) : null, t('raid.grenadeHint'));
      return;
    }
    if (this.grenadeHeld) {
      // отпустили G
      this.grenadeHeld = false;
      this.hud.setGrenadeSelector(null, '');
      if (this.grenadeCancel) return;
      const o = opts.find((x) => x.id === this.grenadeId);
      if (!o) {
        this.hud.message(t('raid.noGrenades'), 1.2);
        return;
      }
      if (w.combat.throwGrenade(w.player, o.item, mouseWorld.x, mouseWorld.y)) w.gainAction(w.player, 'throw');
    }
  }

  /** Обработка дискретных команд. mouseWorld — позиция курсора в мире. */
  handle(mouseWorld: { x: number; y: number }, interaction: Interaction | null, blocked: boolean): void {
    const input = G.input;
    const w = this.w;
    const p = w.player;
    if (!p.alive || blocked) {
      // открылся инвентарь/меню посреди выбора гранаты — закрыть селектор без броска
      if (this.grenadeHeld) {
        this.grenadeHeld = false;
        this.hud.setGrenadeSelector(null, '');
      }
      return;
    }
    const combat = w.combat;

    // Перезарядка
    if (input.pressed('reload')) {
      if (input.alt) combat.checkMagazine(p);
      else if (this.pendingReloadAt > 0) {
        this.pendingReloadAt = -1;
        if (combat.reload(p, true)) w.gainAction(p, 'reload');
      } else this.pendingReloadAt = w.time + Balance.combat.reload.doubleTapMs / 1000;
    }
    if (this.pendingReloadAt > 0 && w.time >= this.pendingReloadAt) {
      this.pendingReloadAt = -1;
      if (combat.reload(p, false)) w.gainAction(p, 'reload');
    }
    if (input.pressed('fireMode')) {
      const m = combat.cycleFireMode(p);
      if (m) this.hud.showWeapon(t('raid.fireMode', { mode: combat.fireModeName(m) }), w.time);
    }
    if (input.pressed('fixJam')) combat.fixMalfunction(p);
    for (const [a, slot] of SLOT_ACTIONS) {
      if (input.pressed(a) && combat.switchWeapon(p, slot)) {
        const it = p.equipment.slots[slot];
        if (it) this.hud.showWeapon(items().get(it.id).name, w.time);
      }
    }
    QUICK_ACTIONS.forEach((a, i) => {
      if (!input.pressed(a)) return;
      const uid = p.equipment.quick[QUICK_KEYS[i]];
      const item = uid ? findByUid(p.equipment, uid) : null;
      if (!item) {
        this.hud.message(`Слот ${QUICK_KEYS[i]} пуст`, 1.2);
        return;
      }
      const def = items().get(item.id);
      if (def.grenade) {
        if (combat.throwGrenade(p, item, mouseWorld.x, mouseWorld.y)) w.gainAction(p, 'throw');
      } else useConsumable(w, p, item);
    });
    this.handleGrenades(mouseWorld);
    if (input.pressed('interact') && interaction) w.interact(p, interaction);
    if (input.pressed('flashlight') && w.hasFlashlight(p)) {
      p.flashlightOn = !p.flashlightOn;
      this.hud.message(p.flashlightOn ? t('raid.flashlightOn') : t('raid.flashlightOff'), 1.2);
      G.audio.play('switch', { volume: 0.3 });
    }
    if (input.pressed('nvg') && w.hasItemEquipped(p, 'nvg')) {
      p.nvgOn = !p.nvgOn;
      this.hud.message(p.nvgOn ? t('raid.nvgOn') : t('raid.nvgOff'), 1.2);
    }
    if (input.pressed('health')) this.healthPanelUntil = this.showHealth ? 0 : w.time + 6;
    // Стойка
    if (input.pressed('crouch')) p.stance = p.stance === 'crouch' ? 'stand' : 'crouch';
    if (input.pressed('prone')) p.stance = p.stance === 'prone' ? 'stand' : 'prone';
    // Прерывание действия бегом обрабатывается миром; явная отмена — повторным F не нужна
  }
}
