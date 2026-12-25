% tests.pl - тестовые сценарии базы знаний (запуск: swipl tests.pl)
:- encoding(utf8).
:- ensure_loaded(inference).
:- set_stream(user_output, encoding(utf8)).

scenario(1, 'Новичок, масса, 3 дня, гантели+скамья, лёгкая травма колена',
         [level(beginner), goal(hypertrophy), days(3), age(25),
          has(dumbbells), has(bench), injury(knee, mild)]).
scenario(2, 'Средний, сила, 3 дня, полный зал',
         [level(intermediate), goal(strength), days(3), age(30),
          has(barbell), has(dumbbells), has(bench), has(machine), has(pullup_bar)]).
scenario(3, 'Продвинутый, масса, 6 дней, полный зал, серьёзная травма плеча',
         [level(advanced), goal(hypertrophy), days(6), age(28),
          has(barbell), has(dumbbells), has(bench), has(machine), has(pullup_bar), has(bands),
          injury(shoulder, severe)]).
scenario(4, 'Новичок, похудение, 5 дней, без инвентаря',
         [level(beginner), goal(fat_loss), days(5), age(35)]).
scenario(5, 'Средний, выносливость, 5 дней, резина и турник, возраст 62',
         [level(intermediate), goal(endurance), days(5), age(62),
          has(bands), has(pullup_bar)]).

scenario(6, 'Гибрид: самооценка «продвинутый», модель - «новичок» (88 %)',
         [self_level(advanced), ml_level(beginner, 88), goal(hypertrophy), days(5), age(22),
          has(barbell), has(dumbbells), has(bench)]).
scenario(7, 'Гибрид: самооценка «новичок», модель - «средний» (91 %)',
         [self_level(beginner), ml_level(intermediate, 91), goal(strength), days(3), age(27),
          has(barbell), has(bench)]).

run(N) :-
    scenario(N, Title, Facts),
    format("~nСценарий ~w: ~w~n", [N, Title]),
    demo(Facts).

run_all :- forall(scenario(N, _, _), run(N)).

conflicts(N) :-
    scenario(N, _, Facts),
    reset_user, maplist(set_user, Facts), recommend(Plan),
    forall(recovery_conflict(Plan, D1, D2, M),
           format("Конфликт: ~w -> ~w, мышца ~w~n", [D1, D2, M])).

% Проверки отдельных механизмов
checks :-
    format("~nОтдельные проверки~n"),
    forall(scenario(N, _, _), conflicts(N)),
    findall(G, belongs_to(triceps, G), Gs),
    format("belongs_to(triceps, G): ~w~n", [Gs]),
    forall(member(W, [1,2,3,4,5,8]),
           ( progression(W, K), week_phase(W, P),
             format("Неделя ~w: коэффициент ~4f (~w)~n", [W, K, P]) )),
    reset_user,
    maplist(set_user, [level(beginner), goal(strength), days(3),
                       has(barbell), has(bench), injury(knee, severe)]),
    forward_chain,
    explain_exercise(squat, V1, L1),
    format("~nОбъяснение: squat -> ~w~n", [V1]),
    forall(member(X, L1), format("  ~w~n", [X])),
    explain_exercise(bodyweight_squat, V2, L2),
    format("Объяснение: bodyweight_squat -> ~w~n", [V2]),
    forall(member(X, L2), format("  ~w~n", [X])),
    explain_choice(glute_bridge, legs, C),
    format("~n~w~n", [C]).

:- initialization((run_all, checks), main).
