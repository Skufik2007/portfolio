/** Экран итогов рейда: исход, время, убийства, урон, добыча, опыт; при гибели — кто, чем, куда. */
import Phaser from 'phaser';
import { G } from '../core/GameState';
import { formatTime } from '../core/math';
import { t } from '../i18n';
import { showAdAfterRaid } from '../platform/Ads';
import { h, UILayer, fmtMoney } from '../ui/dom';
import type { RaidResult } from '../systems/raid/RaidResult';

const OUTCOME_TEXT: Record<string, { text: string; cls: string }> = {
  survived: { text: 'raid.extracted', cls: 'good' },
  runthrough: { text: 'raid.runThrough', cls: 'accent' },
  died: { text: 'raid.died', cls: 'bad' },
  mia: { text: 'raid.mia', cls: 'bad' },
};

export class RaidResultScene extends Phaser.Scene {
  private layer!: UILayer;

  constructor() {
    super('RaidResult');
  }

  create(): void {
    const r = G.lastRaidResult as RaidResult | null;
    this.layer = new UILayer('result-layer');
    this.events.once('shutdown', () => this.layer.destroy());
    if (!r) {
      this.scene.start('Hub');
      return;
    }
    const o = OUTCOME_TEXT[r.outcome];
    const killer = r.killer
      ? h(
          'div',
          { class: 'card', style: 'margin-top:10px' },
          h('h3', { class: 'bad' }, t('result.killedBy', { name: r.killer.name })),
          h('div', null, t('result.weapon', { w: r.killer.weapon })),
          h('div', null, t('result.ammo', { a: r.killer.ammo })),
          h('div', null, t('result.bodyPart', { p: r.killer.part })),
          r.damageLog.length
            ? h(
                'div',
                { style: 'margin-top:8px' },
                h('div', { class: 'dim small' }, t('result.damageLog')),
                ...r.damageLog
                  .slice(-10)
                  .reverse()
                  .map((d) =>
                    h(
                      'div',
                      { class: 'small mono' },
                      `${formatTime(d.time)}  ${t(`body.${d.part}`)}  −${Math.round(d.damage)}  ${d.source} · ${d.weapon}${d.ammo ? ` · ${d.ammo}` : ''}${d.penetrated ? '' : ' (броня)'}`,
                    ),
                  ),
              )
            : null,
        )
      : null;
    const row = (k: string, v: string) => h('div', { class: 'list-row' }, h('span', { class: 'grow dim' }, k), h('span', { class: 'mono' }, v));
    this.layer.el.appendChild(
      h(
        'div',
        { class: 'result-screen' },
        h(
          'div',
          { class: 'result-box panel' },
          h('div', { class: `result-title ${o.cls}` }, t(o.text)),
          h('div', { class: 'dim' }, `${r.mapName} · ${r.night ? t('hub.night') : t('hub.day')}${r.practice ? ' · тренировка' : ''}${r.extractName ? ` · ${r.extractName}` : ''}`),
          h(
            'div',
            { class: 'col', style: 'margin-top:12px' },
            row(t('result.time'), formatTime(r.timeInRaid)),
            row(t('result.kills'), String(r.kills.length)),
            r.kills.some((k) => k.faction === 'boss') ? row(t('result.bossKilled'), r.kills.filter((k) => k.faction === 'boss').map((k) => k.name).join(', ')) : null,
            row(t('result.damage'), String(Math.round(r.damageDealt))),
            row(t('result.loot'), fmtMoney(r.lootValue)),
            row(t('result.xp'), `+${r.xpGained}`),
            r.lostValue ? row(t('result.lost'), fmtMoney(r.lostValue)) : null,
          ),
          r.kills.length ? h('div', { class: 'small', style: 'margin-top:8px' }, ...r.kills.map((k) => h('div', null, `✕ ${k.name} (${t(`factions.${k.faction}`)})${k.headshot ? ' — в голову' : ''} · ${k.weapon}`))) : null,
          Object.keys(r.xpBreakdown).length
            ? h('div', { class: 'small dim', style: 'margin-top:8px' }, ...Object.entries(r.xpBreakdown).map(([k, v]) => h('div', null, `${k}: +${v}`)))
            : null,
          r.questNotes.length ? h('div', { class: 'small', style: 'margin-top:8px;color:var(--quest)' }, ...r.questNotes.map((q) => h('div', null, q))) : null,
          killer,
          r.outcome === 'died' || r.outcome === 'mia' ? h('div', { class: 'small dim', style: 'margin-top:8px' }, t('result.insuredNote')) : null,
          h('div', { style: 'margin-top:16px' }, h('button', { class: 'btn primary', onclick: (e: Event) => this.toHub(e.currentTarget as HTMLButtonElement) }, t('result.continue'))),
        ),
      ),
    );
  }

  /**
   * В убежище. Полноэкранная реклама — только здесь, после нажатия игроком (не во время рейда),
   * не в обучении; частоту ограничивает showAdAfterRaid. Кнопка блокируется, чтобы не вызвать рекламу дважды.
   */
  private toHub(btn: HTMLButtonElement): void {
    btn.disabled = true;
    const ad = G.raidRequest?.tutorial ? Promise.resolve(false) : showAdAfterRaid();
    void ad.catch(() => false).finally(() => {
      if (this.scene.isActive()) this.scene.start('Hub');
    });
  }
}
