% inference.pl
% Механизмы логического вывода системы планирования тренировок:
%   - рабочая память (данные пользователя);
%   - рекурсивные правила (иерархия мышц, периодизация нагрузки);
%   - обратный вывод: пригодность упражнения;
%   - прямой вывод: продукционные правила с разрешением конфликтов
%     по приоритету (порядку правил);
%   - построение недельной программы;
%   - модуль объяснений.
:- encoding(utf8).
:- ensure_loaded(knowledge).

:- dynamic user/1, derived/1, fired/3.

% Рабочая память
% user(Факт)    - исходные данные пользователя:
%                 level(L) или self_level(L) (+ ml_level(L, Уверенность)),
%                 goal(G), days(D), age(A), has(Инвентарь),
%                 injury(Сустав, Степень)
% derived(Факт) - факты, выведенные продукционными правилами
% fired(Правило, Заключение, Пояснение) - журнал сработавших правил
reset_user :-
    retractall(user(_)),
    retractall(derived(_)),
    retractall(fired(_, _, _)).

set_user(Fact) :- assertz(user(Fact)).

holds(F) :- user(F).
holds(F) :- derived(F).

% belongs_to(X, Y): X входит в Y (рефлексивно-транзитивное замыкание part_of)
belongs_to(X, X).
belongs_to(X, Y) :-
    part_of(X, Z),
    belongs_to(Z, Y).

% targets(Упражнение, Группа): упражнение прорабатывает группу на любом уровне иерархии
targets(E, Group) :-
    exercise(E, _, Muscle, _, _),
    belongs_to(Muscle, Group).

% Периодизация: коэффициент рабочего веса на неделе W.
% Недели 1-3 мезоцикла: +5% в неделю; 4-я неделя: разгрузка (-30%);
% после разгрузки возврат к прежнему уровню +2.5%.
progression(1, 1.0) :- !.
progression(W, K) :-
    W > 1,
    W1 is W - 1,
    progression(W1, K1),
    (   deload_week(W)  -> K is K1 * 0.7
    ;   deload_week(W1) -> K is K1 / 0.7 * 1.025
    ;   K is K1 * 1.05
    ).

deload_week(W) :- W mod 4 =:= 0.

week_phase(W, 'Разгрузочная неделя') :- deload_week(W), !.
week_phase(_, 'Накопление (рост нагрузки)').

suitable(E) :-
    exercise(E, _, _, _, _),
    level_allows(E),
    equipment_available(E),
    \+ contraindicated(E, _).

level_allows(E) :-
    holds(level(L)),
    level(L, _, _, MaxDifficulty),
    exercise(E, _, _, _, D),
    D =< MaxDifficulty.

equipment_available(E) :-
    requires(E, List),
    forall(member(Q, List), holds(has(Q))).

contraindicated(E, Joint) :-
    holds(injury(Joint, Severity)),
    stress(E, Joint, Stress),
    forbidden_stress(Severity, Stress).

% При серьёзной травме запрещена умеренная и высокая нагрузка на сустав,
% при лёгкой - только высокая.
forbidden_stress(severe, medium).
forbidden_stress(severe, high).
forbidden_stress(mild,   high).

% Кандидаты на группу, упорядоченные по приоритету:
% сначала базовые, затем изолирующие; новичку - сначала простые,
% остальным - сначала более сложные; затем упражнения с инвентарём.
candidates(Group, Sorted) :-
    holds(level(L)),
    findall(Key-E,
            ( suitable(E), targets(E, Group), sort_key(L, E, Key) ),
            Pairs),
    keysort(Pairs, SortedPairs),
    pairs_values(SortedPairs, Sorted).

sort_key(L, E, k(M, D2, W, E)) :-
    exercise(E, _, _, Mech, D),
    mech_rank(Mech, M),
    (   L == beginner -> D2 = D ; D2 is -D ),
    % при равной сложности - упражнение с отягощением раньше, чем с собственным весом
    (   requires(E, []) -> W = 1 ; W = 0 ).

mech_rank(compound,  0).
mech_rank(isolation, 1).

% Прямой вывод: продукционные правила
% rule(Id, Условия, Заключение, ФорматПояснения, Аргументы)
% Условия: Факт (holds), not(Факт), {ПрологЦель}.
% Стратегия: на каждом шаге срабатывает первое (по порядку) правило,
% все условия которого выполнены и заключение которого ещё не известно;
% вывод повторяется до неподвижной точки.

% Гибридный вывод: уровень подготовки
% self_level(L)   - самооценка пользователя (анкета);
% ml_level(L, C)  - прогноз ML-модели по тестам и уверенность C, %.
% Правила сопоставляют два источника; при сомнении выбирается более
% осторожный (безопасный) уровень.
rule(r00a_ml_lower,
     [self_level(S), ml_level(M, C),
      {level(S, SN, RS, _), level(M, MN, RM, _), RM < RS, C >= 70}, not(level(_))],
     level(M),
     'Самооценка «~w», но по тестам модель оценила уровень как «~w» (уверенность ~w %): выбран более осторожный уровень',
     [SN, MN, C]).
rule(r00b_ml_unsure,
     [self_level(S), ml_level(M, C),
      {level(S, SN, RS, _), level(M, MN, RM, _), RM < RS, C < 70}, not(level(_))],
     level(S),
     'Модель допускает уровень «~w», но уверенность низкая (~w %): оставлена самооценка «~w»',
     [MN, C, SN]).
rule(r00c_ml_higher,
     [self_level(S), ml_level(M, C),
      {level(S, SN, RS, _), level(M, MN, RM, _), RM > RS}, not(level(_))],
     level(S),
     'Модель оценила уровень выше («~w», ~w %), но без подтверждения тренера уровень не повышается: оставлен «~w»',
     [MN, C, SN]).
rule(r00d_ml_agree,
     [self_level(S), ml_level(S, C), {level(S, SN, _, _)}, not(level(_))],
     level(S),
     'Самооценка «~w» подтверждена моделью по тестам (уверенность ~w %)', [SN, C]).
rule(r00e_self_only,
     [self_level(S), not(ml_level(_, _)), {level(S, SN, _, _)}, not(level(_))],
     level(S),
     'Уровень по анкете: «~w» (тесты не пройдены)', [SN]).

% Число тренировочных дней
rule(r01_days_max,
     [days(D), {D > 6}, not(train_days(_))],
     train_days(6),
     'Указано ~w дн./нед., но нужен хотя бы 1 день отдыха: 6 тренировок', [D]).
rule(r02_age_cap,
     [age(A), {A >= 60}, days(D), {D > 3}, not(train_days(_))],
     train_days(3),
     'Возраст ~w лет: для восстановления не более 3 тренировок в неделю', [A]).
rule(r03_beginner_cap,
     [level(beginner), days(D), {D > 4}, not(train_days(_))],
     train_days(4),
     'Новичку достаточно 4 тренировок в неделю (вместо ~w): мышцам нужно восстановление', [D]).
rule(r04_days_default,
     [days(D), not(train_days(_))],
     train_days(D),
     'Число тренировок в неделю: ~w', [D]).

% Выбор сплита
rule(r05_split_fullbody_rare,
     [train_days(D), {D =< 2}, not(split(_))],
     split(full_body),
     '~w трен./нед.: каждая тренировка прорабатывает всё тело (Full Body)', [D]).
rule(r06_split_5x5,
     [train_days(3), goal(strength), not(level(advanced)),
      has(barbell), has(bench), not(injury(_, _)), not(split(_))],
     split(strong5x5),
     'Цель «сила», 3 дня, есть штанга и скамья, нет травм: линейная программа 5x5', []).
rule(r07_split_fullbody,
     [train_days(3), not(split(_))],
     split(full_body),
     '3 трен./нед.: Full Body с чередованием тренировок A и B', []).
rule(r08_split_upper_lower,
     [train_days(4), not(split(_))],
     split(upper_lower),
     '4 трен./нед.: сплит Верх/Низ, каждая группа 2 раза в неделю', []).
rule(r09_split_ppl,
     [train_days(D), {D >= 5}, not(split(_))],
     split(ppl),
     '~w трен./нед.: сплит Жим/Тяга/Ноги', [D]).

% Интенсивность
rule(r10_intensity_age,
     [age(A), {A >= 50}, not(intensity(_))],
     intensity(reduced),
     'Возраст ~w лет: объём снижен на 1 подход', [A]).
rule(r11_intensity_injury,
     [injury(J, severe), {joint(J, JN)}, not(intensity(_))],
     intensity(reduced),
     'Серьёзная травма (~w): объём снижен на 1 подход', [JN]).
rule(r12_intensity_normal,
     [not(intensity(_))],
     intensity(normal),
     'Стандартная интенсивность', []).

% Формат и дополнительные элементы
rule(r13_cardio,
     [goal(fat_loss)],
     cardio(yes),
     'Цель «снижение веса»: в конце тренировки кардио 15-20 минут', []).
rule(r14_circuit,
     [goal(endurance), not(style(_))],
     style(circuit),
     'Цель «выносливость»: круговой формат, упражнения подряд без отдыха, отдых между кругами', []).
rule(r15_straight_sets,
     [not(style(_))],
     style(straight_sets),
     'Классический формат: все подходы одного упражнения, затем следующее', []).

% Рекомендации
rule(r16_doctor,
     [injury(J, S), {joint(J, JN), severity(S, SN)}],
     advice(doctor(J)),
     'Травма «~w» (~w): исключены упражнения с недопустимой нагрузкой, нужна консультация врача', [JN, SN]).
rule(r17_technique,
     [level(beginner)],
     advice(technique),
     'Новичок: первые 2 недели работать с лёгким весом и отрабатывать технику', []).
rule(r18_home,
     [not(has(_))],
     advice(home),
     'Инвентаря нет: программа из упражнений с собственным весом', []).
rule(r19_deload,
     [train_days(_)],
     advice(deload),
     'Каждая 4-я неделя - разгрузочная (рабочий вес -30%) для восстановления', []).

forward_chain :-
    (   rule(Id, Conds, Concl, Fmt, Args),
        all_hold(Conds),
        \+ holds(Concl)
    ->  assertz(derived(Concl)),
        format(atom(Text), Fmt, Args),
        assertz(fired(Id, Concl, Text)),
        forward_chain
    ;   true
    ).

all_hold([]).
all_hold([C|Cs]) :-
    cond(C),
    all_hold(Cs).

cond({G})    :- !, call(G).
cond(not(F)) :- !, \+ holds(F).
cond(F)      :- holds(F).

% Построение программы тренировок
% day(ДеньНедели, ТипДня, Разминка, Упражнения, Заминка, Замечания)
% Упражнение: ex(Id, Подходы, Повторы, ОтдыхСек)
recommend(Plan) :-
    forward_chain,
    week_plan(Plan).

week_plan(Plan) :-
    holds(split(S)),
    holds(train_days(D)),
    split_rotation(S, Rotation),
    schedule(D, WeekDays),
    length(WeekDays, N),
    numlist(1, N, Indexes),
    maplist(make_day(Rotation), Indexes, WeekDays, Plan).

make_day(Rotation, I, WD, day(WD, DT, Warmup, Exs, Cooldown, Notes)) :-
    length(Rotation, L),
    K is ((I - 1) mod L) + 1,
    nth1(K, Rotation, DT),
    day_exercises(DT, Exs, Notes),
    warmup(DT, Warmup),
    cooldown(Exs, Cooldown).

% Выбор упражнений по слотам типа дня
day_exercises(DT, Exs, Notes) :-
    day_type(DT, _, Slots), !,
    holds(level(L)),
    max_exercises(L, Max),
    fill_slots(Slots, Max, [], RevIds, [], RevNotes),
    reverse(RevIds, Ids),
    reverse(RevNotes, Notes),
    maplist(prescribe, Ids, Exs).
day_exercises(DT, Exs, Notes) :-
    day_fixed(DT, _, Ids0),
    partition(suitable, Ids0, Ids, Bad),
    findall(Note,
            ( member(B, Bad), exercise(B, Name, _, _, _),
              format(atom(Note), 'Упражнение «~w» исключено (см. объяснение)', [Name]) ),
            Notes),
    maplist(prescribe, Ids, Exs).

fill_slots(_, 0, Ids, Ids, Notes, Notes) :- !.
fill_slots([], _, Ids, Ids, Notes, Notes).
fill_slots([G-K|T], Max, Used, Ids, Notes0, Notes) :-
    (   pick(G-K, Used, E)
    ->  Max1 is Max - 1,
        fill_slots(T, Max1, [E|Used], Ids, Notes0, Notes)
    ;   body_part(G, GN),
        format(atom(Note), 'Нет подходящих упражнений: «~w»', [GN]),
        fill_slots(T, Max, Used, Ids, [Note|Notes0], Notes)
    ).

% N-е по приоритету свободное упражнение на группу (с переходом по кругу)
pick(Group-N, Used, E) :-
    candidates(Group, Cands),
    exclude([X]>>memberchk(X, Used), Cands, Free),
    Free \== [],
    length(Free, Len),
    I is ((N - 1) mod Len) + 1,
    nth1(I, Free, E).

% Подходы, повторы и отдых для упражнения
prescribe(E, ex(E, Sets, '5', 180)) :-
    holds(split(strong5x5)), !,
    (   E == deadlift -> Sets = 1 ; Sets = 5 ).
prescribe(E, ex(E, Sets, Reps, Rest)) :-
    holds(goal(G)),
    holds(level(L)),
    scheme(G, S0, R1, R2, Rest0),
    level_sets(L, DS),
    exercise(E, _, _, Mech, _),
    (   Mech == isolation
    ->  S1 is S0 - 1, R1a is R1 + 2, R2a is R2 + 3, Rest1 is max(30, Rest0 - 30)
    ;   S1 = S0, R1a = R1, R2a = R2, Rest1 = Rest0
    ),
    S2 is S1 + DS,
    (   holds(intensity(reduced)) -> S3 is S2 - 1 ; S3 = S2 ),
    Sets is max(2, S3),
    (   holds(style(circuit)) -> Rest = 0 ; Rest = Rest1 ),
    (   timed(E)
    ->  Reps = '30-60 с'
    ;   format(atom(Reps), '~w-~w', [R1a, R2a])
    ).

% Группы, которые прорабатывает тип дня
day_groups(DT, Groups) :-
    day_type(DT, _, Slots), !,
    findall(G, member(G-_, Slots), Groups).
day_groups(DT, Groups) :-
    day_fixed(DT, _, Ids),
    findall(M, ( member(E, Ids), exercise(E, _, M, _, _) ), Groups).

day_works(DT, Region) :-
    day_groups(DT, Groups),
    once(( member(G, Groups), belongs_to(G, Region) )).

% Разминка: общая + специальная для задействованных областей
warmup(DT, Items) :-
    findall(T-M, warmup_item(general, T, M), General),
    findall(T-M, ( warmup_specific(R, T, M), day_works(DT, R) ), Specific),
    append(General, Specific, Items).

% Заминка: растяжка проработанных основных групп (+ кардио при похудении)
cooldown(Exs, Items) :-
    findall(G, ( member(ex(E, _, _, _), Exs), targets(E, G), main_group(G) ), Gs0),
    sort(Gs0, Gs),
    findall(T-S, ( member(G, Gs), stretch(G, T, S) ), Stretches),
    (   holds(cardio(yes))
    ->  cardio_finish(C), Items = [C-0|Stretches]
    ;   Items = Stretches
    ).

% Проверка восстановления: одна и та же мышца не нагружается
%    в два календарных дня подряд
recovery_conflict(Plan, D1, D2, Muscle) :-
    nextto(day(D1, _, _, E1, _, _), day(D2, _, _, E2, _, _), Plan),
    weekday(D1, _, N1),
    weekday(D2, _, N2),
    N2 =:= N1 + 1,
    member(ex(X1, _, _, _), E1), exercise(X1, _, Muscle, _, _),
    member(ex(X2, _, _, _), E2), exercise(X2, _, Muscle, _, _).

recovery_ok(Plan) :- \+ recovery_conflict(Plan, _, _, _).

% Почему упражнение подходит или не подходит пользователю
explain_exercise(E, Verdict, Lines) :-
    (   suitable(E) -> Verdict = suitable ; Verdict = unsuitable ),
    findall(L, reason(E, L), Lines).

reason(E, L) :-
    exercise(E, _, M, Mech, _),
    body_part(M, MN),
    (   Mech == compound -> MechN = 'базовое (многосуставное)' ; MechN = 'изолирующее' ),
    format(atom(L), '* Основная мышца: ~w; тип: ~w', [MN, MechN]).
reason(E, L) :-
    holds(level(Lv)),
    level(Lv, LN, _, Max),
    exercise(E, _, _, _, D),
    (   D =< Max
    ->  format(atom(L), '+ Сложность ~w не выше допустимой для уровня «~w» (~w)', [D, LN, Max])
    ;   format(atom(L), '- Сложность ~w выше допустимой для уровня «~w» (~w)', [D, LN, Max])
    ).
reason(E, '+ Инвентарь не нужен (собственный вес)') :-
    requires(E, []).
reason(E, L) :-
    requires(E, Qs),
    member(Q, Qs),
    equipment(Q, QN),
    (   holds(has(Q))
    ->  format(atom(L), '+ Есть инвентарь: ~w', [QN])
    ;   format(atom(L), '- Нет инвентаря: ~w', [QN])
    ).
reason(E, L) :-
    holds(injury(J, S)),
    stress(E, J, St),
    joint(J, JN), severity(S, SN), stress_level(St, StN),
    (   forbidden_stress(S, St)
    ->  format(atom(L), '- Противопоказано: ~w нагрузка на сустав «~w» при травме (~w)', [StN, JN, SN])
    ;   format(atom(L), '+ Допустимо: ~w нагрузка на сустав «~w» при травме (~w)', [StN, JN, SN])
    ).
reason(E, '+ Не нагружает травмированные суставы') :-
    holds(injury(_, _)),
    \+ ( holds(injury(J, _)), stress(E, J, _) ).

% Почему упражнение стоит на своём месте в тренировке
explain_choice(E, Group, Text) :-
    candidates(Group, Cands),
    nth1(Pos, Cands, E),
    length(Cands, N),
    body_part(Group, GN),
    format(atom(Text),
           'Для группы «~w» подходят ~w упражн.; это упражнение на ~w-м месте по приоритету (базовые раньше изолирующих)',
           [GN, N, Pos]).

% Журнал сработавших продукционных правил
explain_rules(List) :-
    findall(Id-Text, fired(Id, _, Text), List).

% Интерфейс для Python (PySWIP)
% Предикаты возвращают только атомы и числа, чтобы их было удобно
% разбирать на стороне Python.
:- dynamic cur_plan/1.

api_run :-
    retractall(cur_plan(_)),
    retractall(derived(_)),
    retractall(fired(_, _, _)),
    recommend(Plan),
    assertz(cur_plan(Plan)).

api_split(Id, Name) :-
    holds(split(Id)), split(Id, Name).

api_rule(Id, Text) :- fired(Id, _, Text).

api_level(Id, Name) :- holds(level(Id)), level(Id, Name, _, _).

api_day(I, WeekdayName, DayName) :-
    cur_plan(Plan),
    nth1(I, Plan, day(WD, DT, _, _, _, _)),
    weekday(WD, WeekdayName, _),
    (   day_type(DT, DayName, _) -> true ; day_fixed(DT, DayName, _) ).

api_exercise(I, Pos, Id, Name, MuscleName, Sets, Reps, Rest) :-
    cur_plan(Plan),
    nth1(I, Plan, day(_, _, _, Exs, _, _)),
    nth1(Pos, Exs, ex(Id, Sets, Reps, Rest)),
    exercise(Id, Name, M, _, _),
    body_part(M, MuscleName).

api_warmup(I, Text, Minutes) :-
    cur_plan(Plan),
    nth1(I, Plan, day(_, _, Warm, _, _, _)),
    member(Text-Minutes, Warm).

api_cooldown(I, Text, Seconds) :-
    cur_plan(Plan),
    nth1(I, Plan, day(_, _, _, _, Cool, _)),
    member(Text-Seconds, Cool).

api_note(I, Text) :-
    cur_plan(Plan),
    nth1(I, Plan, day(_, _, _, _, _, Notes)),
    member(Text, Notes).

api_recovery(ok) :- cur_plan(Plan), recovery_ok(Plan), !.
api_recovery(conflict).

api_circuit(yes) :- holds(style(circuit)), !.
api_circuit(no).

api_exercise_info(Id, Name, MuscleName, MechName, Difficulty, Technique) :-
    exercise(Id, Name, M, Mech, Difficulty),
    body_part(M, MuscleName),
    (   Mech == compound -> MechName = 'базовое' ; MechName = 'изолирующее' ),
    (   technique(Id, Technique) -> true ; Technique = '' ).

api_explain(Id, Verdict, Line) :-
    explain_exercise(Id, Verdict, Lines),
    member(Line, Lines).

api_verdict(Id, Verdict) :- explain_exercise(Id, Verdict, _).

api_choice(Id, Text) :-
    targets(Id, G), main_group(G), !,
    explain_choice(Id, G, Text).

api_progression(W, K, Phase) :-
    between(1, 12, W),
    progression(W, K0),
    K is round(K0 * 1000) / 1000,
    week_phase(W, Phase).

print_plan(Plan) :-
    holds(split(S)), split(S, SN),
    format("~nСплит: ~w~n", [SN]),
    forall(member(Day, Plan), print_day(Day)).

print_day(day(WD, DT, Warm, Exs, Cool, Notes)) :-
    weekday(WD, WDN, _),
    (   day_type(DT, DTN, _) -> true ; day_fixed(DT, DTN, _) ),
    format("~n=== ~w: ~w ===~n", [WDN, DTN]),
    format("Разминка:~n"),
    forall(member(T-M, Warm), format("  - ~w (~w мин)~n", [T, M])),
    (   holds(style(circuit)), Exs = [ex(_, Rounds, _, _)|_]
    ->  format("Основная часть (круговая: ~w круга подряд, отдых 2 мин между кругами):~n",
               [Rounds])
    ;   format("Основная часть:~n") ),
    forall(member(ex(E, S, R, Rest), Exs),
           ( exercise(E, N, _, _, _),
             (   Rest =:= 0
             ->  format("  - ~w: ~w~n", [N, R])
             ;   format("  - ~w: ~w x ~w, отдых ~w с~n", [N, S, R, Rest]) ) )),
    format("Заминка:~n"),
    forall(member(T-Sec, Cool),
           (   Sec =:= 0 -> format("  - ~w~n", [T])
           ;   format("  - ~w (~w с)~n", [T, Sec]) )),
    forall(member(Nt, Notes), format("  ! ~w~n", [Nt])).

print_rules :-
    explain_rules(L),
    format("~nСработавшие правила (прямой вывод):~n"),
    forall(member(Id-T, L), format("  [~w] ~w~n", [Id, T])).

% demo(+Профиль): загрузить профиль, выполнить вывод и напечатать программу
demo(Facts) :-
    reset_user,
    maplist(set_user, Facts),
    recommend(Plan),
    print_rules,
    print_plan(Plan),
    (   recovery_ok(Plan)
    ->  format("~nПроверка восстановления: OK~n")
    ;   format("~nПроверка восстановления: есть конфликты~n")
    ).

demo :-
    demo([level(beginner), goal(hypertrophy), days(3), age(25),
          has(dumbbells), has(bench), injury(knee, mild)]).
