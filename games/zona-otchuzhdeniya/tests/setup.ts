// Минимальная заглушка окна для node-тестов: модули рейда при импорте создают GameState
// (подписка ввода на события окна, хранилище). Звук, холст и хранилище браузера не нужны.
if (typeof (globalThis as { window?: unknown }).window === 'undefined') {
  (globalThis as unknown as { window: unknown }).window = {
    addEventListener() {},
    removeEventListener() {},
    innerWidth: 1280,
    innerHeight: 720,
  };
}
