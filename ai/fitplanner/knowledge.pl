% knowledge.pl
% База знаний предметной области "Планирование тренировок" (вариант 5).
% Содержит только ФАКТЫ: понятия предметной области и их свойства.
% Правила логического вывода находятся в файле inference.pl.
:- encoding(utf8).

% Факты об упражнениях сгруппированы по мышечным группам
:- discontiguous exercise/5, requires/2, stress/3.

% Уровни подготовки
% level(Id, Название, Ранг, МаксимальнаяСложностьУпражнения)
% Сложность упражнения оценивается по шкале 1..3.
level(beginner,     'Новичок',     1, 2).
level(intermediate, 'Средний',     2, 3).
level(advanced,     'Продвинутый', 3, 3).

% Максимальное число упражнений в одной тренировке для уровня
max_exercises(beginner,     4).
max_exercises(intermediate, 5).
max_exercises(advanced,     6).

% Поправка к числу подходов в зависимости от уровня
level_sets(beginner,     -1).
level_sets(intermediate,  0).
level_sets(advanced,      0).

% Цели тренировок и схемы нагрузки
% goal(Id, Название)
% scheme(Цель, Подходы, ПовторыМин, ПовторыМакс, ОтдыхСек)
goal(strength,    'Развитие силы').
goal(hypertrophy, 'Набор мышечной массы').
goal(fat_loss,    'Снижение веса').
goal(endurance,   'Общая выносливость').

scheme(strength,    5,  3,  6, 180).
scheme(hypertrophy, 4,  8, 12,  90).
scheme(fat_loss,    3, 12, 15,  45).
scheme(endurance,   3, 15, 20,  30).

% Мышечные группы: иерархия "часть - целое"
% body_part(Id, Название)
% part_of(Часть, Целое)
% main_group(Id) - основные группы из задания (+ плечи, см. записку)
body_part(whole_body,  'Всё тело').
body_part(upper_body,  'Верх тела').
body_part(lower_body,  'Низ тела').
body_part(chest,       'Грудные').
body_part(back,        'Спина').
body_part(shoulders,   'Плечи').
body_part(arms,        'Руки').
body_part(legs,        'Ноги').
body_part(core,        'Пресс (кор)').
body_part(pecs,        'Большая грудная мышца').
body_part(upper_chest, 'Верх груди').
body_part(lats,        'Широчайшие').
body_part(mid_back,    'Середина спины').
body_part(lower_back,  'Разгибатели спины').
body_part(front_delts, 'Передние дельты').
body_part(side_delts,  'Средние дельты').
body_part(rear_delts,  'Задние дельты').
body_part(biceps,      'Бицепс').
body_part(triceps,     'Трицепс').
body_part(forearms,    'Предплечья').
body_part(quads,       'Квадрицепс').
body_part(hamstrings,  'Бицепс бедра').
body_part(glutes,      'Ягодичные').
body_part(calves,      'Икроножные').
body_part(abs,         'Прямая мышца живота').
body_part(obliques,    'Косые мышцы живота').

part_of(upper_body, whole_body).
part_of(lower_body, whole_body).
part_of(core,       whole_body).
part_of(chest,      upper_body).
part_of(back,       upper_body).
part_of(shoulders,  upper_body).
part_of(arms,       upper_body).
part_of(legs,       lower_body).
part_of(pecs,        chest).
part_of(upper_chest, chest).
part_of(lats,        back).
part_of(mid_back,    back).
part_of(lower_back,  back).
part_of(front_delts, shoulders).
part_of(side_delts,  shoulders).
part_of(rear_delts,  shoulders).
part_of(biceps,      arms).
part_of(triceps,     arms).
part_of(forearms,    arms).
part_of(quads,       legs).
part_of(hamstrings,  legs).
part_of(glutes,      legs).
part_of(calves,      legs).
part_of(abs,         core).
part_of(obliques,    core).

main_group(chest).
main_group(back).
main_group(shoulders).
main_group(arms).
main_group(legs).
main_group(core).

% Инвентарь
% equipment(Id, Название)
equipment(barbell,    'Штанга').
equipment(dumbbells,  'Гантели').
equipment(machine,    'Тренажёры (блоки)').
equipment(bands,      'Резиновые петли (резина)').
equipment(pullup_bar, 'Турник / брусья').
equipment(bench,      'Скамья').

% Суставы (локализация травм)
% joint(Id, Название)
% Степень травмы: mild (лёгкая) или severe (серьёзная).
joint(knee,     'Колено').
joint(shoulder, 'Плечевой сустав').
joint(spine,    'Поясничный отдел позвоночника').
joint(wrist,    'Запястье').
joint(elbow,    'Локоть').

severity(mild,   'лёгкая').
severity(severe, 'серьёзная').

stress_level(low,    'низкая').
stress_level(medium, 'умеренная').
stress_level(high,   'высокая').

% Упражнения
% exercise(Id, Название, ОсновнаяМышца, Механика, Сложность)
%   Механика: compound (базовое, многосуставное) / isolation (изолирующее)
% requires(Id, СписокИнвентаря)   [] - собственный вес
% stress(Id, Сустав, Нагрузка)     нагрузка на сустав: low/medium/high
% technique(Id, КраткаяТехника)
% timed(Id) - упражнение выполняется на время, а не на повторы

% Ноги
exercise(squat,            'Приседания со штангой',         quads,      compound,  2).
exercise(goblet_squat,     'Гоблет-присед с гантелью',      quads,      compound,  1).
exercise(bodyweight_squat, 'Приседания без веса',           quads,      compound,  1).
exercise(leg_press,        'Жим ногами в тренажёре',        quads,      compound,  1).
exercise(lunges,           'Выпады с гантелями',            quads,      compound,  2).
exercise(deadlift,         'Становая тяга',                 glutes,     compound,  2).
exercise(romanian_dl,      'Румынская тяга с гантелями',    hamstrings, compound,  2).
exercise(glute_bridge,     'Ягодичный мост',                glutes,     compound,  1).
exercise(leg_curl,         'Сгибание ног в тренажёре',      hamstrings, isolation, 1).
exercise(band_abduction,   'Отведение ног с резиной',       glutes,     isolation, 1).
exercise(calf_raise,       'Подъёмы на носки',              calves,     isolation, 1).
exercise(single_leg_bridge,'Ягодичный мост на одной ноге',  glutes,     compound,  2).
exercise(slider_curl,      'Сгибание ног лёжа со скольжением (на полотенце)', hamstrings, isolation, 2).

requires(squat,            [barbell]).
requires(goblet_squat,     [dumbbells]).
requires(bodyweight_squat, []).
requires(leg_press,        [machine]).
requires(lunges,           [dumbbells]).
requires(deadlift,         [barbell]).
requires(romanian_dl,      [dumbbells]).
requires(glute_bridge,     []).
requires(leg_curl,         [machine]).
requires(band_abduction,   [bands]).
requires(calf_raise,       []).
requires(single_leg_bridge,[]).
requires(slider_curl,      []).

stress(squat,            knee,  high).
stress(squat,            spine, medium).
stress(goblet_squat,     knee,  medium).
stress(bodyweight_squat, knee,  low).
stress(leg_press,        knee,  medium).
stress(lunges,           knee,  high).
stress(deadlift,         spine, high).
stress(deadlift,         knee,  low).
stress(romanian_dl,      spine, medium).
stress(glute_bridge,     spine, low).
stress(leg_curl,         knee,  low).
stress(single_leg_bridge, spine, low).
stress(slider_curl,      knee,  medium).

% Грудные
exercise(bench_press,      'Жим штанги лёжа',                  pecs,        compound,  2).
exercise(db_bench,         'Жим гантелей лёжа',                pecs,        compound,  1).
exercise(incline_db_press, 'Жим гантелей на наклонной скамье', upper_chest, compound,  2).
exercise(pushups,          'Отжимания от пола',                pecs,        compound,  1).
exercise(chest_fly,        'Сведение рук в тренажёре',         pecs,        isolation, 1).
exercise(dips,             'Отжимания на брусьях',             pecs,        compound,  3).
exercise(band_chest_press, 'Жим резины от груди',              pecs,        compound,  1).
exercise(incline_pushups,  'Отжимания от опоры (наклонные)',   pecs,        compound,  1).

requires(bench_press,      [barbell, bench]).
requires(db_bench,         [dumbbells, bench]).
requires(incline_db_press, [dumbbells, bench]).
requires(pushups,          []).
requires(chest_fly,        [machine]).
requires(dips,             [pullup_bar]).
requires(band_chest_press, [bands]).
requires(incline_pushups,  []).

stress(bench_press,      shoulder, high).
stress(bench_press,      wrist,    medium).
stress(db_bench,         shoulder, medium).
stress(incline_db_press, shoulder, medium).
stress(pushups,          wrist,    medium).
stress(pushups,          shoulder, low).
stress(chest_fly,        shoulder, low).
stress(dips,             shoulder, high).
stress(dips,             elbow,    medium).
stress(band_chest_press, shoulder, low).
stress(incline_pushups,  wrist,    low).

% Спина
exercise(pullups,          'Подтягивания',                     lats,       compound,  3).
exercise(lat_pulldown,     'Тяга верхнего блока',              lats,       compound,  1).
exercise(barbell_row,      'Тяга штанги в наклоне',            mid_back,   compound,  2).
exercise(db_row,           'Тяга гантели одной рукой',         mid_back,   compound,  1).
exercise(band_row,         'Тяга резины к поясу',              mid_back,   compound,  1).
exercise(cable_row,        'Горизонтальная тяга в тренажёре',  mid_back,   compound,  1).
exercise(inverted_row,     'Австралийские подтягивания',       lats,       compound,  1).
exercise(superman,         'Гиперэкстензия на полу («супермен»)', lower_back, isolation, 1).
exercise(ytw_raises,       'Подъёмы рук Y-T-W лёжа на животе', mid_back,   isolation, 1).

requires(pullups,      [pullup_bar]).
requires(lat_pulldown, [machine]).
requires(barbell_row,  [barbell]).
requires(db_row,       [dumbbells, bench]).
requires(band_row,     [bands]).
requires(cable_row,    [machine]).
requires(inverted_row, [pullup_bar]).
requires(superman,     []).
requires(ytw_raises,   []).

stress(pullups,      shoulder, medium).
stress(pullups,      elbow,    medium).
stress(lat_pulldown, shoulder, low).
stress(barbell_row,  spine,    high).
stress(db_row,       spine,    low).
stress(cable_row,    spine,    low).
stress(inverted_row, shoulder, low).
stress(superman,     spine,    medium).
stress(ytw_raises,   shoulder, low).

% Плечи
exercise(ohp,              'Жим штанги стоя',            front_delts, compound,  2).
exercise(db_press,         'Жим гантелей сидя',          front_delts, compound,  2).
exercise(lateral_raise,    'Махи гантелями в стороны',   side_delts,  isolation, 1).
exercise(face_pull,        'Тяга резины к лицу',         rear_delts,  isolation, 1).
exercise(pike_pushups,     'Отжимания «пайком»',         front_delts, compound,  2).
exercise(rear_delt_fly,    'Разведение гантелей в наклоне', rear_delts, isolation, 1).

requires(ohp,           [barbell]).
requires(db_press,      [dumbbells, bench]).
requires(lateral_raise, [dumbbells]).
requires(face_pull,     [bands]).
requires(pike_pushups,  []).
requires(rear_delt_fly, [dumbbells]).

stress(ohp,           shoulder, high).
stress(ohp,           spine,    medium).
stress(db_press,      shoulder, high).
stress(lateral_raise, shoulder, medium).
stress(face_pull,     shoulder, low).
stress(pike_pushups,  shoulder, high).
stress(pike_pushups,  wrist,    medium).
stress(rear_delt_fly, spine,    low).

% Руки
exercise(barbell_curl,     'Подъём штанги на бицепс',      biceps,   isolation, 1).
exercise(db_curl,          'Сгибания рук с гантелями',     biceps,   isolation, 1).
exercise(hammer_curl,      'Молотки с гантелями',          forearms, isolation, 1).
exercise(band_curl,        'Сгибания рук с резиной',       biceps,   isolation, 1).
exercise(triceps_pushdown, 'Разгибания рук на блоке',      triceps,  isolation, 1).
exercise(french_press,     'Французский жим с гантелью',   triceps,  isolation, 2).
exercise(diamond_pushups,  'Отжимания узким хватом',       triceps,  compound,  2).
exercise(band_extension,   'Разгибания рук с резиной',     triceps,  isolation, 1).

requires(barbell_curl,     [barbell]).
requires(db_curl,          [dumbbells]).
requires(hammer_curl,      [dumbbells]).
requires(band_curl,        [bands]).
requires(triceps_pushdown, [machine]).
requires(french_press,     [dumbbells, bench]).
requires(diamond_pushups,  []).
requires(band_extension,   [bands]).

stress(barbell_curl,     elbow, medium).
stress(barbell_curl,     wrist, medium).
stress(db_curl,          elbow, low).
stress(hammer_curl,      elbow, low).
stress(triceps_pushdown, elbow, low).
stress(french_press,     elbow, high).
stress(diamond_pushups,  wrist, high).
stress(diamond_pushups,  elbow, medium).

% Пресс (кор)
exercise(plank,         'Планка',                 abs,      isolation, 1).
exercise(crunches,      'Скручивания',            abs,      isolation, 1).
exercise(dead_bug,      'Мёртвый жук',            abs,      isolation, 1).
exercise(leg_raises,    'Подъём ног в висе',      abs,      isolation, 3).
exercise(russian_twist, 'Русские скручивания',    obliques, isolation, 2).
exercise(side_plank,    'Боковая планка',         obliques, isolation, 1).

requires(plank,         []).
requires(crunches,      []).
requires(dead_bug,      []).
requires(leg_raises,    [pullup_bar]).
requires(russian_twist, []).
requires(side_plank,    []).

stress(plank,         spine,    low).
stress(plank,         shoulder, low).
stress(leg_raises,    spine,    medium).
stress(leg_raises,    shoulder, low).
stress(russian_twist, spine,    medium).
stress(side_plank,    shoulder, low).

timed(plank).
timed(side_plank).

% Краткая техника выполнения
technique(squat,            'Штанга на трапециях, спина прямая, присед до параллели бедра с полом, колени по линии носков').
technique(goblet_squat,     'Гантель у груди, локти внутрь, присед с прямой спиной, пятки не отрываются').
technique(bodyweight_squat, 'Руки перед собой, таз назад, присед до параллели, вес на пятках').
technique(leg_press,        'Стопы на ширине плеч, опускать платформу до угла 90 градусов, колени не сводить').
technique(lunges,           'Шаг вперёд, оба колена под 90 градусов, корпус вертикально').
technique(deadlift,         'Гриф у голеней, спина нейтральная, подъём за счёт ног и таза, гриф скользит по ногам').
technique(romanian_dl,      'Колени слегка согнуты, наклон с отведением таза назад до растяжения бицепса бедра').
technique(glute_bridge,     'Лёжа на спине, стопы у таза, подъём таза до прямой линии, пауза вверху').
technique(leg_curl,         'Валик над пятками, сгибание ног без отрыва таза, медленное опускание').
technique(band_abduction,   'Резина над коленями, отведение ноги в сторону без наклона корпуса').
technique(single_leg_bridge, 'Одна нога на полу, вторая вытянута, подъём таза за счёт ягодицы опорной ноги').
technique(slider_curl,      'Лёжа на спине, пятки на полотенце, подъём таза и подтягивание пяток к ягодицам').
technique(incline_pushups,  'Руки на опоре (скамья, стол), тело прямое, грудь к краю опоры').
technique(ytw_raises,       'Лёжа на животе, подъём прямых рук буквами Y, T и W со сведением лопаток').
technique(calf_raise,      'Подъём на носки на возвышении, пауза вверху, полная амплитуда').
technique(bench_press,      'Лопатки сведены, гриф опускать к низу груди, локти под 45 градусов к корпусу').
technique(db_bench,         'Гантели над грудью, опускание до уровня груди, локти под 45 градусов').
technique(incline_db_press, 'Скамья 30-45 градусов, жим гантелей вверх над верхом груди').
technique(pushups,          'Тело прямое, руки чуть шире плеч, грудь почти касается пола').
technique(chest_fly,        'Руки слегка согнуты в локтях, сведение перед собой по дуге').
technique(dips,             'Корпус слегка наклонён вперёд, опускание до 90 градусов в локтях').
technique(band_chest_press, 'Резина за спиной, жим вперёд от груди до выпрямления рук').
technique(pullups,          'Хват шире плеч, подтягивание до подбородка над перекладиной без рывков').
technique(lat_pulldown,     'Тяга рукояти к верху груди, лопатки сводятся и опускаются').
technique(barbell_row,      'Наклон около 45 градусов, спина прямая, тяга грифа к поясу').
technique(db_row,           'Опора коленом и рукой на скамью, тяга гантели к поясу локтем назад').
technique(band_row,         'Резина закреплена перед собой, тяга к поясу со сведением лопаток').
technique(cable_row,        'Спина прямая, тяга рукояти к животу, лопатки сводятся').
technique(inverted_row,     'Под низкой перекладиной, тело прямое, подтягивание грудью к перекладине').
technique(superman,         'Лёжа на животе, одновременный подъём рук и ног, пауза 2 секунды').
technique(ohp,              'Стоя, пресс напряжён, жим грифа от груди над головой без прогиба в пояснице').
technique(db_press,         'Сидя со спинкой, жим гантелей от плеч вверх до почти полного выпрямления').
technique(lateral_raise,    'Подъём гантелей через стороны до уровня плеч, локти чуть согнуты').
technique(face_pull,        'Тяга резины к лицу с разведением локтей в стороны').
technique(pike_pushups,     'Таз поднят вверх, опускание головы к полу между рук').
technique(rear_delt_fly,    'Наклон корпуса, разведение гантелей в стороны до уровня плеч').
technique(barbell_curl,     'Локти прижаты к корпусу, подъём штанги без раскачки').
technique(db_curl,          'Попеременное сгибание рук с супинацией кисти').
technique(hammer_curl,      'Нейтральный хват, сгибание рук без раскачки').
technique(band_curl,        'Стоя на резине, сгибание рук, локти неподвижны').
technique(triceps_pushdown, 'Локти прижаты, разгибание рук вниз до полного выпрямления').
technique(french_press,     'Лёжа, гантель за голову за счёт сгибания в локтях, плечи неподвижны').
technique(diamond_pushups,  'Кисти вместе под грудью, локти вдоль корпуса').
technique(band_extension,   'Резина закреплена сверху, разгибание рук вниз').
technique(plank,            'Упор на предплечья, тело прямое, пресс и ягодицы напряжены').
technique(crunches,         'Лёжа, подъём лопаток от пола за счёт пресса, поясница прижата').
technique(dead_bug,         'Лёжа на спине, попеременное опускание противоположных руки и ноги').
technique(leg_raises,       'В висе на турнике подъём прямых или согнутых ног без раскачки').
technique(russian_twist,    'Сидя с наклоном назад, повороты корпуса в стороны').
technique(side_plank,       'Упор на предплечье боком, тело в одну линию').

% Структура тренировки: разминка и заминка
% warmup_item(Тип, Описание, Минуты)       Тип: general
% warmup_specific(Область, Описание, Минуты)
% stretch(ОсновнаяГруппа, Описание, Секунды)
warmup_item(general, 'Суставная разминка: шея, плечи, локти, таз, колени, голеностоп', 5).
warmup_item(general, 'Лёгкое кардио: ходьба, велотренажёр или скакалка', 5).

warmup_specific(upper_body, 'Вращения руками, отжимания от стены, «лопаточные» сведения 2x15', 3).
warmup_specific(lower_body, 'Приседания без веса, выпады на месте, ягодичный мост 2x15', 3).

stretch(chest,     'Растяжка грудных в дверном проёме', 30).
stretch(back,      'Поза ребёнка (растяжка спины)', 30).
stretch(shoulders, 'Перекрёстная растяжка плеча', 30).
stretch(arms,      'Растяжка трицепса за головой', 30).
stretch(legs,      'Растяжка квадрицепса стоя и наклон к прямым ногам', 40).
stretch(core,      'Поза кобры (растяжка пресса)', 30).

cardio_finish('Кардио 15-20 минут в умеренном темпе (пульс 60-70% от максимального)').

% Сплиты (схемы распределения нагрузки по дням)
% split(Id, Название)
% split_rotation(Сплит, ПорядокТиповДней)
% day_type(ТипДня, Название, Слоты)
%   Слот Группа-N: N-е по приоритету подходящее упражнение на группу
% day_fixed(ТипДня, Название, СписокУпражнений) - фиксированная программа
split(full_body,   'Full Body (всё тело за тренировку)').
split(upper_lower, 'Верх / Низ (Upper / Lower)').
split(ppl,         'Жим / Тяга / Ноги (Push / Pull / Legs)').
split(strong5x5,   'Силовая программа 5x5 (по типу StrongLifts)').

split_rotation(full_body,   [fb_a, fb_b]).
split_rotation(upper_lower, [upper_a, lower_a, upper_b, lower_b]).
split_rotation(ppl,         [push, pull, legs_day]).
split_rotation(strong5x5,   [sl_a, sl_b]).

day_type(fb_a,     'Всё тело A', [legs-1, chest-1, back-1, shoulders-1, core-1, arms-1]).
day_type(fb_b,     'Всё тело B', [legs-2, back-2, chest-2, shoulders-2, core-2, hamstrings-1]).
day_type(upper_a,  'Верх A',     [chest-1, back-1, shoulders-1, back-2, biceps-1, triceps-1]).
day_type(lower_a,  'Низ A',      [legs-1, hamstrings-1, glutes-1, calves-1, core-1, core-2]).
day_type(upper_b,  'Верх B',     [chest-2, back-2, shoulders-2, chest-3, triceps-2, biceps-2]).
day_type(lower_b,  'Низ B',      [legs-2, hamstrings-2, quads-2, glutes-2, core-3, calves-1]).
day_type(push,     'Жим (Push)', [chest-1, front_delts-1, chest-2, side_delts-1, triceps-1, triceps-2]).
day_type(pull,     'Тяга (Pull)',[back-1, back-2, rear_delts-1, biceps-1, biceps-2, lower_back-1]).
day_type(legs_day, 'Ноги (Legs)',[quads-1, hamstrings-1, glutes-1, quads-2, calves-1, core-1]).

day_fixed(sl_a, 'Тренировка A (5x5)', [squat, bench_press, barbell_row]).
day_fixed(sl_b, 'Тренировка B (5x5)', [squat, ohp, deadlift]).

% Расписание недели
% weekday(Id, Название, НомерДня)
% schedule(ЧислоДней, СписокДнейНедели)
weekday(mon, 'Понедельник', 1).
weekday(tue, 'Вторник',     2).
weekday(wed, 'Среда',       3).
weekday(thu, 'Четверг',     4).
weekday(fri, 'Пятница',     5).
weekday(sat, 'Суббота',     6).
weekday(sun, 'Воскресенье', 7).

schedule(1, [wed]).
schedule(2, [mon, thu]).
schedule(3, [mon, wed, fri]).
schedule(4, [mon, tue, thu, fri]).
schedule(5, [mon, tue, wed, fri, sat]).
schedule(6, [mon, tue, wed, thu, fri, sat]).
