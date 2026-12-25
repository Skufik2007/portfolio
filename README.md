# Портфолио

Игры, утилиты и рабочие проекты. Каждая папка содержит исходники проекта без сборок, зависимостей и личных данных; инструкции по запуску лежат в README внутри проекта.

## Игры (`games/`)

| Проект | Что это | Стек |
|---|---|---|
| [SnowTD](games/SnowTD) | Tower defense с видом сверху: зима, зомби, строительство обороны, дневной и ночной циклы, свои камера, звук и тесты | Unity 6.3, C#, EditMode/PlayMode тесты |
| [Стальной Рубеж](games/GigaStudio) | Аркадный танковый бой в браузере: волны врагов, магазин модулей, три локации с боссами. Сборки под Яндекс Игры и CrazyGames | Next.js, TypeScript, Canvas, shadcn/ui |
| [Стальной Рубеж: комнаты](games/GigaStudio-rooms) | Версия в разработке: вместо волн линейный путь по комнатам, арены боссов и мини-боссов, награды в ящиках | Next.js, TypeScript, Canvas |
| [Мёртвая полоса](games/zona-otchuzhdeniya) | Хардкорный extraction-шутер с видом сверху: рейды, сеточный инвентарь, баллистика с пробитием брони, торговцы, задания. Графика и звук процедурные | TypeScript (strict), Phaser 3, Vite, Vitest, Tiled |
| [Завод «Тарахтелка»](games/zavod-tarahtelka) | Тайкун для Roblox: сборка дронов на конвейерах, полигон с мишенями, КБ с чертежами, мини-игры. Генерация моделей и баланса скриптами | Luau, Roblox, Python (генераторы, балансировщик), Selene |
| [Блинный переворот](games/BlinnyPerevorot) | Казуальная игра про жарку блинов, HTML-прототип в `docs/prototype.html` | Unity, HTML/CSS/JS |
| [Петля чумы](games/petlya-chumy) | Детектив во временной петле, стадия препродакшна: пиксель-арт героя, спрайт-листы, портреты, генераторы на Python | Python (Pillow), GameMaker |

## Утилиты (`tools/`)

| Проект | Что это | Стек |
|---|---|---|
| [Отчёт по реестру СДЭК](tools/farm-mik-otchet) | Десктоп-утилита: загружает реестр СДЭК, тянет данные заказов через API СДЭК, сопоставляет с прайсом и строит отчёт о продажах в Excel. Собирается в exe | Python, Tkinter, openpyxl, CDEK API v2, PyInstaller |
| [Ollama Chat](tools/ollama-chat) | Десктоп-клиент для локальных LLM через Ollama: веб-интерфейс чата и обёртка-приложение | C# (.NET, WebView2), HTML/JS, PowerShell |
| [Автоматизация Excel](tools/excel-automation) | Пять скриптов: сводный отчёт по филиалам, чистка клиентской базы от дублей, выставление счетов, расчёт заказа на склад, сравнение прайсов. Данные в примерах вымышленные | Python, openpyxl |
| [Zapret на Keenetic](tools/zapret-router) | Скрипт установки nfqws2 на роутер Keenetic с переносом списков доменов из Windows-версии | Shell, Entware |
| [Better MC RPG](tools/minecraft-rpg-pack) | Сборка модпака Minecraft: скрипты, которые разрешают зависимости модов через API Modrinth и собирают .mrpack | Python |

## Сайты (`sites/`)

### Лендинги для малого бизнеса (`sites/kwork-landings`)

Сайты на чистом HTML/CSS/JS с демонстрационными компаниями, скриншоты в [screenshots](sites/kwork-landings/screenshots).

![Фитнес-клуб «Пульс»](sites/kwork-landings/screenshots/fitness-00-overview.jpg)

| Сайт | Ниша | Страницы |
|---|---|---|
| [Мотор 24](sites/kwork-landings/autoservice) | Автосервис | главная, услуги, о нас |
| [Old Fox](sites/kwork-landings/barbershop) | Барбершоп | лендинг |
| [Белая линия](sites/kwork-landings/dental) | Стоматология | лендинг |
| [Пульс](sites/kwork-landings/fitness) | Фитнес-клуб | главная, расписание, цены |
| [Сосновый берег](sites/kwork-landings/hotel) | Загородный отель | главная, номера, услуги |
| [Алиса Миронова](sites/kwork-landings/photographer) | Фотограф | лендинг |
| [Мария Соколова](sites/kwork-landings/psychologist) | Психолог | лендинг |
| [Квадрат](sites/kwork-landings/renovation) | Ремонт квартир | главная, услуги, портфолио |
| [Угли](sites/kwork-landings/restaurant) | Ресторан | главная, меню, о нас |
| [Talkie](sites/kwork-landings/school) | Языковая школа | главная, курсы, преподаватели |

### Квизы и калькуляторы (`sites/quiz`)

| Проект | Что это |
|---|---|
| [Ровно](sites/quiz/1-remont) | Калькулятор ремонта квартиры |
| [Фасад](sites/quiz/2-kuhnya) | Подбор кухни за шесть ответов |
| [Прямой путь](sites/quiz/3-dostavka) | Калькулятор доставки грузов |
| [Лесенка](sites/quiz/4-english) | Тест уровня английского |
| [Светлица](sites/quiz/5-okna) | Калькулятор пластиковых окон |

### Доработки сайтов (`sites/upgrade`)

| Проект | Что это |
|---|---|
| [Каталог](sites/upgrade/1-catalog) | Каталог шин с фильтрами и корзиной |
| [Бронирование](sites/upgrade/2-booking) | Бронь стола по схеме зала |
| [Галерея](sites/upgrade/3-gallery) | Фотогалерея с фильтром и просмотром |
| [Версия для слабовидящих](sites/upgrade/4-vision) | Режим доступности для сайта клиники |
| [Ускорение](sites/upgrade/5-speed) | Оптимизация загрузки сайта отеля |

### Учебная вёрстка и хакатоны (`sites/study`)

| Проект | Что это |
|---|---|
| [Отель Родион](sites/study/house) | Сайт гостиницы с интерактивом на JS |
| [Тренинг](sites/study/verstka) | Вёрстка лендинга по макету |
| [Кузница Историй](sites/study/hackathon-2) | Хакатон 2.0 |
| [Stitch Design](sites/study/hackathon-3) | Хакатон 3.0 |
| [StoryForge](sites/study/hackathon-40) | Платформа интерактивных историй, хакатон |

## Парсеры и бэкенд (`parsers/`)

| Проект | Что это | Стек |
|---|---|---|
| [Набор парсеров](parsers/scraping-samples) | Каталог книжного магазина с карточками товаров, данные из AJAX и форм с пагинацией, сайт с авторизацией и CSRF, скрытый JSON API, справочник стран, публичные Telegram-каналы без API-ключей. Выгрузка в Excel/CSV/JSON с графиками | Python, requests, lxml, openpyxl, matplotlib |
| [url-shortener](parsers/url-shortener) | Сервис коротких ссылок с аналитикой переходов, курсовая | Go, PostgreSQL, Redis, Docker, GitHub Actions, k6 |

## AI и экспертные системы (`ai/`)

| Проект | Что это | Стек |
|---|---|---|
| [Единое окно (ВКР)](ai/vkr-agent) | Мультиагентная система: агент-диспетчер работает с 1С через MCP-сервер, агент-проверяющий сверяет действия, разведчик изучает веб-интерфейсы сайтов. Настольное приложение со встроенным браузером, картой системы и подтверждением записи | Python, PySide6, MCP, DeepSeek API, GigaChat, OData 1С |
| [FitPlanner](ai/fitplanner) | Экспертная система планирования тренировок: база знаний и вывод на Prolog, онтология, модель машинного обучения, графический интерфейс. [Скриншоты](ai/fitplanner/screenshots) | SWI-Prolog, Python, Tkinter, scikit-learn, Owlready2 |
