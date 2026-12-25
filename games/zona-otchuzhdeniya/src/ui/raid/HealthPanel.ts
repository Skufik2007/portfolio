/** Силуэт здоровья: HP по частям тела, кровотечения, переломы, энергия/вода/вес. */
import { t } from '../../i18n';
import { BODY_PARTS, hasEffect, inPain, isBlack, type BodyPartId, type HealthState } from '../../systems/health/BodyParts';
import { h } from '../dom';

/**
 * Сетка 4 колонки (рука | ½ корпуса | ½ корпуса | рука): голова, грудь и живот занимают
 * обе средние колонки, а ноги — каждая свою половину, поэтому не перекрываются.
 * Формат: ряд-начало / колонка-начало / ряд-конец / колонка-конец.
 */
const LAYOUT: Record<BodyPartId, string> = {
  head: '1 / 2 / 2 / 4',
  leftArm: '2 / 1 / 4 / 2',
  thorax: '2 / 2 / 3 / 4',
  rightArm: '2 / 4 / 4 / 5',
  stomach: '3 / 2 / 4 / 4',
  leftLeg: '4 / 1 / 5 / 3',
  rightLeg: '4 / 3 / 5 / 5',
};

export function renderBodyMap(hs: HealthState, extra?: { weight?: number; weightLimit?: number }): HTMLElement {
  const cells = BODY_PARTS.map((id) => {
    const ps = hs.parts[id];
    const frac = Math.max(0, ps.hp) / ps.max;
    const color = frac > 0.6 ? 'var(--good)' : frac > 0.3 ? '#c9a54a' : '#c0463a';
    const fx: string[] = [];
    if (ps.heavyBleed) fx.push('тяж. кровь');
    if (ps.lightBleed) fx.push('кровь');
    if (ps.fracture) fx.push('перелом');
    return h(
      'div',
      { class: `bp ${isBlack(ps) ? 'black' : ''}`, style: `grid-area:${LAYOUT[id]}` },
      h('div', null, t(`body.${id}`)),
      h('div', { class: 'mono' }, `${Math.ceil(Math.max(0, ps.hp))}/${ps.max}`),
      h('div', { class: 'hpbar' }, h('div', { style: `width:${frac * 100}%;background:${color}` })),
      fx.length ? h('div', { class: 'fx' }, fx.join(', ')) : null,
    );
  });
  const stats = h(
    'div',
    { class: 'small', style: 'margin-top:6px;display:flex;gap:10px' },
    h('span', null, `${t('body.energy')}: ${Math.round(hs.energy)}`),
    h('span', null, `${t('body.hydration')}: ${Math.round(hs.hydration)}`),
    extra?.weight !== undefined ? h('span', null, `${t('body.weight')}: ${extra.weight.toFixed(1)}/${Math.round(extra.weightLimit ?? 0)} кг`) : null,
  );
  // По ширине схемы, а не всей колонки (в инвентаре колонка широкая — оставалось пустое место)
  return h('div', { class: 'panel', style: 'padding:8px;width:fit-content;align-self:flex-start' }, h('div', { class: 'body-map' }, ...cells), stats);
}

/** Иконки активных статусов для HUD. */
export function statusIcons(hs: HealthState, overweight: boolean): Array<{ text: string; kind: 'bad' | 'good' | 'info' }> {
  const out: Array<{ text: string; kind: 'bad' | 'good' | 'info' }> = [];
  let light = false;
  let heavy = false;
  let fracture = false;
  for (const id of BODY_PARTS) {
    const ps = hs.parts[id];
    if (ps.lightBleed) light = true;
    if (ps.heavyBleed) heavy = true;
    if (ps.fracture) fracture = true;
  }
  if (heavy) out.push({ text: `🩸 ${t('status.heavyBleed')}`, kind: 'bad' });
  if (light) out.push({ text: `🩸 ${t('status.lightBleed')}`, kind: 'bad' });
  if (fracture) out.push({ text: `🦴 ${t('status.fracture')}`, kind: 'bad' });
  if (inPain(hs)) out.push({ text: t('status.pain'), kind: 'bad' });
  if (hasEffect(hs, 'painkiller')) out.push({ text: t('status.painkiller'), kind: 'good' });
  if (hasEffect(hs, 'contusion')) out.push({ text: t('status.contusion'), kind: 'bad' });
  if (hasEffect(hs, 'tremor')) out.push({ text: t('status.tremor'), kind: 'bad' });
  if (hasEffect(hs, 'blind')) out.push({ text: t('status.blind'), kind: 'bad' });
  if (hs.effects.some((e) => ['staminaRegen', 'hpRegen', 'carryWeight', 'stopBleed'].includes(e.id) && e.delay <= 0)) out.push({ text: t('status.stim'), kind: 'good' });
  if (hs.hydration <= 15) out.push({ text: t('status.dehydration'), kind: 'bad' });
  if (hs.energy <= 15) out.push({ text: t('status.exhaustion'), kind: 'bad' });
  if (overweight) out.push({ text: t('status.overweight'), kind: 'bad' });
  return out;
}
