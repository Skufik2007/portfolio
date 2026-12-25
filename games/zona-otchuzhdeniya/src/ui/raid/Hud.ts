/**
 * Минималистичный HUD рейда: без мини-карты, без счётчика патронов и постоянной полоски HP.
 * Справа внизу — постоянная панель снаряжения: картинка оружия, выносливость ног и рук,
 * выбранная граната. Силуэт здоровья — компактно в левом верхнем углу (при ранении и по H).
 * Снизу по центру — строка быстрых слотов 5–0 (видна, если хоть что-то привязано).
 * Режим огня — при переключении, иконки статусов — при наличии, сообщения — временно.
 */
import { items } from '../../config/GameData';
import { t } from '../../i18n';
import type { ItemInstance } from '../../systems/inventory/Item';
import { h, UILayer } from '../dom';
import { iconUrl, itemIconUrl } from '../inventory/ItemIcons';

export interface GrenadeChoice {
  name: string;
  short: string;
  count: number;
  icon: string;
  selected: boolean;
}

/** Предмет в быстром слоте для строки внизу экрана (null — слот пуст). */
export interface QuickSlotView {
  key: string;
  item: { short: string; icon: string; count: string | null } | null;
}

export class Hud {
  readonly layer: UILayer;
  private center: HTMLDivElement;
  private centerTimer = 0;
  private prompt: HTMLDivElement;
  private progress: HTMLDivElement;
  private progressLabel: HTMLDivElement;
  private progressFill: HTMLDivElement;
  /** Панель снаряжения справа внизу (всегда видна). */
  private gear: HTMLDivElement;
  private gearImg: HTMLImageElement;
  private gearName: HTMLDivElement;
  private gearAmmo: HTMLDivElement;
  private gearGrenade: HTMLDivElement;
  private legsBar: HTMLDivElement;
  private armsBar: HTMLDivElement;
  private legsFill: HTMLDivElement;
  private armsFill: HTMLDivElement;
  private gearKey = '';
  private grenades: HTMLDivElement;
  private grenadesKey = '';
  private quick: HTMLDivElement;
  private quickKey = '';
  /** Услышанные реплики невидимых говорящих (строки внизу экрана). */
  private subs: HTMLDivElement;
  private subLines: Array<{ el: HTMLDivElement; until: number; text: string }> = [];
  private status: HTMLDivElement;
  private statusKey = '';
  readonly topRight: HTMLDivElement;
  private topRightUntil = 0;
  private fps: HTMLDivElement;
  readonly weapon: HTMLDivElement;
  private weaponUntil = 0;
  private hitFlash: HTMLDivElement;
  private blind: HTMLDivElement;
  private vignette: HTMLDivElement;
  readonly bodyPanel: HTMLDivElement;

  constructor() {
    this.layer = new UILayer('hud-layer passthrough');
    this.center = h('div', { class: 'hud-center-msg', style: 'display:none' });
    this.prompt = h('div', { class: 'hud-prompt' });
    this.progressLabel = h('div');
    this.progressFill = h('div', { style: 'width:0%' });
    this.progress = h('div', { class: 'hud-progress', style: 'display:none' }, this.progressLabel, h('div', { class: 'bar' }, this.progressFill));
    this.legsFill = h('div', { style: 'width:100%' });
    this.armsFill = h('div', { style: 'width:100%' });
    this.legsBar = h('div', { class: 'gear-bar' }, h('span', null, t('hud.legs')), h('div', { class: 'bar' }, this.legsFill));
    this.armsBar = h('div', { class: 'gear-bar arms' }, h('span', null, t('hud.arms')), h('div', { class: 'bar' }, this.armsFill));
    this.gearImg = h('img', { class: 'gear-img', alt: '' }) as HTMLImageElement;
    this.gearName = h('div', { class: 'gear-name' });
    this.gearAmmo = h('div', { class: 'gear-ammo mono', style: 'display:none' });
    this.gearGrenade = h('div', { class: 'gear-grenade' });
    this.gear = h('div', { class: 'hud-gear' }, this.gearImg, this.gearName, this.gearAmmo, this.legsBar, this.armsBar, this.gearGrenade);
    this.grenades = h('div', { class: 'hud-grenades', style: 'display:none' });
    this.quick = h('div', { class: 'hud-quick', style: 'display:none' });
    this.subs = h('div', { class: 'hud-subs' });
    this.status = h('div', { class: 'hud-status' });
    this.topRight = h('div', { class: 'hud-topright', style: 'display:none' });
    this.fps = h('div', { class: 'hud-fps', style: 'display:none' });
    this.weapon = h('div', { class: 'hud-weapon', style: 'display:none' });
    this.hitFlash = h('div', { class: 'hud-hitflash' });
    this.blind = h('div', { class: 'hud-blind' });
    this.vignette = h('div', { class: 'hud-vignette' });
    this.bodyPanel = h('div', { class: 'hud-body', style: 'display:none' });
    this.layer.el.appendChild(
      h('div', { class: 'hud' }, this.vignette, this.hitFlash, this.blind, this.center, this.prompt, this.progress, this.gear, this.grenades, this.quick, this.subs, this.status, this.topRight, this.fps, this.weapon, this.bodyPanel),
    );
  }

  private banner: HTMLDivElement | null = null;

  /** Постоянная строка (отсчёт эвакуации и т.п.). null — скрыть. */
  setBanner(text: string | null): void {
    if (!this.banner) {
      this.banner = h('div', { class: 'hud-center-msg', style: 'top:12%;display:none;border:1px solid var(--accent)' });
      this.layer.el.firstElementChild?.appendChild(this.banner);
    }
    if (!text) {
      this.banner.style.display = 'none';
      return;
    }
    this.banner.style.display = 'block';
    if (this.banner.textContent !== text) this.banner.textContent = text;
  }

  /** Счётчик патронов (только «Обычный» режим) — строкой на панели снаряжения. */
  setAmmo(text: string | null): void {
    this.gearAmmo.style.display = text ? 'block' : 'none';
    if (text && this.gearAmmo.textContent !== text) this.gearAmmo.textContent = text;
  }

  /** Оружие в руках и выбранная граната на панели снаряжения. */
  setGear(weapon: ItemInstance | null, grenade: string | null): void {
    const def = weapon ? items().get(weapon.id) : null;
    const url = !weapon || !def ? '' : def.weapon ? itemIconUrl(weapon, false, 2) : iconUrl(def);
    const key = `${url}|${def?.name ?? ''}|${grenade ?? ''}`;
    if (key === this.gearKey) return;
    this.gearKey = key;
    this.gearImg.style.display = url ? 'block' : 'none';
    if (url && this.gearImg.src !== url) this.gearImg.src = url;
    this.gearName.textContent = def?.name ?? 'Без оружия';
    this.gearGrenade.textContent = grenade ?? '';
    this.gearGrenade.style.display = grenade ? 'block' : 'none';
  }

  /** Селектор гранат (удержание G). null — скрыть. */
  setGrenadeSelector(list: GrenadeChoice[] | null, hint: string): void {
    if (!list) {
      if (this.grenades.style.display !== 'none') this.grenades.style.display = 'none';
      this.grenadesKey = '';
      return;
    }
    const key = list.map((g) => `${g.short}${g.count}${g.selected ? '*' : ''}`).join('|');
    this.grenades.style.display = 'flex';
    if (key === this.grenadesKey) return;
    this.grenadesKey = key;
    this.grenades.innerHTML = '';
    const row = h('div', { class: 'row gap' });
    if (!list.length) row.appendChild(h('div', { class: 'dim' }, t('raid.noGrenades')));
    for (const g of list)
      row.appendChild(h('div', { class: `gren ${g.selected ? 'sel' : ''}` }, h('img', { src: g.icon, alt: '' }), h('div', null, g.short), h('div', { class: 'mono' }, `×${g.count}`)));
    const sel = list.find((g) => g.selected);
    this.grenades.appendChild(h('div', { class: 'gren-title' }, sel?.name ?? ''));
    this.grenades.appendChild(row);
    this.grenades.appendChild(h('div', { class: 'gren-hint' }, hint));
  }

  /** Строка быстрых слотов внизу по центру. Если ничего не привязано — скрыта. */
  setQuickSlots(list: QuickSlotView[]): void {
    const key = list.map((s) => (s.item ? `${s.key}:${s.item.icon}:${s.item.count ?? ''}` : s.key)).join('|');
    if (key === this.quickKey) return;
    this.quickKey = key;
    const any = list.some((s) => s.item);
    this.quick.style.display = any ? 'flex' : 'none';
    this.quick.innerHTML = '';
    if (!any) return;
    for (const s of list) {
      const cell = h('div', { class: `qs ${s.item ? '' : 'empty'}` }, h('div', { class: 'qs-key mono' }, s.key));
      if (s.item) {
        cell.title = s.item.short;
        cell.appendChild(h('img', { src: s.item.icon, alt: '' }));
        cell.appendChild(h('div', { class: 'qs-name' }, s.item.short));
        if (s.item.count) cell.appendChild(h('div', { class: 'qs-count mono' }, s.item.count));
      }
      this.quick.appendChild(cell);
    }
  }

  /**
   * Субтитр услышанной реплики (говорящего не видно): «слева: «Granate!»». Одинаковые подряд
   * не дублируются, строк не больше трёх, каждая живёт несколько секунд.
   */
  subtitle(text: string, side: string, now: number): void {
    const full = `${side}: «${text}»`;
    const same = this.subLines.find((l) => l.text === full);
    if (same) {
      same.until = now + 3.5;
      return;
    }
    const el = h('div', { class: 'hud-sub' }, full);
    this.subs.appendChild(el);
    this.subLines.push({ el, until: now + 3.5, text: full });
    while (this.subLines.length > 3) this.subLines.shift()?.el.remove();
  }

  /** Временное сообщение по центру. */
  message(text: string, seconds = 2): void {
    this.center.textContent = text;
    this.center.style.display = 'block';
    this.centerTimer = seconds;
  }

  setPrompt(text: string): void {
    if (this.prompt.textContent !== text) this.prompt.textContent = text;
  }

  setProgress(label: string | null, frac = 0): void {
    if (!label) {
      this.progress.style.display = 'none';
      return;
    }
    this.progress.style.display = 'block';
    this.progressLabel.textContent = label;
    this.progressFill.style.width = `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%`;
  }

  /** Выносливость ног и рук (в процентах) — всегда на панели снаряжения. */
  setStamina(legs: number, arms: number): void {
    this.legsFill.style.width = `${Math.max(0, Math.min(100, legs))}%`;
    this.armsFill.style.width = `${Math.max(0, Math.min(100, arms))}%`;
    this.legsBar.classList.toggle('low', legs < 25);
    this.armsBar.classList.toggle('low', arms < 25);
  }

  setStatuses(list: Array<{ text: string; kind: 'bad' | 'good' | 'info' }>): void {
    const key = list.map((s) => s.text + s.kind).join('|');
    if (key === this.statusKey) return;
    this.statusKey = key;
    this.status.innerHTML = '';
    for (const s of list) this.status.appendChild(h('div', { class: `status-icon ${s.kind === 'info' ? '' : s.kind}` }, s.text));
  }

  showTopRight(content: HTMLElement, now: number, seconds = 6): void {
    this.topRight.innerHTML = '';
    this.topRight.appendChild(content);
    this.topRight.style.display = 'block';
    this.topRightUntil = now + seconds;
  }

  showWeapon(text: string, now: number, seconds = 2): void {
    this.weapon.textContent = text;
    this.weapon.style.display = 'block';
    this.weaponUntil = now + seconds;
  }

  setFps(text: string | null): void {
    this.fps.style.display = text ? 'block' : 'none';
    if (text) this.fps.textContent = text;
  }

  /** Вспышка по краю экрана со стороны попадания (angle — откуда пришла пуля, экранный). */
  /**
   * Попадание по игроку: красное зарево с той стороны, откуда стреляли (сила — по урону),
   * стрелка-указатель вокруг центра экрана и короткая красная кромка по краям.
   * head — попадание в голову: сильнее и с белой вспышкой.
   */
  hitFrom(angle: number, strength: number, head = false): void {
    const s = Math.max(0.15, Math.min(1, strength));
    // стрелка-указатель направления
    const arrow = h('div', { class: 'hud-hitarrow' });
    arrow.style.transform = `translate(-50%, -50%) rotate(${angle}rad) translateX(${110}px)`;
    arrow.style.opacity = String(0.55 + s * 0.45);
    this.hitFlash.parentElement?.appendChild(arrow);
    requestAnimationFrame(() => arrow.classList.add('fade'));
    setTimeout(() => arrow.remove(), 1400);
    // кромка по краям экрана
    const edge = h('div', { class: `hud-hitedge${head ? ' head' : ''}` });
    edge.style.opacity = String(0.35 + s * 0.6);
    this.hitFlash.parentElement?.appendChild(edge);
    requestAnimationFrame(() => edge.classList.add('fade'));
    setTimeout(() => edge.remove(), 900);
    const x = 50 + Math.cos(angle) * 50;
    const y = 50 + Math.sin(angle) * 50;
    const a = Math.min(0.9, 0.3 + s * 0.6);
    this.hitFlash.style.transition = 'none';
    this.hitFlash.style.background = `radial-gradient(circle at ${x}% ${y}%, rgba(170,0,0,${a}) 0%, rgba(120,0,0,${a * 0.4}) 25%, transparent 55%)`;
    this.hitFlash.style.opacity = '1';
    requestAnimationFrame(() => {
      this.hitFlash.style.transition = 'opacity 0.8s';
      this.hitFlash.style.opacity = '0';
    });
  }

  setBlind(alpha: number): void {
    this.blind.style.opacity = String(alpha);
  }

  /** Туннельное зрение (боль) — затемнение по краям. */
  setVignette(alpha: number): void {
    this.vignette.style.opacity = String(alpha);
  }

  update(dt: number, now: number): void {
    if (this.centerTimer > 0) {
      this.centerTimer -= dt;
      if (this.centerTimer <= 0) this.center.style.display = 'none';
    }
    if (this.topRight.style.display !== 'none' && now > this.topRightUntil) this.topRight.style.display = 'none';
    if (this.weapon.style.display !== 'none' && now > this.weaponUntil) this.weapon.style.display = 'none';
    for (let i = this.subLines.length - 1; i >= 0; i--) {
      if (now <= this.subLines[i].until) continue;
      this.subLines[i].el.remove();
      this.subLines.splice(i, 1);
    }
  }

  destroy(): void {
    this.layer.destroy();
  }
}
