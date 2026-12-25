/** Мини-хелперы для DOM-интерфейса (без фреймворков). */

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, unknown> & { class?: string; style?: string | Partial<CSSStyleDeclaration> };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, ...children: Array<Child | Child[]>): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style') {
        if (typeof v === 'string') el.setAttribute('style', v);
        else Object.assign(el.style, v);
      } else if (k.startsWith('on') && typeof v === 'function') {
        el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      } else if (k === 'dataset' && typeof v === 'object') {
        Object.assign(el.dataset, v);
      } else if (k in el && typeof v !== 'string') {
        (el as unknown as Record<string, unknown>)[k] = v;
      } else {
        el.setAttribute(k, v === true ? '' : String(v));
      }
    }
  }
  appendChildren(el, children);
  return el;
}

function appendChildren(el: HTMLElement, children: Array<Child | Child[]>): void {
  for (const c of children) {
    if (Array.isArray(c)) appendChildren(el, c);
    else if (c === null || c === undefined || c === false) continue;
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function clear(el: HTMLElement): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** Корневой контейнер интерфейса поверх канваса. */
export function uiRoot(): HTMLElement {
  return document.getElementById('ui-root') as HTMLElement;
}

/** Слой интерфейса, который монтируется сценой и снимается при её завершении. */
export class UILayer {
  readonly el: HTMLDivElement;
  constructor(className: string) {
    this.el = h('div', { class: `ui-layer ${className}` });
    uiRoot().appendChild(this.el);
  }
  destroy(): void {
    this.el.remove();
  }
}

export function fmtMoney(n: number, sym = 'К'): string {
  return `${Math.round(n).toLocaleString('ru-RU')} ${sym}`;
}

export function fmtNum(n: number, digits = 1): string {
  return n.toLocaleString('ru-RU', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

/** Модальное окно подтверждения. */
export function confirmDialog(text: string, yes: string, no: string): Promise<boolean> {
  return new Promise((resolve) => {
    const close = (v: boolean) => {
      overlay.remove();
      resolve(v);
    };
    const overlay = h(
      'div',
      { class: 'modal-overlay' },
      h('div', { class: 'modal' }, h('p', null, text), h('div', { class: 'row gap' }, h('button', { class: 'btn', onclick: () => close(true) }, yes), h('button', { class: 'btn ghost', onclick: () => close(false) }, no))),
    );
    uiRoot().appendChild(overlay);
  });
}

/** Модальное окно с числовым вводом (разделение стака). */
export function numberDialog(text: string, min: number, max: number, initial: number): Promise<number | null> {
  return new Promise((resolve) => {
    const input = h('input', { type: 'range', min: String(min), max: String(max), value: String(initial) }) as HTMLInputElement;
    const label = h('span', { class: 'mono' }, String(initial));
    input.addEventListener('input', () => (label.textContent = input.value));
    const close = (v: number | null) => {
      overlay.remove();
      resolve(v);
    };
    const overlay = h(
      'div',
      { class: 'modal-overlay' },
      h(
        'div',
        { class: 'modal' },
        h('p', null, text),
        h('div', { class: 'row gap' }, input, label),
        h('div', { class: 'row gap' }, h('button', { class: 'btn', onclick: () => close(Number(input.value)) }, 'OK'), h('button', { class: 'btn ghost', onclick: () => close(null) }, 'Отмена')),
      ),
    );
    uiRoot().appendChild(overlay);
    input.focus();
  });
}
