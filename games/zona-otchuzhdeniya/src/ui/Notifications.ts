/** Лента уведомлений (правый нижний угол). Слушает событие notify на шине. */
import { G } from '../core/GameState';
import { h, uiRoot } from './dom';

let feed: HTMLDivElement | null = null;

export function mountNotifications(): void {
  feed = h('div', { class: 'notify-feed' });
  uiRoot().appendChild(feed);
  G.bus.on('notify', ({ text, kind }) => notify(text, kind ?? 'info'));
}

export function notify(text: string, kind: 'info' | 'good' | 'bad' | 'quest' = 'info', ms = 4000): void {
  if (!feed) return;
  const el = h('div', { class: `notify ${kind}` }, text);
  feed.appendChild(el);
  while (feed.children.length > 6) feed.firstChild?.remove();
  setTimeout(() => {
    el.style.transition = 'opacity 0.5s';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 500);
  }, ms);
}
