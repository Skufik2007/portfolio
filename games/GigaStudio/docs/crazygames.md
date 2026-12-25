# CrazyGames: сборка и публикация

Сверено с docs.crazygames.com (HTML5 SDK v3) 2026-12-12.

## Как устроено
- Игра вызывает только `src/lib/platform.ts`. Площадка выбирается при сборке переменной `NEXT_PUBLIC_PLATFORM`: `yandex` (по умолчанию) или `crazygames`.
- Адаптеры: `src/lib/yandex-sdk.ts` и `src/lib/crazygames-sdk.ts`. Вне площадки оба работают как заглушки.
- Скрипт SDK `https://sdk.crazygames.com/crazygames-sdk-v3.js` подключается в `<head>` (`src/app/layout.tsx`) только в сборке CrazyGames.

## Что подключено
- `SDK.init()`, затем `game.loadingStart()` / `loadingStop()`.
- `game.gameplayStart()` / `gameplayStop()` по экрану боя.
- Реклама `ad.requestAd("midgame")` при выходе из магазина в бой (не чаще раза в 3 минуты), `ad.requestAd("rewarded")` за возврат в бой и удвоение денег. Звук выключается в `adStarted`, включается в `adFinished` / `adError`. Если реклама не показалась (нет рекламы, блокировщик), награды нет и появляется плашка «Реклама сейчас недоступна».
- `game.settings.muteAudio` и `addSettingsChangeListener`: звук площадки главнее звука игры.
- Облачные сохранения через Data module (`data.getItem/setItem`, ключи `cloud-settings`, `cloud-record`, `cloud-meta`).
- `game.happytime()` при побитом рекорде.
- Язык из `user.systemInfo.locale`.

## Сборка
- `npm run build:crazygames`: результат в `out-crazygames/` (index.html в корне, пути относительные). Обычный `npm run build` по-прежнему собирает Яндекс-версию в `out/`.
- Локальная проверка: любой статический сервер на localhost, например `py -m http.server 8095 -d out-crazygames`. На localhost SDK работает в режиме `local`: реклама показывается текстовой плашкой. Для другого адреса добавить `?useLocalSdk=true`, для проверки выключенного звука `?muteAudio=true`.

## При отправке игры (developer.crazygames.com)
- Включить "Progress Save" с вариантом Data Module, иначе `data` бросает `dataModuleDisabled` (игра продолжит работать на localStorage).
- Проверить игру в Preview tool портала: там работают реальные Data module и QA-проверки.
- Ограничения: первая загрузка до 50 МБ (20 МБ для мобильной главной), всего до 250 МБ и 1500 файлов.
- Сначала идёт Basic Launch (7-21 день) без монетизации, реклама включается после перехода на Full Launch.
