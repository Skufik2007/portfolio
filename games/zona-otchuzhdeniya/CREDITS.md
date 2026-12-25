# Авторы и лицензии

## Код, графика, звук

Весь код, карты, спрайты, иконки предметов, звуки и музыка созданы для этого проекта (кроме фото-текстур, см. ниже):

- **Карты** (`maps/*.tmj`) и тайлсет для редактора Tiled (`maps/tiles.png`) генерируются скриптом `tools/generate-map.ts`.
- **Мир в игре** отрисовывается запечёнными чанками (`src/scenes/world/`): фото-текстуры + процедурные объекты, переходы и тени.
- **Спрайты** персонажей, оружия, дверей, контейнеров и эффектов рисуются кодом при загрузке (`src/core/AssetManifest.ts`).
- **Иконки предметов** рисуются кодом (`src/ui/inventory/ItemIcons.ts`).
- **Музыка, фон и часть звуков** (глушитель, рикошет, вода, голоса, дыхание, интерфейс) синтезируются на Web Audio (`src/systems/audio/AudioEngine.ts`); остальные звуки — записи CC0 (см. ниже), синтез служит запасным вариантом.

## Фото-текстуры (CC0)

Текстуры материалов — с [Poly Haven](https://polyhaven.com), лицензия [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (общественное достояние, указание авторства не требуется, но мы благодарим авторов). Использованы карты цвета 1k, уменьшенные до 512 px (`tools/textures/build-textures.ps1`), файлы — `src/assets/textures/`.

| Файл | Poly Haven |
|---|---|
| aerial_grass_rock.jpg | [aerial_grass_rock](https://polyhaven.com/a/aerial_grass_rock) |
| forest_leaves_02.jpg | [forest_leaves_02](https://polyhaven.com/a/forest_leaves_02) |
| dirt.jpg | [dirt](https://polyhaven.com/a/dirt) |
| bicolour_gravel.jpg | [bicolour_gravel](https://polyhaven.com/a/bicolour_gravel) |
| aerial_sand.jpg | [aerial_sand](https://polyhaven.com/a/aerial_sand) |
| asphalt_02.jpg | [asphalt_02](https://polyhaven.com/a/asphalt_02) |
| concrete_floor_worn_001.jpg | [concrete_floor_worn_001](https://polyhaven.com/a/concrete_floor_worn_001) |
| dark_wooden_planks.jpg | [dark_wooden_planks](https://polyhaven.com/a/dark_wooden_planks) |
| metal_plate.jpg | [metal_plate](https://polyhaven.com/a/metal_plate) |
| concrete_pavement.jpg | [concrete_pavement](https://polyhaven.com/a/concrete_pavement) |
| dirty_concrete.jpg | [dirty_concrete](https://polyhaven.com/a/dirty_concrete) |
| brick_wall_001.jpg | [brick_wall_001](https://polyhaven.com/a/brick_wall_001) |
| corrugated_iron_02.jpg | [corrugated_iron_02](https://polyhaven.com/a/corrugated_iron_02) |
| rusty_corrugated_iron.jpg | [rusty_corrugated_iron](https://polyhaven.com/a/rusty_corrugated_iron) |
| aerial_rocks_02.jpg | [aerial_rocks_02](https://polyhaven.com/a/aerial_rocks_02) |

## Звуки (CC0)

Все звуки — лицензия [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Нарезка выстрелов, выбор файлов и выравнивание громкости — `tools/sounds/build-sounds.mjs` (настройки — `tools/sounds/library.json`), готовые файлы — `src/assets/sounds/`.

| Пак | Автор / источник | Что взято |
|---|---|---|
| Gunshot Sounds | Tabasco, [OpenGameArt](https://opengameart.org/content/gunshot-sounds) | выстрелы: CZ-52 (пистолеты, ПП), СКС (автоматы, карабины, дальние выстрелы), винтовка Мосина (снайперская), дробовик |
| Impact Sounds | [Kenney](https://kenney.nl/assets/impact-sounds) | шаги по траве, снегу (гравий, песок), бетону, дереву, ковру (линолеум); попадания по камню, металлу, дереву, стеклу, земле, телу; отскок гранаты, падение магазина |
| RPG Audio | [Kenney](https://kenney.nl/assets/rpg-audio) | двери, ткань (обыск, медицина), подбор, нож, осечка |
| Sci-fi Sounds | [Kenney](https://kenney.nl/assets/sci-fi-sounds) | взрывы гранат, светошумовая |
| 100 CC0 SFX | rubberduck, [OpenGameArt](https://opengameart.org/content/100-cc0-sfx) | взрыв, ключ в замке, рубильник |
| Equipment Clicks III | LFA, [OpenGameArt](https://opengameart.org/content/equipment-clicks-iii) | затвор (запись настоящей болтовой винтовки), досыл патрона |
| Gun Reload Sounds | SpringySpringo, [OpenGameArt](https://opengameart.org/content/gun-reload-sounds) | извлечение и вставка магазина, передёргивание помпы |
| Shotgun Reload Sound Effects | zer0_sol, [OpenGameArt](https://opengameart.org/content/shotgun-reload-sound-effects) | помпа ружья |

Других сторонних графических и звуковых ассетов нет. Шрифты — системные.

Названия, персонажи, локации и предметы вымышлены. Механики вдохновлены жанром extraction-шутеров; ассеты, названия и карты Escape from Tarkov / Battlestate Games не используются.

## Сторонние библиотеки

| Библиотека | Лицензия | Назначение |
|---|---|---|
| [Phaser 3](https://phaser.io) | MIT | движок отрисовки |
| [Vite](https://vite.dev) | MIT | сборка и дев-сервер |
| [Vitest](https://vitest.dev) | MIT | тесты |
| [TypeScript](https://www.typescriptlang.org) | Apache-2.0 | язык |
| [tsx](https://github.com/privatenumber/tsx) | MIT | запуск генератора карт |

Если вы подключаете CC0-звуки или спрайты вместо процедурных, перечислите их здесь с автором, источником и лицензией.
