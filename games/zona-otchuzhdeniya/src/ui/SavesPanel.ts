/**
 * Экран «Сохранения»: слоты, где хранятся сохранения, экспорт/импорт в файл,
 * автоматические резервные копии (при игре через локальный сервер) и удаление.
 */
import { G } from '../core/GameState';
import { SLOT_COUNT, slotFile, summarize, type SaveSummary } from '../core/SaveStore';
import { downloadTextFile, pickTextFile } from '../core/SaveSystem';
import { t } from '../i18n';
import { confirmDialog, h, uiRoot } from './dom';
import { notify } from './Notifications';

export interface SavesPanelHandlers {
  /** Играть в загруженном слоте. */
  play(): void;
  /** Начать новую игру в слоте (слот уже подтверждён к перезаписи). */
  newGame(slot: number): void;
  /** Слоты изменились (обновить главное меню). */
  changed(): void;
}

export function fmtDate(ms: number): string {
  return new Date(ms).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function describeSave(s: SaveSummary): string {
  const diff = s.difficulty === 'casual' ? t('menu.casual') : t('menu.hardcore');
  return t('saves.summary', { diff, level: s.level, raids: s.raids });
}

/** Строка «где лежат сохранения» для меню и экрана сохранений. */
export function storageNote(): HTMLElement {
  const f = G.store.files;
  if (f.available) {
    return h(
      'div',
      { class: 'small dim saves-note' },
      '💾 ',
      t('saves.inFolder'),
      ' ',
      h('span', { class: 'mono' }, f.dir || 'saves'),
      f.lastError ? h('div', { class: 'bad' }, t('saves.writeError', { err: f.lastError })) : null,
    );
  }
  return h('div', { class: 'small saves-note warn' }, '⚠ ', t('saves.browserOnly'));
}

export function openSavesPanel(handlers: SavesPanelHandlers, hint?: string): void {
  const overlay = h('div', { class: 'modal-overlay' });
  const modal = h('div', { class: 'modal saves-modal' });
  overlay.appendChild(modal);
  const close = () => overlay.remove();
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) close();
  });

  const render = () => {
    modal.innerHTML = '';
    modal.appendChild(h('div', { class: 'row gap' }, h('h2', { class: 'grow' }, t('saves.title')), h('button', { class: 'btn ghost small', onclick: close }, '✕')));
    if (hint) modal.appendChild(h('div', { class: 'accent small' }, hint));
    modal.appendChild(storageNote());
    for (let n = 1; n <= SLOT_COUNT; n++) modal.appendChild(slotCard(n));
  };

  const slotCard = (n: number): HTMLElement => {
    const used = G.store.used(n);
    const info = G.store.info(n);
    const current = n === G.slot && !!G.profile;
    const title = h('div', { class: 'row gap' }, h('b', null, t('saves.slot', { n })), current ? h('span', { class: 'accent small' }, t('saves.current')) : null);
    const body = !used
      ? h('div', { class: 'dim' }, t('saves.empty'))
      : info
        ? h('div', null, h('div', null, h('b', null, info.nickname), ' — ', describeSave(info)), h('div', { class: 'small dim' }, t('saves.savedAt', { date: fmtDate(info.savedAt) })))
        : h('div', { class: 'bad' }, t('saves.damaged'));
    const btn = (label: string, fn: () => void | Promise<void>, cls = 'btn small') => h('button', { class: cls, onclick: () => void fn() }, label);
    const actions = h('div', { class: 'row gap wrap' });
    if (used && info) actions.appendChild(btn(t('saves.play'), () => play(n), 'btn small primary'));
    if (!used) actions.appendChild(btn(t('menu.newGame'), () => startNew(n), 'btn small primary'));
    else actions.appendChild(btn(t('menu.newGame'), () => startNew(n)));
    if (used) actions.appendChild(btn(t('saves.export'), () => exportSlot(n)));
    actions.appendChild(btn(t('saves.import'), () => importSlot(n)));
    if (G.store.files.available) actions.appendChild(btn(t('saves.backups'), () => openBackups(n, () => (handlers.changed(), render()))));
    if (used) actions.appendChild(btn(t('saves.delete'), () => deleteSlot(n), 'btn small danger'));
    return h('div', { class: `saves-slot ${current ? 'sel' : ''}` }, title, body, actions);
  };

  const play = (n: number) => {
    try {
      if (!G.loadSlot(n)) throw new Error(t('saves.empty'));
      close();
      handlers.play();
    } catch (e) {
      notify(t('menu.importFail', { err: (e as Error).message }), 'bad', 8000);
      handlers.changed();
      render();
    }
  };

  const startNew = async (n: number) => {
    if (G.store.used(n) && !(await confirmDialog(t('saves.confirmOverwrite', { n }), t('common.yes'), t('common.no')))) return;
    close();
    handlers.newGame(n);
  };

  const exportSlot = (n: number) => {
    const raw = G.store.raw(n);
    if (!raw) return;
    const info = summarize(raw);
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const nick = (info?.nickname ?? 'save').replace(/[^\p{L}\p{N}_-]+/gu, '_');
    downloadTextFile(`zona-${nick}-${stamp}.json`, raw);
    notify(t('menu.exportOk'), 'good');
  };

  const importSlot = async (n: number) => {
    try {
      const text = await pickTextFile();
      if (G.store.used(n) && !(await confirmDialog(t('saves.confirmImport', { n }), t('common.yes'), t('common.no')))) return;
      G.importProfile(text, n);
      notify(t('menu.importOk'), 'good');
      handlers.changed();
      render();
    } catch (e) {
      notify(t('menu.importFail', { err: (e as Error).message }), 'bad', 8000);
    }
  };

  const deleteSlot = async (n: number) => {
    const info = G.store.info(n);
    const text = G.store.files.available ? t('saves.confirmDeleteFolder', { name: info?.nickname ?? t('saves.slot', { n }) }) : t('saves.confirmDelete', { name: info?.nickname ?? t('saves.slot', { n }) });
    if (!(await confirmDialog(text, t('saves.delete'), t('common.cancel')))) return;
    await G.deleteSlot(n);
    notify(t('saves.deleted'), 'info');
    handlers.changed();
    render();
  };

  render();
  uiRoot().appendChild(overlay);
}

/** Список автоматических резервных копий слота с восстановлением. */
function openBackups(n: number, onRestored: () => void): void {
  const overlay = h('div', { class: 'modal-overlay' });
  const modal = h('div', { class: 'modal saves-modal' }, h('h2', null, t('saves.backupsTitle', { n })), h('div', { class: 'dim small' }, t('saves.loading')));
  overlay.appendChild(modal);
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) overlay.remove();
  });
  uiRoot().appendChild(overlay);
  void (async () => {
    const list = await G.store.files.backups(slotFile(n));
    const rows = await Promise.all(list.map(async (b) => ({ b, text: await G.store.files.readBackup(slotFile(n), b.file) })));
    modal.innerHTML = '';
    modal.appendChild(h('h2', null, t('saves.backupsTitle', { n })));
    modal.appendChild(h('div', { class: 'small dim' }, t('saves.backupsHint')));
    const valid = rows.filter((r) => summarize(r.text));
    if (!valid.length) modal.appendChild(h('div', { class: 'dim' }, t('saves.noBackups')));
    for (const { text } of valid) {
      const s = summarize(text) as SaveSummary;
      modal.appendChild(
        h(
          'div',
          { class: 'saves-slot row gap' },
          h('div', { class: 'grow' }, h('div', null, h('b', null, s.nickname), ' — ', describeSave(s)), h('div', { class: 'small dim' }, t('saves.savedAt', { date: fmtDate(s.savedAt) }))),
          h(
            'button',
            {
              class: 'btn small',
              onclick: async () => {
                if (!(await confirmDialog(t('saves.confirmRestore', { n }), t('common.yes'), t('common.no')))) return;
                try {
                  G.importProfile(text as string, n);
                  notify(t('saves.restored'), 'good');
                  overlay.remove();
                  onRestored();
                } catch (e) {
                  notify(t('menu.importFail', { err: (e as Error).message }), 'bad', 8000);
                }
              },
            },
            t('saves.restore'),
          ),
        ),
      );
    }
    modal.appendChild(h('button', { class: 'btn ghost', style: 'align-self:flex-end', onclick: () => overlay.remove() }, t('common.close')));
  })();
}
