/** Окно настроек: громкость, чувствительность, яркость/гамма, FPS, подсказки, переназначение клавиш. */
import { G } from '../core/GameState';
import { DEFAULT_BINDINGS, keyLabel, type Action } from '../core/Input';
import { t } from '../i18n';
import { h, uiRoot } from './dom';

export function openSettings(onClose?: () => void): void {
  const s = G.settings;
  const slider = (label: string, value: number, min: number, max: number, step: number, set: (v: number) => void) => {
    const val = h('span', { class: 'mono small', style: 'width:40px;text-align:right' }, value.toFixed(2));
    const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value), class: 'grow' }) as HTMLInputElement;
    input.addEventListener('input', () => {
      set(Number(input.value));
      val.textContent = Number(input.value).toFixed(2);
      G.applySettings();
    });
    return h('div', { class: 'row gap' }, h('span', { style: 'width:220px' }, label), input, val);
  };
  const check = (label: string, value: boolean, set: (v: boolean) => void) => {
    const input = h('input', { type: 'checkbox' }) as HTMLInputElement;
    input.checked = value;
    input.addEventListener('change', () => {
      set(input.checked);
      G.applySettings();
    });
    return h('label', { class: 'row gap' }, input, label);
  };

  const keysBox = h('div', { class: 'col', style: 'gap:2px' });
  const renderKeys = () => {
    keysBox.innerHTML = '';
    for (const a of Object.keys(DEFAULT_BINDINGS) as Action[]) {
      const btn = h('button', { class: 'btn small', style: 'min-width:90px' }, keyLabel(s.bindings[a]));
      btn.addEventListener('click', () => {
        btn.textContent = t('settings.pressKey');
        const onKey = (e: KeyboardEvent) => {
          e.preventDefault();
          e.stopPropagation();
          window.removeEventListener('keydown', onKey, true);
          if (e.code !== 'Escape') s.bindings[a] = e.code;
          G.applySettings();
          renderKeys();
        };
        window.addEventListener('keydown', onKey, true);
      });
      keysBox.appendChild(h('div', { class: 'row gap small' }, h('span', { class: 'grow' }, t(`settings.actions.${a}`)), btn));
    }
  };
  renderKeys();

  const overlay = h(
    'div',
    { class: 'modal-overlay' },
    h(
      'div',
      { class: 'modal', style: 'max-width:640px;width:640px;max-height:90vh' },
      h('h2', null, t('settings.title')),
      h(
        'div',
        { class: 'col gap scroll', style: 'max-height:70vh;padding-right:8px' },
        slider(t('settings.master'), s.masterVolume, 0, 1, 0.05, (v) => (s.masterVolume = v)),
        slider(t('settings.sfx'), s.sfxVolume, 0, 1, 0.05, (v) => (s.sfxVolume = v)),
        slider(t('settings.music'), s.musicVolume, 0, 1, 0.05, (v) => (s.musicVolume = v)),
        slider(t('settings.sensitivity'), s.sensitivity, 0.2, 2, 0.05, (v) => (s.sensitivity = v)),
        slider(t('settings.brightness'), s.brightness, 0.6, 1.6, 0.05, (v) => (s.brightness = v)),
        slider(t('settings.gamma'), s.gamma, 0.7, 1.4, 0.05, (v) => (s.gamma = v)),
        check(t('settings.showFps'), s.showFps, (v) => (s.showFps = v)),
        check(t('settings.hints'), s.hints, (v) => (s.hints = v)),
        check(t('settings.postFx'), s.postFx, (v) => (s.postFx = v)),
        check(t('settings.showTranslation'), s.showTranslation, (v) => (s.showTranslation = v)),
        // режим разработчика (бессмертие, тир, спавн) — только в сборке для разработки
        import.meta.env.DEV ? check(t('settings.devMode'), s.devMode, (v) => (s.devMode = v)) : null,
        h('h3', { style: 'margin-top:10px' }, t('settings.keys')),
        keysBox,
        h(
          'button',
          {
            class: 'btn small',
            onclick: () => {
              s.bindings = { ...DEFAULT_BINDINGS };
              G.applySettings();
              renderKeys();
            },
          },
          t('settings.reset'),
        ),
      ),
      h(
        'div',
        { class: 'row gap' },
        h(
          'button',
          {
            class: 'btn primary',
            onclick: () => {
              G.applySettings();
              overlay.remove();
              onClose?.();
            },
          },
          t('common.ok'),
        ),
      ),
    ),
  );
  uiRoot().appendChild(overlay);
}
