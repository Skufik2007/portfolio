/**
 * Ввод с переназначаемыми клавишами. Используем KeyboardEvent.code (физические клавиши),
 * поэтому управление работает при любой раскладке (в т.ч. русской).
 */

export type Action =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'sprint'
  | 'crouch'
  | 'prone'
  | 'leanLeft'
  | 'leanRight'
  | 'reload'
  | 'fireMode'
  | 'fixJam'
  | 'slot1'
  | 'slot2'
  | 'slot3'
  | 'slot4'
  | 'quick5'
  | 'quick6'
  | 'quick7'
  | 'quick8'
  | 'quick9'
  | 'quick0'
  | 'inventory'
  | 'interact'
  | 'examine'
  | 'grenade'
  | 'extracts'
  | 'map'
  | 'flashlight'
  | 'nvg'
  | 'health'
  | 'quests'
  | 'menu'
  | 'debug';

export const DEFAULT_BINDINGS: Record<Action, string> = {
  up: 'KeyW',
  down: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  sprint: 'ShiftLeft',
  crouch: 'KeyC',
  prone: 'KeyZ',
  leanLeft: 'KeyQ',
  leanRight: 'KeyE',
  reload: 'KeyR',
  fireMode: 'KeyB',
  fixJam: 'KeyV',
  slot1: 'Digit1',
  slot2: 'Digit2',
  slot3: 'Digit3',
  slot4: 'Digit4',
  quick5: 'Digit5',
  quick6: 'Digit6',
  quick7: 'Digit7',
  quick8: 'Digit8',
  quick9: 'Digit9',
  quick0: 'Digit0',
  inventory: 'Tab',
  interact: 'KeyF',
  examine: 'KeyX',
  grenade: 'KeyG',
  extracts: 'KeyO',
  map: 'KeyM',
  flashlight: 'KeyT',
  nvg: 'KeyN',
  health: 'KeyH',
  quests: 'KeyJ',
  menu: 'Escape',
  debug: 'F1',
};

/** Клавиши, для которых браузерное действие по умолчанию нужно подавлять. */
const PREVENT = new Set(['Tab', 'F1', 'AltLeft', 'AltRight', 'Space', 'ArrowUp', 'ArrowDown', 'Slash', 'Quote']);

export class InputManager {
  private downKeys = new Set<string>();
  private pressedKeys = new Set<string>();
  private releasedKeys = new Set<string>();
  private keyDownTime = new Map<string, number>();
  private lastPressTime = new Map<string, number>();
  private prevPressTime = new Map<string, number>();
  mouse = { x: 0, y: 0, left: false, right: false, leftPressed: false, rightPressed: false, leftReleased: false, wheel: 0 };
  /** Когда true — игровые действия блокируются (открыт текстовый ввод и т.п.). */
  suspended = false;
  private readonly onKeyDown: (e: KeyboardEvent) => void;
  private readonly onKeyUp: (e: KeyboardEvent) => void;
  private readonly onBlur: () => void;
  private readonly onMouseDown: (e: MouseEvent) => void;
  private readonly onMouseUp: (e: MouseEvent) => void;
  private readonly onMouseMove: (e: MouseEvent) => void;
  private readonly onWheel: (e: WheelEvent) => void;
  private readonly onContext: (e: Event) => void;
  private canvas: HTMLElement | null = null;

  constructor(public bindings: Record<Action, string>) {
    this.onKeyDown = (e) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      if (PREVENT.has(e.code) || e.code === this.bindings.inventory || e.code === this.bindings.debug) e.preventDefault();
      if (e.altKey) e.preventDefault();
      if (!this.downKeys.has(e.code)) {
        this.pressedKeys.add(e.code);
        const now = performance.now();
        this.prevPressTime.set(e.code, this.lastPressTime.get(e.code) ?? -1e9);
        this.lastPressTime.set(e.code, now);
        this.keyDownTime.set(e.code, now);
      }
      this.downKeys.add(e.code);
    };
    this.onKeyUp = (e) => {
      this.downKeys.delete(e.code);
      this.releasedKeys.add(e.code);
      if (PREVENT.has(e.code) || e.altKey) e.preventDefault();
    };
    this.onBlur = () => {
      for (const k of this.downKeys) this.releasedKeys.add(k);
      this.downKeys.clear();
      this.mouse.left = false;
      this.mouse.right = false;
    };
    this.onMouseDown = (e) => {
      if (e.button === 0) {
        this.mouse.left = true;
        this.mouse.leftPressed = true;
      } else if (e.button === 2) {
        this.mouse.right = true;
        this.mouse.rightPressed = true;
      }
    };
    this.onMouseUp = (e) => {
      if (e.button === 0) {
        if (this.mouse.left) this.mouse.leftReleased = true;
        this.mouse.left = false;
      } else if (e.button === 2) this.mouse.right = false;
    };
    this.onMouseMove = (e) => {
      if (!this.canvas) return;
      const r = this.canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - r.left;
      this.mouse.y = e.clientY - r.top;
    };
    this.onWheel = (e) => {
      this.mouse.wheel += Math.sign(e.deltaY);
    };
    this.onContext = (e) => e.preventDefault();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
  }

  /** Подключает обработку мыши к канвасу игры. */
  attachCanvas(el: HTMLElement): void {
    if (this.canvas === el) return;
    this.canvas = el;
    el.addEventListener('mousedown', this.onMouseDown);
    el.addEventListener('wheel', this.onWheel, { passive: true });
    el.addEventListener('contextmenu', this.onContext);
  }

  isDown(a: Action): boolean {
    return !this.suspended && this.downKeys.has(this.bindings[a]);
  }

  pressed(a: Action): boolean {
    return !this.suspended && this.pressedKeys.has(this.bindings[a]);
  }

  released(a: Action): boolean {
    return this.releasedKeys.has(this.bindings[a]);
  }

  /** Двойное нажатие: предыдущее нажатие было не раньше window мс назад. */
  doublePressed(a: Action, windowMs = 300): boolean {
    const code = this.bindings[a];
    if (!this.pressedKeys.has(code)) return false;
    const last = this.lastPressTime.get(code) ?? 0;
    const prev = this.prevPressTime.get(code) ?? -1e9;
    return last - prev <= windowMs;
  }

  /** Сколько мс удерживается клавиша (0 если не нажата). */
  heldMs(a: Action): number {
    const code = this.bindings[a];
    if (!this.downKeys.has(code)) return 0;
    return performance.now() - (this.keyDownTime.get(code) ?? performance.now());
  }

  isCodeDown(code: string): boolean {
    return this.downKeys.has(code);
  }

  get alt(): boolean {
    return this.downKeys.has('AltLeft') || this.downKeys.has('AltRight');
  }

  get ctrl(): boolean {
    return this.downKeys.has('ControlLeft') || this.downKeys.has('ControlRight');
  }

  get shift(): boolean {
    return this.downKeys.has('ShiftLeft') || this.downKeys.has('ShiftRight');
  }

  /** Вызывать в конце кадра. */
  endFrame(): void {
    this.pressedKeys.clear();
    this.releasedKeys.clear();
    this.mouse.leftPressed = false;
    this.mouse.rightPressed = false;
    this.mouse.leftReleased = false;
    this.mouse.wheel = 0;
  }

  /** Сброс «залипших» нажатий (например, при открытии меню). */
  clearEdges(): void {
    this.endFrame();
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    if (this.canvas) {
      this.canvas.removeEventListener('mousedown', this.onMouseDown);
      this.canvas.removeEventListener('wheel', this.onWheel);
      this.canvas.removeEventListener('contextmenu', this.onContext);
    }
  }
}

/** Человекочитаемое имя клавиши для UI. */
export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map: Record<string, string> = {
    ShiftLeft: 'Shift',
    ShiftRight: 'R-Shift',
    ControlLeft: 'Ctrl',
    ControlRight: 'R-Ctrl',
    AltLeft: 'Alt',
    Space: 'Пробел',
    Escape: 'Esc',
    Tab: 'Tab',
    Enter: 'Enter',
    Backquote: '`',
  };
  return map[code] ?? code;
}
