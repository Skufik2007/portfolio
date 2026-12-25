/**
 * Обучение после вступительного ролика: герой приходит в себя в тире, его встречает лейтенант
 * Ершов (единственный уцелевший из встречавших), рассказывает, что все части в зоне разбиты, и
 * проверяет, что новичок умеет главное. Задачи идут по порядку, у каждой — подсказка по клавишам:
 * движение → прицел и стрельба по мишеням → перезарядка → инвентарь → подобрать аптечку →
 * остановить кровотечение → граната → уйти через выход с зелёным дымом.
 * Можно пропустить кнопкой. Лейтенант бессмертен и не участвует в бою.
 */
import Phaser from 'phaser';
import { items } from '../../config/GameData';
import { G } from '../../core/GameState';
import { anyBleeding, fullHeal } from '../../systems/health/BodyParts';
import { allItems, createEquipment } from '../../systems/inventory/Equipment';
import { createItem, type ItemInstance } from '../../systems/inventory/Item';
import type { Character } from '../../systems/raid/Character';
import type { RaidWorld } from '../../systems/raid/RaidWorld';
import type { RaidSession } from '../../systems/raid/RaidSession';
import { place } from '../../systems/inventory/Grid';
import { h, uiRoot } from '../../ui/dom';
import { notify } from '../../ui/Notifications';
import { unlock } from '../../systems/progression/Achievements';

export interface TutorialHost {
  scene: Phaser.Scene;
  world: RaidWorld;
  session: RaidSession;
  inventoryOpen(): boolean;
  /** Пропуск обучения — выйти в убежище. */
  skip(): void;
}

interface Step {
  text: string;
  hint: string;
  /** Вызывается один раз при начале шага. */
  enter?: () => void;
  /** true — шаг выполнен. */
  done: () => boolean;
  /** Реплика лейтенанта после выполнения. */
  after?: string;
}

const NPC_NAME = 'Лейтенант Ершов';

const STORY: string[] = [
  'Очнулся? Тихо, не вставай резко. Лейтенант Ершов — я должен был встречать вашу группу.',
  'Колонну накрыли на дороге бандиты. Из ваших не выжил никто, кроме тебя. Я тебя вытащил.',
  'Плохие новости: все наши части в этой зоне разбиты, связи нет. Остался только я — и убежище, где мы обоснуемся.',
  'Но задачу, ради которой вас сюда отправили, никто не отменял. Её нужно закончить — и выбраться отсюда живыми.',
  'Это старый тир. Проверим, что ты ещё помнишь, как держать оружие.',
];

export class Tutorial {
  private readonly w: RaidWorld;
  private npc: Character | null = null;
  private steps: Step[] = [];
  private idx = -1;
  private dialog: string[] = [];
  private panel: HTMLElement | null = null;
  private box: HTMLElement | null = null;
  private marker: Phaser.GameObjects.Graphics | null = null;
  private hits = 0;
  private medkit: ItemInstance | null = null;
  /** Обучение обыску: ящик, патроны и пустой магазин в нём. */
  private crate: { x: number; y: number } | null = null;
  private crateAmmo: ItemInstance | null = null;
  private crateMag: ItemInstance | null = null;
  private grenadeThrown = false;
  private reloaded = false;
  private invSeen = false;
  private ended = false;
  private readonly onKey = (e: KeyboardEvent) => {
    if (e.code === 'Space' || e.code === 'Enter') {
      if (this.dialog.length) {
        e.preventDefault();
        this.nextLine();
      }
    }
  };

  constructor(private readonly host: TutorialHost) {
    this.w = host.world;
    const w = this.w;
    const p = w.player;
    const ts = w.grid.tileSize;
    // лейтенант — рядом с героем, смотрит на него
    const db = items();
    const eq = createEquipment();
    eq.slots.primary = createItem(db, 'w_ak545', { withDefaults: true });
    eq.slots.helmet = createItem(db, 'hm_sfera4');
    eq.slots.armor = createItem(db, 'ar_korund4');
    const npc = w.spawnCharacter({ name: NPC_NAME, faction: 'player', x: p.x + ts * 1.5, y: p.y - ts * 0.4, equipment: eq });
    npc.activeSlot = 'primary';
    npc.facing = Math.atan2(p.y - npc.y, p.x - npc.x);
    npc.intent.lookAngle = npc.facing;
    npc.tags.tutorialNpc = true;
    // в инструктора стрелять нельзя: пули и осколки проходят насквозь
    npc.tags.noHit = true;
    this.npc = npc;
    // лейтенант не умирает (в том числе от случайной пули игрока)
    w.hitListeners.push((target) => {
      if (target === this.npc) fullHeal(target.health);
      else if (w.player && target !== w.player && target.faction === 'dummy') this.hits++;
    });
    // герой только что из-под взрыва: потрёпан
    for (const part of Object.values(p.health.parts)) part.hp = Math.max(1, Math.round(part.hp * 0.7));
    p.facing = Math.atan2(npc.y - p.y, npc.x - p.x);

    this.marker = host.scene.add.graphics().setDepth(13);
    this.buildSteps();
    this.panel = h('div', { class: 'tutorial-panel' });
    uiRoot().appendChild(this.panel);
    window.addEventListener('keydown', this.onKey, true);
    host.scene.time.delayedCall(1200, () => this.startDialog(STORY, () => this.nextStep()));
    this.render();
  }

  private buildSteps(): void {
    const w = this.w;
    const ts = w.grid.tileSize;
    const p = w.player;
    const lineSpot = this.lineSpot();
    this.steps = [
      {
        text: 'Выйдите к огневому рубежу — к жёлтой отметке',
        hint: 'WASD — идти, Shift — бег (шумно), C — присесть',
        done: () => Math.hypot(p.x - lineSpot.x, p.y - lineSpot.y) < ts * 1.3,
        after: 'Хорошо, ноги держат. Теперь мишени.',
      },
      {
        text: 'Поразите мишени — 3 попадания',
        hint: 'Мышь — взгляд, ПКМ (держать) — прицел, ЛКМ — выстрел. С прицелом точнее',
        enter: () => (this.hits = 0),
        done: () => this.hits >= 3,
        after: 'Руки помнят. Не забывай считать патроны — счётчика у тебя нет.',
      },
      {
        text: 'Перезарядитесь',
        hint: 'R — перезарядка, Alt+R — проверить, сколько осталось в магазине',
        enter: () => (this.reloaded = false),
        done: () => this.reloaded,
        after: 'Магазины бери с собой полные — набивать их в бою долго.',
      },
      {
        text: 'Откройте инвентарь и осмотрите снаряжение',
        hint: 'Tab — инвентарь. Наведите на предмет — характеристики, ПКМ — действия',
        enter: () => (this.invSeen = false),
        done: () => this.invSeen && !this.host.inventoryOpen(),
        after: 'В рейде всё, что на тебе, можно потерять. Защищённый контейнер — нет.',
      },
      {
        text: 'Обыщите ящик (отмечен) и заберите патроны и магазин',
        hint: 'Подойдите, F — обыскать. Предметы проявляются по одному. Перетащите их к себе или Ctrl+клик',
        enter: () => this.fillCrate(),
        done: () => !!this.crateAmmo && !!this.crateMag && this.inInventory(this.crateMag) && (this.inInventory(this.crateAmmo) || (this.crateMag.ammo?.length ?? 0) > 0),
        after: 'Ящики, тумбочки, трупы — обыскивай всё. Но обыск шумит и занимает время.',
      },
      {
        text: 'Набейте патроны в пустой магазин (хотя бы 10)',
        hint: 'Tab → перетащите патроны на магазин. Набивка идёт, пока окно открыто. ПКМ по магазину — «Разрядить»',
        done: () => (this.crateMag?.ammo?.length ?? 0) >= 10,
        after: 'Вот так. Полные магазины носи в разгрузке — оттуда перезарядка быстрее.',
      },
      {
        text: 'Подберите аптечку возле лейтенанта',
        hint: 'Подойдите и нажмите F — подобрать / обыскать',
        enter: () => {
          const n = this.npc!;
          this.medkit = createItem(items(), 'med_ai3', { examined: true });
          w.dropItem({ x: n.x + ts * 1.2, y: n.y + ts * 1.2 }, this.medkit);
        },
        done: () => !!this.medkit && allItems(p.equipment).includes(this.medkit),
      },
      {
        text: 'У вас кровотечение — остановите его',
        hint: 'Быстрые слоты 5–0 (бинт, жгут) или Tab → ПКМ по аптечке → «Использовать». H — состояние тела',
        enter: () => {
          p.health.parts.leftLeg.lightBleed = true;
          this.say('Э, да ты кровью истекаешь! Перевяжись, пока не свалился.');
        },
        done: () => {
          const b = anyBleeding(p.health);
          return !b.light && !b.heavy;
        },
        after: 'Лёгкое кровотечение — бинт, сильное — жгут. Переломы — шина.',
      },
      {
        text: 'Бросьте гранату в сторону мишеней',
        hint: 'G — бросить гранату (куда смотрите). Не стойте близко к месту взрыва',
        enter: () => (this.grenadeThrown = false),
        done: () => this.grenadeThrown,
        after: 'Сойдёт. Осколки летят дальше, чем кажется, — не кидай себе под ноги.',
      },
      {
        text: 'Уйдите из тира через выход — над ним зелёный дым',
        hint: 'Выходы в рейде отмечены зелёным дымом. O — список выходов. Постойте в зоне выхода',
        enter: () =>
          this.say('Видишь зелёный дым? Так отмечены выходы в каждой вылазке. Уходим в убежище — там решим, что дальше.'),
        done: () => false, // завершается выходом из рейда
      },
    ];
  }

  update(): void {
    if (this.ended) return;
    const w = this.w;
    const p = w.player;
    // события
    if (p.action?.kind === 'reload' || p.action?.kind === 'load_internal') this.reloaded = true;
    if (this.host.inventoryOpen()) this.invSeen = true;
    if (w.combat.grenades.some((g) => g.throwerId === p.id)) this.grenadeThrown = true;
    // лейтенант смотрит на героя
    const n = this.npc;
    if (n?.alive) {
      n.intent.lookAngle = Math.atan2(p.y - n.y, p.x - n.x);
      n.intent.moveX = 0;
      n.intent.moveY = 0;
    }
    // отметка огневого рубежа
    this.marker?.clear();
    const markAt = this.idx === 0 ? this.lineSpot() : this.steps[this.idx]?.text.startsWith('Обыщите ящик') ? this.crate : null;
    if (markAt && this.marker) {
      const ts = w.grid.tileSize;
      const { x: spotX, y: spotY } = markAt;
      const pulse = 0.6 + 0.4 * Math.sin(w.time * 4);
      this.marker.lineStyle(3, 0xe8c44a, pulse);
      this.marker.strokeCircle(spotX, spotY, ts * 0.9);
    }
    const st = this.steps[this.idx];
    if (st && !this.dialog.length && st.done()) {
      if (st.after) this.say(st.after);
      this.nextStep();
    }
  }

  private inInventory(it: ItemInstance): boolean {
    return allItems(this.w.player.equipment).includes(it);
  }

  /** Ближайший к лейтенанту ящик: внутри — патроны к оружию игрока и пустой магазин к нему. */
  private fillCrate(): void {
    const w = this.w;
    const db = items();
    const n = this.npc ?? w.player;
    let best: { c: import('../../systems/raid/RaidSession').LootContainer; d: number } | null = null;
    for (const c of this.host.session.containers.values()) {
      const d = Math.hypot(w.grid.tileCenter(c.tx) - n.x, w.grid.tileCenter(c.ty) - n.y);
      if (!best || d < best.d) best = { c, d };
    }
    const wpn = w.player.equipment.slots.primary;
    const wd = wpn ? db.get(wpn.id).weapon : undefined;
    const magId = wd?.magazines[0] ?? 'mag_545_30';
    const ammoId = db.all().find((d) => d.ammo?.caliber === (wd?.caliber ?? '5.45x39'))?.id ?? 'a_545_ps';
    this.crateMag = createItem(db, magId, { examined: true });
    this.crateMag.ammo = [];
    this.crateAmmo = createItem(db, ammoId, { count: 30, examined: true });
    if (!best) {
      // ящиков нет — положим рядом на землю
      w.dropItem({ x: n.x - w.grid.tileSize, y: n.y + w.grid.tileSize }, this.crateMag);
      w.dropItem({ x: n.x - w.grid.tileSize, y: n.y + w.grid.tileSize * 1.5 }, this.crateAmmo);
      this.crate = { x: n.x - w.grid.tileSize, y: n.y + w.grid.tileSize };
      return;
    }
    const c = best.c;
    c.grid.items = [];
    place(c.grid, this.crateMag, 0, 0, false);
    place(c.grid, this.crateAmmo, Math.min(1, c.grid.w - 1), 0, false);
    this.crate = { x: w.grid.tileCenter(c.tx), y: w.grid.tileCenter(c.ty) };
  }

  private lineSpotCache: { x: number; y: number } | null = null;
  private lineSpot(): { x: number; y: number } {
    if (!this.lineSpotCache) {
      const p = this.w.player;
      this.lineSpotCache = { x: p.x + this.w.grid.tileSize * 9, y: p.y };
    }
    return this.lineSpotCache;
  }

  private nextStep(): void {
    this.idx++;
    const st = this.steps[this.idx];
    st?.enter?.();
    this.render();
  }

  /** Короткая реплика лейтенанта над головой (не останавливает обучение). */
  private say(text: string): void {
    if (this.npc) this.w.say(this.npc, text, Math.max(3, text.length / 14));
  }

  private startDialog(lines: string[], then: () => void): void {
    this.dialog = [...lines];
    this.onDialogEnd = then;
    this.showLine();
  }

  private onDialogEnd: (() => void) | null = null;

  private showLine(): void {
    this.box?.remove();
    const line = this.dialog[0];
    if (!line) {
      this.box = null;
      const f = this.onDialogEnd;
      this.onDialogEnd = null;
      f?.();
      return;
    }
    this.box = h(
      'div',
      { class: 'tutorial-dialog', onclick: () => this.nextLine() },
      h('div', { class: 'td-name' }, NPC_NAME),
      h('div', { class: 'td-text' }, line),
      h('div', { class: 'td-more small dim' }, this.dialog.length > 1 ? 'Пробел / клик — дальше' : 'Пробел / клик — начать'),
    );
    uiRoot().appendChild(this.box);
  }

  private nextLine(): void {
    this.dialog.shift();
    this.showLine();
  }

  private render(): void {
    if (!this.panel) return;
    const st = this.steps[this.idx];
    this.panel.textContent = '';
    this.panel.append(
      h('div', { class: 'tp-title' }, `Обучение${st ? ` · ${this.idx + 1}/${this.steps.length}` : ''}`),
      st ? h('div', { class: 'tp-task' }, st.text) : h('div', { class: 'tp-task dim' }, 'Слушайте лейтенанта'),
      h('div', { class: 'tp-hint' }, st ? st.hint : ''),
      h('button', { class: 'btn small', onclick: () => this.skip() }, 'Пропустить обучение'),
    );
  }

  private skip(): void {
    this.finish(false);
    this.host.skip();
  }

  /** Обучение пройдено (вышли через выход) или пропущено (completed = false). */
  finish(completed = true): void {
    if (this.ended) return;
    this.ended = true;
    if (G.profile) {
      G.profile.flags.tutorialDone = true;
      // общее приветствие в убежище не нужно — вместо него обучение по схрону
      G.profile.flags.welcome = true;
      const a = completed ? unlock(G.profile, 'tutorial') : null;
      if (a) notify(`Достижение: ${a.icon} ${a.name}`, 'good', 5000);
    }
    this.destroy();
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKey, true);
    this.panel?.remove();
    this.box?.remove();
    this.marker?.destroy();
    this.panel = null;
    this.box = null;
    this.marker = null;
  }
}
