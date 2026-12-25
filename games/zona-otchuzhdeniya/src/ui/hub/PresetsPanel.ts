/**
 * Раздел «Готовые комплекты» на вкладке «Персонаж»: карточки комплектов от простого к топовому,
 * состав с ценами и торговцами, причины недоступности, покупка «надеть» или «в тайник».
 */
import { items } from '../../config/GameData';
import { G } from '../../core/GameState';
import { h, fmtMoney, confirmDialog } from '../dom';
import { notify } from '../Notifications';
import { itemIconUrl } from '../inventory/ItemIcons';
import { attachItemTooltip, itemInfoEl } from '../inventory/InventoryView';
import { countCurrency } from '../../systems/economy/Currency';
import { TRADERS_CFG } from '../../systems/economy/Traders';
import { PRESETS, buildPresetItems, buyPreset, freePresetWait, planPreset, takeFreePreset, type PresetDef, type PresetMode } from '../../systems/economy/Presets';
import { rewardedAvailable, watchRewardedAd } from '../../platform/Ads';
import { now, formatDuration } from '../../core/Clock';
import { completedSet } from '../../systems/progression/Quests';
import { questsOf, tradersOf } from '../../systems/profile/HubSystems';
import type { ItemInstance } from '../../systems/inventory/Item';

const SLOT_ORDER = ['primary', 'secondary', 'holster', 'armor', 'helmet', 'headphones', 'face', 'rig', 'backpack'] as const;

function icon(it: ItemInstance, big = false): HTMLElement {
  const d = items().get(it.id);
  const cell = big ? 34 : 26;
  const el = h('img', { class: 'preset-icon', src: itemIconUrl(it), style: `width:${Math.min(d.w, big ? 6 : 3) * cell}px;height:${Math.min(d.h, 2) * cell}px` });
  attachItemTooltip(el, () => itemInfoEl(it, { known: true, inRaid: false }));
  return el;
}

/** Время последней бесплатной выдачи по комплектам. */
function freeTimes(): Record<string, number> {
  const ext = G.profile!.ext;
  if (!ext.freePresetAt || typeof ext.freePresetAt !== 'object') ext.freePresetAt = {};
  return ext.freePresetAt as Record<string, number>;
}

/**
 * Базовый комплект со склада: бесплатно, раз в freeCooldownSec. Отсчёт обновляется раз в секунду.
 * Пока идёт ожидание и доступна реклама (Яндекс Игры), ожидание можно пропустить за её просмотр.
 */
function freeCard(p: PresetDef, onBought: () => void): HTMLElement {
  const prof = G.profile!;
  const db = items();
  const built = buildPresetItems(db, p);
  const weapons = SLOT_ORDER.filter((s) => p.weapons[s] && built.equip[s]).map((s) => icon(built.equip[s] as ItemInstance, true));
  const gear = SLOT_ORDER.filter((s) => p.gear[s] && built.equip[s]).map((s) => icon(built.equip[s] as ItemInstance));
  const status = h('div', { class: 'small' });
  const take = (mode: PresetMode) => {
    if (freePresetWait(p, freeTimes()[p.id], now()) > 0) return;
    const r = takeFreePreset(db, { stash: prof.stash, equipment: prof.equipment }, p, mode);
    if (!r.ok) {
      notify(r.reason ?? 'Не удалось', 'bad');
      return;
    }
    freeTimes()[p.id] = now();
    notify(`Комплект «${p.name}» выдан со склада`, 'good');
    G.saveProfile();
    onBought();
  };
  const bEquip = h('button', { class: 'btn primary small', onclick: () => take('equip') }, 'Взять и надеть');
  const bStash = h('button', { class: 'btn small', onclick: () => take('stash') }, 'Взять в тайник');
  const bSkip = h(
    'button',
    {
      class: 'btn small',
      onclick: () => {
        bSkip.disabled = true;
        void watchRewardedAd().then((rewarded) => {
          if (!rewarded) {
            bSkip.disabled = false;
            notify('Реклама не показана — попробуйте позже', 'bad');
            return;
          }
          delete freeTimes()[p.id]; // ожидание сброшено
          notify(`Ожидание пропущено: комплект «${p.name}» можно взять`, 'good');
          G.saveProfile();
          onBought();
        });
      },
    },
    'Без ожидания (реклама)',
  );
  const update = () => {
    const wait = freePresetWait(p, freeTimes()[p.id], now());
    status.className = `small ${wait > 0 ? 'dim' : 'good'}`;
    status.textContent = wait > 0 ? `Следующая выдача через ${formatDuration(wait * 1000)}` : 'Можно взять бесплатно';
    bEquip.disabled = bStash.disabled = wait > 0;
    bSkip.style.display = wait > 0 && rewardedAvailable() ? '' : 'none';
    return wait;
  };
  update();
  const timer = window.setInterval(() => {
    if (!status.isConnected) window.clearInterval(timer);
    else update();
  }, 1000);
  return h(
    'div',
    { class: 'card preset-card' },
    h('div', { class: 'row gap' }, h('span', { class: 'preset-tier' }, '★'.repeat(p.tier)), h('b', { class: 'grow' }, p.name), h('span', { class: 'mono good' }, 'Бесплатно')),
    h('div', { class: 'small dim' }, p.desc),
    h('div', { class: 'preset-look' }, h('div', { class: 'col gap' }, ...weapons), h('div', { class: 'row gap wrap preset-gear' }, ...gear)),
    status,
    h('div', { class: 'row gap wrap' }, bEquip, bStash, bSkip),
  );
}

function card(p: PresetDef, money: number, onBought: () => void): HTMLElement {
  const prof = G.profile!;
  const db = items();
  const plan = planPreset(db, p, tradersOf(prof), prof.level, completedSet(questsOf(prof)));
  const built = buildPresetItems(db, p);
  const enough = money >= plan.total;
  const miss = plan.lines.filter((l) => !l.trader);

  // Внешний вид: оружие крупно, остальное снаряжение — рядом
  const weapons = SLOT_ORDER.filter((s) => p.weapons[s] && built.equip[s]).map((s) => icon(built.equip[s] as ItemInstance, true));
  const gear = SLOT_ORDER.filter((s) => p.gear[s] && built.equip[s]).map((s) => icon(built.equip[s] as ItemInstance));

  const traderName = (id: string | null) => TRADERS_CFG.traders.find((t) => t.id === id)?.name ?? '';
  const lines = plan.lines.map((l) =>
    h(
      'div',
      { class: `preset-line ${l.trader ? '' : 'bad'}` },
      h('span', { class: 'grow' }, db.get(l.id).name, l.count > 1 ? ` ×${l.count}` : ''),
      l.trader ? h('span', { class: 'dim' }, traderName(l.trader)) : h('span', null, l.reason ?? ''),
      h('span', { class: 'mono' }, `${l.trader ? '' : '≈ '}${fmtMoney(l.unitPrice * l.count)}`),
    ),
  );
  const details = h('details', { class: 'preset-details' }, h('summary', null, `Состав (${plan.lines.length})`), ...lines);

  const buy = async (mode: PresetMode) => {
    const text =
      mode === 'equip'
        ? `Купить комплект «${p.name}» за ${fmtMoney(plan.total)} и надеть? Снятое снаряжение из этих слотов уйдёт в тайник вместе с содержимым.`
        : `Купить комплект «${p.name}» за ${fmtMoney(plan.total)}? Всё будет сложено в тайник.`;
    if (!(await confirmDialog(text, 'Купить', 'Отмена'))) return;
    const r = buyPreset(db, { stash: prof.stash, equipment: prof.equipment, traders: tradersOf(prof), level: prof.level, completed: completedSet(questsOf(prof)) }, p, mode);
    if (!r.ok) {
      notify(r.reason ?? 'Не удалось купить', 'bad');
      return;
    }
    notify(`Комплект «${p.name}» куплен за ${fmtMoney(r.total ?? plan.total)}`, 'good');
    G.saveProfile();
    onBought();
  };
  const canBuy = plan.available && enough;
  const status = !plan.available
    ? h('div', { class: 'small bad' }, `Недоступен: ${db.get(miss[0].id).name} — ${miss[0].reason}${miss.length > 1 ? ` (и ещё ${miss.length - 1})` : ''}`)
    : !enough
      ? h('div', { class: 'small bad' }, `Не хватает ${fmtMoney(plan.total - money)}`)
      : h('div', { class: 'small good' }, 'Можно купить');

  return h(
    'div',
    { class: `card preset-card ${plan.available ? '' : 'locked'}` },
    h('div', { class: 'row gap' }, h('span', { class: 'preset-tier' }, '★'.repeat(p.tier)), h('b', { class: 'grow' }, p.name), h('span', { class: 'mono accent', title: plan.available ? '' : 'Примерная цена: часть товаров пока недоступна' }, `${plan.available ? '' : '≈ '}${fmtMoney(plan.total)}`)),
    h('div', { class: 'small dim' }, p.desc),
    h('div', { class: 'preset-look' }, h('div', { class: 'col gap' }, ...weapons), h('div', { class: 'row gap wrap preset-gear' }, ...gear)),
    status,
    details,
    h(
      'div',
      { class: 'row gap' },
      h('button', { class: 'btn primary small', disabled: !canBuy, onclick: () => void buy('equip') }, 'Купить и надеть'),
      h('button', { class: 'btn small', disabled: !canBuy, onclick: () => void buy('stash') }, 'Купить в тайник'),
    ),
  );
}

export function renderPresetsPanel(onBought: () => void): HTMLElement {
  const money = countCurrency(G.profile!.stash, 'K');
  const presets = [...PRESETS].sort((a, b) => a.tier - b.tier);
  return h(
    'div',
    { class: 'col gap' },
    h(
      'div',
      { class: 'small dim' },
      'Комплект собирается из товаров торговцев по их текущим ценам: оружие уже с модулями и снаряжёнными магазинами. ',
      'Покупка засчитывается торговцам (лояльность растёт как при обычных покупках). ',
      'Дорогие комплекты открываются, когда у торговцев можно купить каждую часть: нужен уровень лояльности, выполненные задания и товар в наличии.',
    ),
    h('div', { class: 'preset-grid' }, ...presets.map((p) => (p.freeCooldownSec ? freeCard(p, onBought) : card(p, money, onBought)))),
  );
}
