# Этап 9: опорный пункт и переход. План реализации

**Цель:** на «Лесном хуторе» отряд приходит без базы. Игрок сам выбирает место и разводит костёр-штаб. Вокруг костра растёт зона стройки, рядом стоит склад. Днём бродят небольшие группы зомби. Ночью карта сжимается до 64×64 вокруг костра, по краю туман или метель. Через 3 ночи можно уйти дальше: отряд забирает выживших и столько груза, сколько поднимет караван.

**Архитектура:** чистая логика лежит в статических классах без Unity-объектов и покрывается EditMode-тестами:
- `BaseArea`: квадраты зоны и арены;
- `BaseLevels`: уровни костра;
- `DayPackPlanner`: размер дневной группы;
- `CaravanPacker`: что влезает в караван;
- `WaveGeometry`: точки появления волн;
- `DayCycle` в бесконечном режиме.

Поведение в сцене собирают MonoBehaviour-классы:
- `Location`: правила локации;
- `DefenseZone`: ночная арена;
- `ArenaEdgeView`: туман или метель по краю;
- `Stockpile`: склад;
- `DayPackSpawner`: дневные группы;
- `LeavePoint` и `DeparturePanel`: уход с локации.

Тестовая карта остаётся по-старому: на ней нет компонента `Location`, поэтому все новые правила выключены. Старые 193 + 64 теста должны остаться зелёными.

**Стек:** Unity 6000.3.26f1, C#, URP 2D, UI Toolkit, Unity Test Framework (EditMode/PlayMode). Сцены собирает editor-код (`ProjectSetup.RunAllAndExit`), руками сцены не правим.

**Решения пользователя:** DESIGN_NOTES.md, раздел «Этап 9 — опорный пункт и переход: решения пользователя (2026-10-22)».

---

## Допущения, которые я принял сам (показать пользователю до начала работы)

1. **Часы стоят, пока нет лагеря.** До костра-штаба день не идёт, в HUD надпись «Найдите место для лагеря». Иначе первая ночь может застать отряд без базы, и сжимать карту будет не вокруг чего.
2. **Уровни костра:** 4 уровня, зона 8×8 → 16×16 → 24×24 → 32×32. Стоимость улучшения: ур. 2 — Дерево 40, Металл 10; ур. 3 — Дерево 80, Металл 30, Компон. 5; ур. 4 — Дерево 120, Металл 60, Компон. 15. Улучшение через инспектор режима стройки, как у турелей.
3. **Зона 8×8 при чётной стороне не симметрична:** костёр стоит в клетке (4, 4) квадрата, на одну клетку ближе к левому нижнему краю.
4. **Добыча сдаётся только на склад.** Пополнение патронов и аптечек, еда и тепло остаются у костра. Пока склада нет, рюкзаки не разгружаются. Союзник с полным рюкзаком ждёт и говорит «Некуда нести, нужен склад».
5. **Ночная арена держит своих:** в начале ночи героя и союзников за краем переносит к краю внутри, зомби за краем исчезают. Ночью выйти за край нельзя: позиции прижимаются к границе.
6. **Туман или метель** выбирается каждую ночь детерминированно по номеру ночи. Это только вид края, на бой внутри арены не влияет.
7. **Караван:** 30 единиц веса на человека (герой + живые постоянные союзники). Груз собирается автоматически по приоритету: медикаменты, патроны, еда, топливо, компоненты, порох, металл, дерево. Машина — позже.
8. **Уход:** точка «Дорога на Северск» на восточном конце дороги. Следующей локации пока нет, поэтому уход заканчивает забег победой и показывает, кто ушёл и что увезли. Состояние похода пишется в `JourneyState`, следующая локация прочитает его на этапе 11.
9. **Лор:** при входе на локацию и вечером показываются уведомления о том, что орды ночью идут к Северску. Множитель орды задаётся в `LocationConfig.hordeMultiplier`, ближе к Северску он больше.
10. **Дневные группы:** раз в 40–80 с, если бродящих меньше 25. Группа от 1 до 10, чаще маленькая. Появляется в 22–40 клетках от героя и не внутри зоны базы.

## Как работать

- Тесты по TDD: сначала падающий тест, потом код.
- Команды (из корня `D:\Проекты cloude\SnowTD`):
  - EditMode: `%USERPROFILE%\AppData\Local\Unity\bin\unity.exe test "D:\Проекты cloude\SnowTD" --editor-version 6000.3.26f1 --mode EditMode --output Logs\tests\editmode.xml`
  - PlayMode: то же с `--mode PlayMode --output Logs\tests\playmode.xml` (около 5 минут, запускать в фоне).
  - Setup (после правок editor-кода, около 6 минут, в фоне): `E:\Unity\Editor\6000.3.26f1\Editor\Unity.exe -batchmode -nographics -projectPath "D:\Проекты cloude\SnowTD" -executeMethod SnowTD.EditorTools.ProjectSetup.RunAllAndExit -logFile Logs\setup_stage9.log`
  - Результат читать в XML: `result="Passed"`, `failed="0"`.
- Два процесса Unity на одном проекте одновременно не запускать.
- **Коммиты только по слову пользователя.** В конце каждой задачи стоит «Контрольная точка»: тесты зелёные, коротко доложить. Предложить коммит, но не делать его самому.
- Без `// TODO`. Комментарии по-английски, тексты игры по-русски. Плотность комментариев как в соседнем коде.
- Делегирование: арт (SVG + рендер) и однотипную разводку в editor-коде можно отдать `routine-worker` с точным брифом. Логику и отладку делать самому.

---

### Задача 1. Бесконечный день и пауза часов

**Файлы:**
- Изменить: `Assets/_Project/Scripts/World/DayNight/DayCycle.cs`
- Изменить: `Assets/_Project/Scripts/World/DayNight/DayNightConfig.cs:14`
- Изменить: `Assets/_Project/Scripts/World/DayNight/DayNightController.cs`
- Тест: `Assets/_Project/Tests/EditMode/DayCycleTests.cs`

**Шаг 1. Падающие тесты** (дописать в `DayCycleTests`):

```csharp
[Test]
public void Endless_NeverCompletes()
{
    var c = new DayCycle(new DayCycleTimings(1, 1, 1, 1, 0));
    bool done = false;
    c.Completed += () => done = true;
    c.Tick(1000f);
    Assert.IsFalse(done);
    Assert.IsFalse(c.LocationComplete);
    Assert.Greater(c.Day, 100);
}

[Test]
public void Endless_HasNoFinalNight()
{
    var c = new DayCycle(new DayCycleTimings(1, 1, 1, 1, 0));
    c.Skip(); c.Skip(); c.Skip(); // night 1
    Assert.AreEqual(DayPhase.Night, c.Phase);
    Assert.IsFalse(c.IsFinalNight);
}

[Test]
public void NegativeDays_Throw() =>
    Assert.Throws<System.ArgumentOutOfRangeException>(() => new DayCycle(new DayCycleTimings(1, 1, 1, 1, -1)));
```

Если в файле есть тест, который ждёт исключение при `days = 0`, заменить его этим `NegativeDays_Throw`.

**Шаг 2.** Запустить EditMode. Ожидается: `Endless_*` падают на исключении в конструкторе.

**Шаг 3. Реализация** в `DayCycle.cs`:
- в doc-комментарии структуры: `days` — «0 = endless (the location ends by leaving, not by the clock)»;
- конструктор: `if (timings.days < 0) throw new ArgumentOutOfRangeException(nameof(timings), "days >= 0 (0 = endless)");`
- `public bool Endless => _t.days == 0;`
- `public bool IsFinalNight => !Endless && Day == _t.days && Phase == DayPhase.Night;`
- в `Advance()`, ветка `default`: `if (!Endless && Day >= _t.days)`.

`DayNightConfig.cs:14`: `[Min(0)] public int daysPerLocation = 3;` и tooltip «0 — бесконечно (уход по правилам локации)».

`DayNightController`:
```csharp
/// <summary>Clock stopped (a location waiting for its camp). Light keeps blending.</summary>
public bool Paused { get; set; }
```
В `Update()`: `if (!Paused) _cycle.Tick(Time.deltaTime);`

**Шаг 4.** EditMode зелёный.

**Контрольная точка.**

---

### Задача 2. Квадраты зоны базы и арены (`BaseArea`) и уровни костра (`BaseLevels`)

**Файлы:**
- Создать: `Assets/_Project/Scripts/Building/BaseArea.cs`
- Создать: `Assets/_Project/Scripts/Building/BaseLevels.cs`
- Тест: `Assets/_Project/Tests/EditMode/BaseAreaTests.cs`

**Шаг 1. Тесты:**

```csharp
using NUnit.Framework;
using SnowTD.Building;
using SnowTD.Economy;
using UnityEngine;

namespace SnowTD.Tests
{
    public class BaseAreaTests
    {
        [Test]
        public void Square_IsSizeBySize_AndHoldsCenter()
        {
            var r = BaseArea.Square(new Vector2Int(0, -59), 8);
            Assert.AreEqual(new RectInt(-4, -63, 8, 8), r);
            Assert.IsTrue(r.Contains(new Vector2Int(0, -59)));
            Assert.IsFalse(r.Contains(new Vector2Int(4, -59)), "xMax is exclusive");
        }

        [Test]
        public void Arena_ShiftsInsideMap_KeepingItsSize()
        {
            var map = new RectInt(-80, -80, 160, 160);
            var r = BaseArea.Arena(new Vector2Int(0, -75), 64, map);
            Assert.AreEqual(64, r.width);
            Assert.AreEqual(64, r.height);
            Assert.AreEqual(-80, r.yMin, "pushed up off the south edge");
        }

        [Test]
        public void Arena_NeverLargerThanMap()
        {
            var r = BaseArea.Arena(Vector2Int.zero, 64, new RectInt(-20, -20, 40, 40));
            Assert.AreEqual(new RectInt(-20, -20, 40, 40), r);
        }

        [Test]
        public void ClampInside_KeepsMargin()
        {
            var r = new RectInt(0, 0, 10, 10);
            Assert.AreEqual(new Vector2(0.5f, 9.5f), BaseArea.ClampInside(new Vector2(-5f, 20f), r, 0.5f));
            Assert.AreEqual(new Vector2(3f, 4f), BaseArea.ClampInside(new Vector2(3f, 4f), r, 0.5f));
        }

        [Test]
        public void Levels_GrowZoneTo32()
        {
            Assert.AreEqual(8, BaseLevels.ZoneSize(1));
            Assert.AreEqual(32, BaseLevels.ZoneSize(BaseLevels.Max));
            for (int l = 2; l <= BaseLevels.Max; l++) Assert.Greater(BaseLevels.ZoneSize(l), BaseLevels.ZoneSize(l - 1));
        }

        [Test]
        public void Levels_UpgradeCostOnlyBelowMax()
        {
            Assert.IsNotEmpty(BaseLevels.UpgradeCost(1));
            Assert.IsEmpty(BaseLevels.UpgradeCost(BaseLevels.Max));
        }
    }
}
```

**Шаг 2.** Запустить и увидеть, что падает (типов нет).

**Шаг 3. Реализация.**

`BaseArea.cs`:
```csharp
using System;
using UnityEngine;

namespace SnowTD.Building
{
    /// <summary>Square areas around the base campfire: the build zone (grows with the fire) and the night arena.</summary>
    public static class BaseArea
    {
        /// <summary>size×size cells with <paramref name="center"/> at (size/2, size/2) inside it.</summary>
        public static RectInt Square(Vector2Int center, int size) =>
            new RectInt(center.x - size / 2, center.y - size / 2, size, size);

        /// <summary>The night arena: a size×size square around the fire, shifted (not shrunk) to stay inside the map.</summary>
        public static RectInt Arena(Vector2Int center, int size, RectInt map)
        {
            int w = Math.Min(size, map.width), h = Math.Min(size, map.height);
            int x = Math.Clamp(center.x - size / 2, map.xMin, map.xMax - w);
            int y = Math.Clamp(center.y - size / 2, map.yMin, map.yMax - h);
            return new RectInt(x, y, w, h);
        }

        /// <summary>Nearest point inside the area, <paramref name="margin"/> cells away from its edge.</summary>
        public static Vector2 ClampInside(Vector2 p, RectInt area, float margin) => new Vector2(
            Mathf.Clamp(p.x, area.xMin + margin, area.xMax - margin),
            Mathf.Clamp(p.y, area.yMin + margin, area.yMax - margin));
    }
}
```

`BaseLevels.cs`:
```csharp
using System;
using SnowTD.Economy;

namespace SnowTD.Building
{
    /// <summary>Campfire levels: each one widens the square where the base may be built.</summary>
    public static class BaseLevels
    {
        public const int Max = 4;
        static readonly int[] Sizes = { 8, 16, 24, 32 };

        public static int ZoneSize(int level) => Sizes[Math.Clamp(level, 1, Max) - 1];

        /// <summary>Price of going from <paramref name="level"/> to the next one; empty at the top.</summary>
        public static ResourceAmount[] UpgradeCost(int level) => level switch
        {
            1 => new[] { new ResourceAmount(ResourceType.Wood, 40), new ResourceAmount(ResourceType.Scrap, 10) },
            2 => new[] { new ResourceAmount(ResourceType.Wood, 80), new ResourceAmount(ResourceType.Scrap, 30), new ResourceAmount(ResourceType.Components, 5) },
            3 => new[] { new ResourceAmount(ResourceType.Wood, 120), new ResourceAmount(ResourceType.Scrap, 60), new ResourceAmount(ResourceType.Components, 15) },
            _ => Array.Empty<ResourceAmount>(),
        };
    }
}
```

Перед этим сверить конструктор `ResourceAmount(ResourceType, int)` в `Economy/Resources.cs:14`. Сверить, что тестовая сборка EditMode ссылается на сборку с `SnowTD.Building`: посмотреть `.asmdef` в `Tests/EditMode`.

**Шаг 4.** EditMode зелёный. **Контрольная точка.**

---

### Задача 3. Правила локации: `LocationConfig` и `Location`

**Файлы:**
- Создать: `Assets/_Project/Scripts/Core/LocationConfig.cs`
- Создать: `Assets/_Project/Scripts/Core/Location.cs`

`LocationConfig.cs`:
```csharp
using System;
using SnowTD.Economy;
using UnityEngine;

namespace SnowTD.Core
{
    /// <summary>Rules of one journey location: no ready base, how long to hold before leaving, what the caravan brings.</summary>
    [CreateAssetMenu(menuName = "SnowTD/Location Config", fileName = "LocationConfig")]
    public sealed class LocationConfig : ScriptableObject
    {
        public string displayName = "Лесной хутор";
        [Tooltip("Nights to survive before the road on is open. Real per-location values come with the gameplay pass.")]
        [Min(0)] public int minNightsBeforeLeave = 3;
        [Tooltip("What the squad arrives with (base storage starts with this).")]
        public ResourceAmount[] startingCargo = Array.Empty<ResourceAmount>();
        [Tooltip("Caravan load per person, weight units (see Carry.UnitWeight).")]
        [Min(1f)] public float caravanLoadPerPerson = 30f;
        [Tooltip("Hordes grow toward Seversk: night wave budget multiplier here.")]
        [Min(0.1f)] public float hordeMultiplier = 1f;
        [Min(8)] public int arenaSize = 64;
        public string nextStop = "Дорога на Северск";
    }
}
```

`Location.cs`: синглтон сцены.
- `Instance`, `Config`, `NightsSurvived`, `CanLeave => NightsSurvived >= Config.minNightsBeforeLeave`.
- В `Start()`:
  - заполнить `BaseStorage.Instance.Bank` из `startingCargo`. У `BaseStorage` на Forest `startingStock` пустой, см. задачу 11;
  - поставить `DayNightController.Instance.Paused = BaseCore.Current == null`;
  - подписаться на `BaseCore.Founded` (снимает паузу, уведомление «Лагерь разбит. Часы пошли»);
  - подписаться на `DayNightController.PhaseChanged`: при `Morning` с `day > 1` писать `NightsSurvived = day - 1`. Когда впервые `CanLeave`, уведомление «Можно уходить: {nextStop} на востоке»;
  - показать лор (задача 12).
- Статическое свойство `public static bool Active => Instance != null;`. Через него все новые правила проверяют, что они включены.

Тестов на этом шаге нет: `Location` проверяется PlayMode-тестами задачи 13. **Контрольная точка:** компилируется (EditMode зелёный).

---

### Задача 4. `BaseCore`: текущая база, событие основания, уровень, зона

**Файлы:**
- Изменить: `Assets/_Project/Scripts/AI/BaseCore.cs`
- Изменить: `Assets/_Project/Scripts/Core/GameSession.cs`
- Изменить: `Assets/_Project/Scripts/Waves/WaveDirector.cs:110`
- Изменить: `Assets/_Project/Scripts/UI/WorldHudController.cs:105`

**Шаг 1.** В `BaseCore`:
```csharp
public static BaseCore Current { get; private set; }
/// <summary>Raised when a base core appears (scene start on the test map, the campfire lit on a journey location).</summary>
public static event System.Action<BaseCore> Founded;

public int Level { get; private set; } = 1;
public Vector2Int Cell => Vector2Int.FloorToInt(transform.position);
public RectInt BuildZone => SnowTD.Building.BaseArea.Square(Cell, SnowTD.Building.BaseLevels.ZoneSize(Level));
public bool CanUpgrade => Level < SnowTD.Building.BaseLevels.Max;
public event System.Action<int> LevelChanged;

public bool TryUpgrade()
{
    var bank = SnowTD.Economy.BaseStorage.Instance != null ? SnowTD.Economy.BaseStorage.Instance.Bank : null;
    if (!CanUpgrade || bank == null || !bank.TrySpend(SnowTD.Building.BaseLevels.UpgradeCost(Level))) return false;
    Level++;
    LevelChanged?.Invoke(Level);
    SnowTD.Core.Notifications.Post($"Костёр: уровень {Level}, зона стройки {SnowTD.Building.BaseLevels.ZoneSize(Level)}×{SnowTD.Building.BaseLevels.ZoneSize(Level)}", SnowTD.Core.NoticeKind.Good);
    return true;
}
```
Проверить:
- что `ResourceBank.TrySpend` принимает `ResourceAmount[]` (используется в `Turret.cs:191`);
- что сборка `SnowTD.AI` может ссылаться на `SnowTD.Building`, `SnowTD.Economy` и `SnowTD.Core` (смотреть `.asmdef`). Если зависимость пошла бы по кругу, перенести `BaseArea`/`BaseLevels` в сборку, которую видят обе.

`Start()`: после `SetCore` выполнить `Current = this; Founded?.Invoke(this);`. Добавить `OnDestroy()`: `if (Current == this) Current = null;`.

Уровень показывать масштабом огня и радиусом света: `transform.localScale` у дочернего спрайта огня и радиус `HeatSource`. Найти дочерние объекты в `ZombieContentSetup.cs:133-163` и `SurvivalContentSetup.cs:63`.

**Шаг 2. Потребители ядра.** Ссылку на здоровье ядра брать во время игры, если сериализованная пуста:
- `GameSession.Start()`: если `coreHealth == null`, подписаться на `BaseCore.Founded` и в нём повесить `Died`. `respawnPoint == null` → брать `BaseCore.Current.transform` в `OnPlayerDied`, а если и его нет, проигрыш сразу.
- `GameSession`: при `Location.Active` не подписываться на `LocationCompleted`. Победа там приходит от ухода (задача 10).
- `WaveDirector.BeginNight`: `var core = coreHealth != null ? coreHealth : (BaseCore.Current != null ? BaseCore.Current.Health : null);`
- `WorldHudController.Update`: так же. Пока ядра нет, полоса «Ядро» скрыта. В `UpdateClock` при `DayNightController.Instance.Paused` фаза пишется как «ЛАГЕРЬ НЕ РАЗБИТ», подзаголовок «Найдите место и разведите костёр (B → База)».

**Шаг 3.** Прогнать EditMode и PlayMode. Тестовая карта должна вести себя как раньше: там `BaseCore` стоит в сцене, `Current` выставляется в `Start`. **Контрольная точка.**

---

### Задача 5. Стройка: костёр-штаб и границы зоны

**Файлы:**
- Изменить: `Assets/_Project/Scripts/Building/BuildableDefinition.cs`
- Изменить: `Assets/_Project/Scripts/Building/BuildPlacement.cs`
- Изменить: `Assets/_Project/Scripts/Building/BuildModeController.cs:141-154`
- Изменить: `Assets/_Project/Scripts/UI/BuildHudController.cs` (список и инспектор)
- Создать: `Assets/_Project/Scripts/Building/BuildZoneView.cs`
- Изменить: `Assets/_Project/Scripts/Editor/BuildingContentSetup.cs:453-497` (новая запись)

**Шаг 1.** В `BuildableDefinition` после `rotatable`:
```csharp
[Tooltip("Lights the base campfire: allowed only while there is no base; the rest of the base is built around it.")]
public bool foundsBase;
```

**Шаг 2.** В `BuildPlacement.CanPlace`, сразу после проверки `def == null || flow == null`:
```csharp
var core = BaseCore.Current;
if (def.foundsBase && core != null) { reason = "лагерь уже разбит"; return false; }
bool zoned = Location.Active && !def.foundsBase;
if (zoned && core == null) { reason = "сначала разведите костёр"; return false; }
```
В цикле по клеткам первой проверкой:
```csharp
if (zoned && !core.BuildZone.Contains(cell)) { reason = "вне зоны базы — улучшите костёр"; return false; }
```

**Шаг 3.** Меню стройки (`BuildHudController`): пока `BaseCore.Current == null` при `Location.Active`, доступна только категория «База» с костром-штабом. После основания пункт `foundsBase` скрывается. Посмотреть, как HUD строит список из `catalog.items`, и отфильтровать в том же месте.

**Шаг 4.** Инспектор: клик по костру в режиме стройки открывает инспектор. Посмотреть, как `BuildModeController` находит `InspectedTurret`, и так же добавить `InspectedCore` (по `BaseCore.Current` в радиусе 1 от курсора). Кнопку `insp-upgrade` переиспользовать:
- текст `Улучшить костёр до ур. {L+1} (зона {N}×{N}): {ResourceNames.Join(cost)}`;
- на максимуме «Костёр: максимальный уровень».

**Шаг 5.** `BuildZoneView`: `LineRenderer` в 5 точек по `BaseCore.Current.BuildZone`. Виден только в режиме стройки (`BuildModeController.Active`) и только при `Location.Active`. Цвет `(1, 0.85, 0.4, 0.8)`, ширина 0.08, `sortingOrder` над землёй: взять из `SortingOrders`, добавить константу `BuildZone`. Обновлять по `LevelChanged`. Материал unlit из того же места, где его берёт `WeatherController`.

**Шаг 6.** В `BuildingContentSetup` новая запись `Build_CampCore`:
- «Костёр-штаб», категория `Base`, `foundsBase = true`, цена Дерево 10, 4 с, 1×1;
- описание: «Сердце лагеря: от него строится база, у него греются, едят и пополняют патроны»;
- `prefab` — существующий `Prefabs/BaseCore.prefab`.

`ConstructionSite.Complete` (`ConstructionSite.cs:80`) уже умеет ставить префаб без `Structure`. Проверить, что `Structure.Init`/`Turret.SetBuildable` вызываются с проверкой на null. Старый «Костёр» (`Build_Campfire`, категория Light) остаётся как обогреватель.

**Шаг 7.** EditMode зелёный, setup проходит без ошибок. **Контрольная точка.**

---

### Задача 6. Склад и точки сдачи добычи

**Файлы:**
- Создать: `Assets/_Project/Scripts/Economy/Stockpile.cs`
- Изменить: `Assets/_Project/Scripts/Characters/Player/PlayerBuilder.cs:73-81`
- Изменить: `Assets/_Project/Scripts/Allies/Ally.cs:311-318` (Resupply) и `:511-520` (Gather)
- Изменить: `Assets/_Project/Scripts/Editor/BuildingContentSetup.cs` (префаб и запись `Build_Stockpile`)
- Создать: `Tools/ArtSource/stockpile.svg`, рендер `Tools/render-sprites.ps1` (посмотреть параметры скрипта)

`Stockpile.cs`:
```csharp
using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.Economy
{
    /// <summary>
    /// The base storehouse: backpacks are emptied here. On a map without journey rules (the test map) the campfire
    /// itself still takes deliveries, as before stage 9.
    /// </summary>
    public sealed class Stockpile : MonoBehaviour
    {
        static readonly List<Stockpile> AllList = new List<Stockpile>();
        public static IReadOnlyList<Stockpile> All => AllList;

        void OnEnable() => AllList.Add(this);
        void OnDisable() => AllList.Remove(this);

        /// <summary>Nearest place to unload at, or null: storehouses, plus the campfire where there are no journey rules.</summary>
        public static Transform NearestDrop(Vector2 from)
        {
            Transform best = null;
            float bestD = float.MaxValue;
            foreach (var s in AllList)
            {
                float d = ((Vector2)s.transform.position - from).sqrMagnitude;
                if (d < bestD) { bestD = d; best = s.transform; }
            }
            if (best == null && !SnowTD.Core.Location.Active && SnowTD.AI.FlowFieldService.Instance != null)
                best = SnowTD.AI.FlowFieldService.Instance.Core;
            return best;
        }
    }
}
```
Проверить по `.asmdef`, что `Economy` видит `Core` и `AI`. Если нет, вынести `NearestDrop` в класс сборки, которая видит все три.

- `PlayerBuilder.Deposit`: вместо `FlowFieldService.Instance.Core` взять `Stockpile.NearestDrop(p)`. Склад 2×2, радиус сдачи `depositRadius` 3 оставить. В подсказке «Рюкзак полон» писать «отнесите добычу на склад», а если склада нет, «постройте склад (B → База)».
- `Ally.Resupply`: строку `Carry.DepositAll` перенести в отдельный `Unload()`. Он срабатывает в 3 клетках от `Stockpile.NearestDrop(pos)`. Патроны и аптечки по-прежнему у ядра.
- `Ally.Gather`: при полном рюкзаке идти к `Stockpile.NearestDrop(pos)`. Если `null`, стоять и раз в 10 с говорить «Некуда нести — нужен склад».
- Префаб `Stockpile`: `Structure` + `Health` (400) + `Stockpile` + `SpriteRenderer` (штабель ящиков под брезентом) + `BoxCollider2D` 2×2 на слое Obstacles. Собрать по образцу генератора в `BuildingContentSetup`.
- Запись `Build_Stockpile`: «Склад», `Base`, Дерево 20, 6 с, 2×2, описание «Сюда отряд сносит добычу».

Тестовая карта не меняется: склада нет, `Location` нет, сдача идёт у костра. Проверка: `GatheringTests` зелёные.

**Контрольная точка:** EditMode + PlayMode зелёные.

---

### Задача 7. Ночная арена (`DefenseZone`) и волны по её краю

**Файлы:**
- Создать: `Assets/_Project/Scripts/Waves/WaveGeometry.cs`
- Тест: `Assets/_Project/Tests/EditMode/WaveGeometryTests.cs`
- Изменить: `Assets/_Project/Scripts/Waves/WaveDirector.cs` (`AnchorFor`, `TryCellNear`, `ApplySpawner`)
- Изменить: `Assets/_Project/Scripts/AI/Zombies/ZombieManager.cs` (публичный `DespawnOutside`)
- Создать: `Assets/_Project/Scripts/World/DefenseZone.cs`

**Шаг 1. Тесты** `WaveGeometryTests`:
```csharp
[Test]
public void Anchor_SitsInsideTheEdgeBandOfTheArea()
{
    var a = new RectInt(-32, -91, 64, 64);
    var n = WaveGeometry.Anchor(a, Compass.North, 0.5f, 1.5f);
    Assert.AreEqual(new Vector2(0f, -28.5f), n);
    var w = WaveGeometry.Anchor(a, Compass.West, 0f, 1.5f);
    Assert.AreEqual(new Vector2(-30.5f, -91f), w);
}

[Test]
public void FrontLength_FollowsTheSideItArrivesOn()
{
    var a = new RectInt(0, 0, 64, 40);
    Assert.AreEqual(64, WaveGeometry.SideLength(a, Compass.North));
    Assert.AreEqual(40, WaveGeometry.SideLength(a, Compass.East));
}
```
`Compass` уже есть в `SnowTD.Waves` (используется в `WaveDirector`).

**Шаг 2. Реализация** `WaveGeometry.cs`:
```csharp
using UnityEngine;

namespace SnowTD.Waves
{
    /// <summary>Where on the edge of the battle area a wave forms (whole map by default, the night arena on journeys).</summary>
    public static class WaveGeometry
    {
        public static Vector2 Anchor(RectInt area, Compass dir, float along01, float band) => dir switch
        {
            Compass.North => new Vector2(area.xMin + along01 * area.width, area.yMax - band),
            Compass.South => new Vector2(area.xMin + along01 * area.width, area.yMin + band),
            Compass.East => new Vector2(area.xMax - band, area.yMin + along01 * area.height),
            _ => new Vector2(area.xMin + band, area.yMin + along01 * area.height),
        };

        public static int SideLength(RectInt area, Compass dir) =>
            dir == Compass.North || dir == Compass.South ? area.width : area.height;
    }
}
```

**Шаг 3. `WaveDirector`:**
- новый метод `RectInt BattleArea()`: `DefenseZone.Current != null && DefenseZone.Current.Active ? DefenseZone.Current.Arena : MapRect()`;
- `MapRect()` из `FlowFieldService`: `var o = service.WorldCellOf(0); new RectInt(o.x, o.y, g.Width, g.Height)`. Сверить, что `WorldCellOf(0)` даёт левый нижний угол;
- `AnchorFor`: `WaveGeometry.Anchor(BattleArea(), dir, along, config.edgeBand * 0.5f)`;
- `TryCellNear`: `spreadAlong = config.frontHalfWidth * WaveGeometry.SideLength(BattleArea(), dir) * 0.5f`. Плюс отбрасывать точки вне `BattleArea()`;
- бюджет ночи: умножить `config.locationMultiplier` на `Location.Instance.Config.hordeMultiplier`, если `Location.Active`.

Тестовая карта: `DefenseZone` нет, область — вся карта, геометрия совпадает со старой. Ждём, что `WavePlannerTests` и `DayNightTests` останутся зелёными.

**Шаг 4. `ZombieManager`:**
```csharp
/// <summary>Removes every active zombie standing outside the area (the night arena closing in).</summary>
public int DespawnOutside(RectInt area)
{
    int n = 0;
    for (int i = _active.Count - 1; i >= 0; i--)
    {
        var z = _active[i];
        if (area.Contains(Vector2Int.FloorToInt(z.transform.position))) continue;
        Despawn(z);
        n++;
    }
    return n;
}
```
Перед вставкой прочитать `Despawn` (`ZombieManager.cs:100`): проверить, что он убирает зомби из `_active` и не вызывает `Killed`.

**Шаг 5. `DefenseZone.cs`** (MonoBehaviour, синглтон `Current`):
- поля: `Active`, `Arena` (`RectInt`), `EdgeKind` (`Fog`/`Blizzard`), событие `Changed`;
- на `PhaseChanged(Night)` при `Location.Active` и `BaseCore.Current != null`:
  - `Arena = BaseArea.Arena(core.Cell, cfg.arenaSize, MapRect())`;
  - `EdgeKind = NightEdge.Pick(day)`, задача 8;
  - `ZombieManager.Instance.DespawnOutside(Arena)`;
  - людей за краем перенести через `BaseArea.ClampInside(..., 1.5f)`: героя (`PlayerController`, его `Rigidbody2D`) и `Ally.All`;
  - `Active = true`;
  - уведомление: «Ночь: метель/туман сомкнулись вокруг лагеря»;
- на `PhaseChanged(Morning)`: `Active = false`;
- `FixedUpdate`, пока `Active`: прижимать `Rigidbody2D.position` героя и союзников к арене с отступом 0.6. Делать это `ClampInside`, только когда точка вне арены, чтобы не дёргать физику.

**Шаг 6.** EditMode зелёный. **Контрольная точка.**

---

### Задача 8. Край арены: туман или метель (`ArenaEdgeView`)

**Файлы:**
- Создать: `Assets/_Project/Scripts/World/NightEdge.cs`
- Тест: `Assets/_Project/Tests/EditMode/NightEdgeTests.cs`
- Создать: `Assets/_Project/Scripts/World/ArenaEdgeView.cs`
- Изменить: `Assets/_Project/Scripts/Core/SortingOrders.cs`, константа `ArenaEdge = Canopy + 18`, ниже дымки метели. Сверить, как там записан `Canopy`.

**Шаг 1. Тест:**
```csharp
[Test]
public void Pick_IsStablePerNight_AndUsesBothLooks()
{
    Assert.AreEqual(NightEdge.Pick(5), NightEdge.Pick(5));
    bool fog = false, snow = false;
    for (int n = 1; n <= 12; n++) { if (NightEdge.Pick(n) == NightEdgeKind.Fog) fog = true; else snow = true; }
    Assert.IsTrue(fog && snow);
}
```

**Шаг 2.** `NightEdge.cs`:
```csharp
namespace SnowTD.World
{
    public enum NightEdgeKind { Fog, Blizzard }

    /// <summary>Which wall closes in around the camp tonight; stable for a given night so saves and tests agree.</summary>
    public static class NightEdge
    {
        public static NightEdgeKind Pick(int night) =>
            new System.Random(night * 7919 + 17).Next(2) == 0 ? NightEdgeKind.Fog : NightEdgeKind.Blizzard;
    }
}
```

**Шаг 3. `ArenaEdgeView`.** Слушает `DefenseZone.Changed`.
- Четыре `SpriteRenderer` по сторонам арены. У каждого спрайт-градиент: прозрачно внутри, непрозрачно через 6 клеток за краем. Дальше сплошной цвет ещё на 60 клеток, чтобы за краем ничего не было видно (камера не ограничена картой).
- Вид:
  - **Fog:** цвет `(0.58, 0.63, 0.70)`, медленный дрейф шумовой текстуры;
  - **Blizzard:** `(0.92, 0.95, 1.0)`, шум быстрее по ветру `(-1.4, -0.9)`, как у `WeatherController`.
- Текстуры (градиент 1×64 и шум Перлина 128×128) генерирует setup. Положить в `Art/Generated/arena_edge_*.png` по образцу `wall_shadow.png` в `HouseContentSetup.BuildWallShadowTile`.
- Утром край плавно гаснет за 2 с.

**Шаг 4.** EditMode зелёный. **Контрольная точка.**

---

### Задача 9. Дневные группы (`DayPackPlanner`, `DayPackSpawner`)

**Файлы:**
- Создать: `Assets/_Project/Scripts/AI/Zombies/DayPackPlanner.cs`
- Тест: `Assets/_Project/Tests/EditMode/DayPackPlannerTests.cs`
- Создать: `Assets/_Project/Scripts/AI/Zombies/DayPackSpawner.cs`
- Изменить: `Assets/_Project/Scripts/Waves/WaveDirector.cs` (поле `dayPacks`, `ApplySpawner`)

**Шаг 1. Тесты:**
```csharp
[Test]
public void GroupSize_IsOneToTen()
{
    var rng = new System.Random(1);
    for (int i = 0; i < 5000; i++) { int s = DayPackPlanner.GroupSize(rng); Assert.GreaterOrEqual(s, 1); Assert.LessOrEqual(s, 10); }
}

[Test]
public void GroupSize_IsMostlySmall()
{
    var rng = new System.Random(2);
    int small = 0;
    for (int i = 0; i < 5000; i++) if (DayPackPlanner.GroupSize(rng) <= 3) small++;
    Assert.Greater(small, 2300);
    Assert.Less(small, 3200);
}

[Test]
public void NextDelay_StaysInRange()
{
    var rng = new System.Random(3);
    for (int i = 0; i < 1000; i++) { float d = DayPackPlanner.NextDelay(rng, 40f, 80f); Assert.GreaterOrEqual(d, 40f); Assert.Less(d, 80f); }
}
```

**Шаг 2.** `DayPackPlanner.cs`:
```csharp
namespace SnowTD.AI
{
    /// <summary>Daytime trouble: small packs of 1–10, mostly 1–3, now and then a bigger one.</summary>
    public static class DayPackPlanner
    {
        public static int GroupSize(System.Random rng)
        {
            int roll = rng.Next(100);
            if (roll < 55) return 1 + rng.Next(3);
            if (roll < 85) return 4 + rng.Next(3);
            return 7 + rng.Next(4);
        }

        public static float NextDelay(System.Random rng, float min, float max) => min + (float)rng.NextDouble() * (max - min);
    }
}
```
Сверка: доля «≤ 3» около 55%, то есть ~2750 из 5000, в коридор 2300–3200 попадает.

**Шаг 3. `DayPackSpawner`:**
- поля: `ZombieDefinition[] types` с весами (обычные зомби, без особых), `cap` = 25, `minDelay` = 40, `maxDelay` = 80, `minDistance` = 22, `maxDistance` = 40, `seed`;
- свойство `Paused`;
- по таймеру, если живых своих меньше `cap`:
  - размер группы `GroupSize`;
  - центр на кольце `minDistance..maxDistance` от героя, на свободной клетке (`!IsBlocked && !IsBreakable`), не внутри `BaseCore.Current?.BuildZone`;
  - члены группы в радиусе 2 от центра.
- Список своих чистить как в `ZombieSpawner.Refill`.
- `WaveDirector`: второе поле `[SerializeField] DayPackSpawner dayPacks;`, в `ApplySpawner` ставить `Paused` и ему.

**Шаг 4.** EditMode зелёный. **Контрольная точка.**

---

### Задача 10. Уход с локации: караван, точка ухода, экран отправления

**Файлы:**
- Создать: `Assets/_Project/Scripts/Economy/CaravanPacker.cs`
- Тест: `Assets/_Project/Tests/EditMode/CaravanPackerTests.cs`
- Создать: `Assets/_Project/Scripts/Core/JourneyState.cs`
- Создать: `Assets/_Project/Scripts/World/LeavePoint.cs`
- Создать: `Assets/_Project/Scripts/UI/DeparturePanel.cs`, `Assets/_Project/UI/Departure.uxml`. Стиль как у `WorldHud.uxml`.
- Создать: `Tools/ArtSource/signpost.svg` (указатель «Северск»)

**Шаг 1. Тесты:**
```csharp
using System.Collections.Generic;
using NUnit.Framework;
using SnowTD.Economy;

namespace SnowTD.Tests
{
    public class CaravanPackerTests
    {
        static Dictionary<ResourceType, int> Stock(params (ResourceType t, int n)[] items)
        {
            var d = new Dictionary<ResourceType, int>();
            foreach (var (t, n) in items) d[t] = n;
            return d;
        }

        [Test]
        public void Capacity_IsPeopleTimesLoad() => Assert.AreEqual(90f, CaravanPacker.Capacity(3, 30f));

        [Test]
        public void Pack_TakesEverything_WhenItFits()
        {
            var taken = CaravanPacker.Pack(Stock((ResourceType.Wood, 10), (ResourceType.Ammo, 100)), 30f);
            Assert.AreEqual(10, taken[ResourceType.Wood]);
            Assert.AreEqual(100, taken[ResourceType.Ammo]);
        }

        [Test]
        public void Pack_FillsByPriority_MedicineBeforeWood()
        {
            var taken = CaravanPacker.Pack(Stock((ResourceType.Wood, 50), (ResourceType.Medicine, 10)), 20f);
            Assert.AreEqual(10, taken[ResourceType.Medicine]); // 5 weight
            Assert.AreEqual(15, taken[ResourceType.Wood]);     // the remaining 15
        }

        [Test]
        public void Pack_NeverExceedsCapacity()
        {
            var taken = CaravanPacker.Pack(Stock((ResourceType.Scrap, 999), (ResourceType.Food, 999), (ResourceType.Ammo, 9999)), 60f);
            float w = 0f;
            foreach (var kv in taken) w += kv.Value * Carry.UnitWeight(kv.Key);
            Assert.LessOrEqual(w, 60f + 1e-3f);
        }
    }
}
```

**Шаг 2.** `CaravanPacker.cs`:
```csharp
using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.Economy
{
    /// <summary>What the squad takes on the road: everyone carries a share, the most precious goods are packed first.</summary>
    public static class CaravanPacker
    {
        public static readonly ResourceType[] Priority =
        {
            ResourceType.Medicine, ResourceType.Ammo, ResourceType.Food, ResourceType.Fuel,
            ResourceType.Components, ResourceType.Powder, ResourceType.Scrap, ResourceType.Wood,
        };

        public static float Capacity(int people, float loadPerPerson) => Mathf.Max(0, people) * loadPerPerson;

        public static Dictionary<ResourceType, int> Pack(IReadOnlyDictionary<ResourceType, int> stock, float capacity)
        {
            var taken = new Dictionary<ResourceType, int>();
            float room = capacity;
            foreach (var t in Priority)
            {
                if (!stock.TryGetValue(t, out int have) || have <= 0) continue;
                int fit = Mathf.Min(have, Mathf.FloorToInt(room / Carry.UnitWeight(t) + 1e-4f));
                if (fit <= 0) continue;
                taken[t] = fit;
                room -= fit * Carry.UnitWeight(t);
            }
            return taken;
        }
    }
}
```
Сверка с тестом приоритета: медикаменты 10 × 0.5 = 5, остаётся 15 → дерево 15.

**Шаг 3.** `JourneyState.cs`: статический класс.
- `Survivors` (`List<string>` с именами из `AllyDefinition`);
- `Cargo` (`Dictionary<ResourceType,int>`);
- `LocationsCleared` (`int`);
- `Record(...)`, `Reset()`. Сбрасывать при старте из главного меню (`MainMenuController`).

**Шаг 4.** `LeavePoint : Interactable` (reach 2):
- `Prompt`: если `!Location.Instance.CanLeave`, то «Дорога на Северск — уйти можно после {min}-й ночи (пережито {n})», иначе «[F] Отправиться: {nextStop}»;
- `Interact`: если можно, открыть `DeparturePanel`.

**Шаг 5. `DeparturePanel`.** Ставит игру на паузу через `InputFocus`, как пауза-меню (`PauseMenuController`). Показывает:
- людей: героя и живых постоянных союзников (`Ally.All`, `!IsTemporary`, не лежащих);
- вместимость `CaravanPacker.Capacity(people, cfg.caravanLoadPerPerson)`;
- что берём (`Pack` от содержимого склада) и что остаётся.

Кнопки:
- «Отправиться»: `JourneyState.Record`, затем `GameSession.Instance.End(SessionResult.Victory, $"Отряд ушёл: {nextStop}. Взяли: {список}")`;
- «Остаться».

Чтобы получить словарь из банка, сверить API `ResourceBank` (`Get(ResourceType)`) в `Economy/Resources.cs`.

**Шаг 6.** EditMode зелёный. **Контрольная точка.**

---

### Задача 11. Сборка сцены «Лесной хутор» под этап 9

**Файлы:**
- Изменить: `Assets/_Project/Scripts/Editor/ProjectSetup.cs`: `WorldSpec` (:382-394), `BuildForestScene` (:411), `BuildWorldScene` (:434-531), `BuildHorde` (:576-594), проверка ядра (:135), союзники (:528)
- Изменить: `Assets/_Project/Scripts/Editor/DayNightContentSetup.cs:134-176`
- Изменить: `Assets/_Project/Scripts/Editor/AlliesContentSetup.cs:187-191`
- Изменить: `Assets/_Project/Scripts/Editor/ForestMapLayout.cs` (лагерь, точка ухода)
- Изменить: `Assets/_Project/Scripts/Editor/BuildingContentSetup.cs:550-553` (стартовый запас)

Шаги:
1. В `WorldSpec` добавить `public LocationConfig Location;` (null на тестовой карте) и `public Vector2 LeavePoint;`.
2. `BuildHorde`: если `spec.Location != null`, ядро не ставить. Вместо `ZombieSpawner` создать `DayPackSpawner` с обычными типами зомби.
3. Проверку `ProjectSetup.cs:135` («No base core on the test map») оставить только для тестовой карты.
4. `AlliesContentSetup.BuildScene`: центр появления — игрок, если ядра нет.
5. `DayNightContentSetup:134-176`: `core` может быть null. Тогда `coreHealth`/`respawnPoint` не задавать, `GameSession` и `WaveDirector` найдут ядро во время игры (задача 4). Для Forest завести отдельный `DayNightConfig_Forest.asset` с `daysPerLocation = 0` (копия общего), чтобы тестовая карта сохранила свои 3 дня.
6. В сцену Forest добавить объекты: `Location` (с `LocationConfig_Forest.asset`), `DefenseZone`, `ArenaEdgeView`, `BuildZoneView`, `LeavePoint` с указателем, `DeparturePanel` (`UIDocument`).
7. `LocationConfig_Forest`: `startingCargo` Дерево 60, Металл 20, Топливо 10, Компон. 5, Патроны 200, Медиц. 3, Еда 8. Этого хватает на костёр (10), склад (20) и стены. У `BaseStorage` на Forest `startingStock` пустой.
8. `ForestMapLayout`:
   - убрать расчистку лагеря и `CorePosition` для Forest. Старт оставить у южного въезда (`PlayerSpawn`), расчистку сделать 7×7 вокруг игрока, чтобы был пятачок у дороги;
   - `LeavePoint = (77.5, RoadY(77) + 0.5)`, восточный конец дороги;
   - обновить doc-комментарий класса (там «a camp with a campfire»).
9. `DevScreenshot` для Forest (`DevScreenshot.cs:92-120`): перед снимком деревни программно основать лагерь у въезда. Для этого выставить `ConstructionSite` и сразу вызвать `Complete()`, сверив, что метод публичный, или поставить префаб ядра. Добавить снимок `forest_night_arena.png`: `SkipPhase` до ночи, камера на 40×40 клеток вокруг костра.
10. Прогнать setup в фоне, в логе не должно быть ошибок.

**Контрольная точка.**

---

### Задача 12. Лор и тексты

- `Location.Start`: уведомления
  - «Лесной хутор. Найдите место для лагеря и разведите костёр (B → База → Костёр-штаб)»;
  - «Орды ходят только ночью — все тянутся на север, к Северску. Нам туда же».
- Вечернее уведомление `WaveDirector` (Evening) на локации пути: «До темноты N секунд — орда пойдёт мимо лагеря к Северску, держитесь у костра».
- Главное меню (`UI/MainMenu.uxml`): подпись к «Лесной хутор» — «Начало пути к Северску: разбейте лагерь, переживите три ночи, идите дальше».

---

### Задача 13. PlayMode-тесты этапа

**Файлы:**
- Создать: `Assets/_Project/Tests/PlayMode/OutpostTests.cs`
- Изменить: `Assets/_Project/Tests/PlayMode/ForestSceneTests.cs`

В `ForestSceneTests` больше нет ядра на старте:
- заменить проверку `core` на `Assert.IsNull(BaseCore.Current)` и `Assert.IsTrue(DayNightController.Instance.Paused)`;
- игрок у южного въезда;
- «дорога ведёт в деревню» проверять полем от точки старта игрока, а не от ядра.

`OutpostTests` (сцена Forest). Вспомогательный метод `FoundCamp(Vector2 at)` ставит префаб ядра через тот же путь, что `ConstructionSite.Complete`, и ждёт кадр. Тесты:
1. `Forest_StartsWithoutCamp_ClockStopped`: ядра нет, `Paused`, день 1, утро стоит после `yield return new WaitForSeconds(1)`.
2. `FoundingCamp_StartsClock_AndRegistersCore`: `FoundCamp(player + (2,0))` → `BaseCore.Current != null`, `!Paused`, `FlowFieldService.Instance.Core == core.transform`.
3. `Placement_RespectsBuildZone`: стена в 3 клетках от костра — можно; в 6 — «вне зоны базы»; после `TryUpgrade` (добавить в банк ресурсы) в 6 клеток — можно.
4. `CampCore_OnlyOnce`: `CanPlace(Build_CampCore)` после основания → false, причина «лагерь уже разбит».
5. `Backpack_UnloadsAtStockpile_NotAtFire`: героя с рюкзаком (Дерево 5) поставить у костра — банк не растёт. Поставить у склада — вырос на 5.
6. `Night_ClosesArenaAroundCamp`: основать лагерь. `SkipPhase` до ночи. `DefenseZone.Current.Active`, арена 64×64 содержит клетку костра. Героя поставить за краем, после `WaitForFixedUpdate` он внутри. Зомби, выставленный за краем до ночи, исчез.
7. `Night_WavesSpawnInsideArena`: ночью `WaveDirector.Instance.BeginNight(1, false)`, подождать до прихода первой волны (`config.warningSeconds` ускорить через `Time.timeScale` или пропустить через публичное поле). Все `ZombieManager.Instance.Active` внутри арены.
8. `Leaving_LockedUntilThirdNight_ThenEndsInVictory`: `LeavePoint.Prompt` содержит «после 3-й ночи». Трижды прогнать ночь `SkipPhase` до утра. `CanLeave`. Вызвать отправление из `DeparturePanel` (публичный метод `Depart()`). `GameSession.Instance.Result == Victory`, `JourneyState.Survivors.Count == 3`.
9. `DayPacks_ComeInGroupsOfOneToTen`: таймер `DayPackSpawner` через публичный метод `SpawnNow()`. Новых зомби от 1 до 10, все в 22–40 клетках от героя.

Время на тест: Forest грузится ~2 с. При необходимости `[Timeout(120000)]`.

**Контрольная точка:** PlayMode зелёный целиком (было 63 + 1 skipped). Количество и падения записать.

---

### Задача 14. Проверка и документация

1. Скилл `verification-before-completion`: прогнать setup, EditMode, PlayMode, билд (`-executeMethod SnowTD.EditorTools.BuildTool.BuildWindows`, в логе `[BuildTool] Succeeded`), скриншоты (`Builds/Windows/SnowTD.exe -snowtd-shots C:\snowtd_shots`).
2. Посмотреть `forest_village.png`, `forest_house.png`, `forest_night_arena.png`. Показать пользователю. Если край арены или зона стройки читаются плохо, спросить, не переделывать молча.
3. DESIGN_NOTES.md: раздел «Этап 9 — реализация» — классы, порядки отрисовки, допущения из начала плана с пометкой, какие пользователь подтвердил.
4. CHANGELOG.md: запись «Этап 9 — опорный пункт и переход (дата)» с разделами «Добавлено», «Изменено», «Тесты», «Как проверить», «Ограничения» (нет следующей локации, возврата, машины).
5. Предложить коммит. Сам не коммитить.

---

## Риски

- **Сборки (`.asmdef`)**: новые зависимости AI → Building/Economy/Core могут дать цикл. Проверить первым делом в задаче 4.
- **Тестовая карта:** любые новые проверки обязаны выключаться без `Location`. Ловушка — `BuildPlacement`, `Stockpile.NearestDrop`, `WaveDirector.BattleArea`.
- **`ConstructionSite.Complete`** может быть private. Для тестов нужен публичный путь поставить костёр (метод `ConstructionSite.CompleteNow()` или фабрика в `BaseCore`).
- **Союзники без ядра:** `Ally.Movement` уже проверяет `core != null` (`Ally.cs:488-498`), но приказ «Держаться у костра» до основания лагеря надо проверить руками.
- **Скорость setup:** Forest пересобирается около 6 минут. Editor-правки копить и прогонять setup реже.
