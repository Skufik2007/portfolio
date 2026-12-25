"""Мост между Python и базой знаний на SWI-Prolog (через PySWIP).

Модуль загружает inference.pl, передаёт в рабочую память данные
пользователя, запускает логический вывод и возвращает результат
в виде обычных структур Python (dataclass, списки, словари).
"""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from pathlib import Path

from pyswip import Prolog

BASE_DIR = Path(__file__).resolve().parent
KB_FILE = BASE_DIR / "inference.pl"

LEVELS = {"beginner": "Новичок", "intermediate": "Средний", "advanced": "Продвинутый"}
GOALS = {
    "strength": "Развитие силы",
    "hypertrophy": "Набор мышечной массы",
    "fat_loss": "Снижение веса",
    "endurance": "Общая выносливость",
}
EQUIPMENT = {
    "barbell": "Штанга",
    "dumbbells": "Гантели",
    "machine": "Тренажёры (блоки)",
    "bands": "Резиновые петли",
    "pullup_bar": "Турник / брусья",
    "bench": "Скамья",
}
JOINTS = {
    "knee": "Колено",
    "shoulder": "Плечевой сустав",
    "spine": "Поясница",
    "wrist": "Запястье",
    "elbow": "Локоть",
}
SEVERITIES = {"mild": "лёгкая", "severe": "серьёзная"}
TEST_RANGES = {
    "experience_months": (0, 600),
    "pushups": (0, 200),
    "pullups": (0, 100),
    "plank_sec": (0, 1200),
    "bmi": (12, 60),
}


@dataclass
class Profile:
    """Анкета пользователя."""
    level: str = "beginner"
    goal: str = "hypertrophy"
    days: int = 3
    age: int = 25
    equipment: list[str] = field(default_factory=list)
    injuries: dict[str, str] = field(default_factory=dict)  # сустав -> степень
    # Результаты тестов для ML-оценки уровня (необязательно):
    # experience_months, pushups, pullups, plank_sec, bmi (возраст берётся из анкеты)
    tests: dict[str, float] | None = None

    def validate(self) -> None:
        if self.level not in LEVELS:
            raise ValueError(f"Неизвестный уровень: {self.level}")
        if self.goal not in GOALS:
            raise ValueError(f"Неизвестная цель: {self.goal}")
        if not 1 <= int(self.days) <= 7:
            raise ValueError("Число тренировок должно быть от 1 до 7")
        if not 10 <= int(self.age) <= 100:
            raise ValueError("Возраст должен быть от 10 до 100 лет")
        for e in self.equipment:
            if e not in EQUIPMENT:
                raise ValueError(f"Неизвестный инвентарь: {e}")
        for j, s in self.injuries.items():
            if j not in JOINTS or s not in SEVERITIES:
                raise ValueError(f"Некорректная травма: {j}={s}")
        if self.tests is not None:
            for key, (lo, hi) in TEST_RANGES.items():
                v = self.tests.get(key)
                if v is None or not lo <= float(v) <= hi:
                    raise ValueError(f"Тест «{key}»: значение должно быть от {lo} до {hi}")

    def ml_features(self) -> dict:
        return {**{k: float(v) for k, v in self.tests.items()}, "age": float(self.age)}

    def to_facts(self) -> list[str]:
        """Факты рабочей памяти Prolog (значения проверены validate).
        Уровень передаётся как самооценка: итоговый уровень выводят правила r00_*."""
        facts = [
            f"self_level({self.level})",
            f"goal({self.goal})",
            f"days({int(self.days)})",
            f"age({int(self.age)})",
        ]
        facts += [f"has({e})" for e in self.equipment]
        facts += [f"injury({j}, {s})" for j, s in self.injuries.items()]
        return facts


@dataclass
class Exercise:
    id: str
    name: str
    muscle: str
    sets: int
    reps: str
    rest: int


@dataclass
class Day:
    weekday: str
    name: str
    warmup: list[tuple[str, int]]
    exercises: list[Exercise]
    cooldown: list[tuple[str, int]]
    notes: list[str]


@dataclass
class Recommendation:
    level_id: str
    level_name: str
    ml: object | None           # LevelEstimate или None (тесты не пройдены)
    split_id: str
    split_name: str
    rules: list[tuple[str, str]]
    days: list[Day]
    recovery_ok: bool
    circuit: bool
    elapsed_ms: float


class TrainingKB:
    """Обёртка над базой знаний."""

    def __init__(self, kb_file: Path = KB_FILE) -> None:
        self.prolog = Prolog()
        # PySWIP ожидает путь с прямыми слэшами
        self.prolog.consult(kb_file.as_posix())
        self._estimator = None

    @property
    def estimator(self):
        """ML-модель оценки уровня (загружается при первом обращении)."""
        if self._estimator is None:
            from ml_model import LevelEstimator
            self._estimator = LevelEstimator()
        return self._estimator

    # служебное
    def _all(self, query: str) -> list[dict]:
        return list(self.prolog.query(query))

    def _one(self, query: str) -> dict | None:
        res = self._all(query)
        return res[0] if res else None

    # основной сценарий
    def recommend(self, profile: Profile) -> Recommendation:
        profile.validate()
        if profile.tests is not None:
            _ = self.estimator  # загрузка модели не входит в замер времени вывода
        t0 = time.perf_counter()
        self._all("reset_user")
        for fact in profile.to_facts():
            self._all(f"set_user({fact})")
        ml = None
        if profile.tests is not None:
            # гибридный вывод: прогноз модели добавляется в рабочую память Prolog
            ml = self.estimator.predict(profile.ml_features())
            self._all(f"set_user(ml_level({ml.level}, {ml.confidence}))")
        if not self._all("api_run"):
            raise RuntimeError("База знаний не смогла построить программу")

        level = self._one("api_level(Id, Name)")
        split = self._one("api_split(Id, Name)")
        rules = [(r["Id"], r["Text"]) for r in self._all("api_rule(Id, Text)")]

        days: list[Day] = []
        for d in self._all("api_day(I, W, N)"):
            i = d["I"]
            exs = [
                Exercise(r["Id"], r["Name"], r["M"], r["S"], str(r["R"]), r["Rest"])
                for r in self._all(f"api_exercise({i}, _, Id, Name, M, S, R, Rest)")
            ]
            days.append(Day(
                weekday=d["W"],
                name=d["N"],
                warmup=[(r["T"], r["M"]) for r in self._all(f"api_warmup({i}, T, M)")],
                exercises=exs,
                cooldown=[(r["T"], r["S"]) for r in self._all(f"api_cooldown({i}, T, S)")],
                notes=[r["T"] for r in self._all(f"api_note({i}, T)")],
            ))
        recovery = self._one("api_recovery(X)")["X"] == "ok"
        circuit = self._one("api_circuit(X)")["X"] == "yes"
        elapsed = (time.perf_counter() - t0) * 1000
        return Recommendation(level["Id"], level["Name"], ml, split["Id"], split["Name"],
                              rules, days, recovery, circuit, elapsed)

    # модуль объяснений
    def explain(self, ex_id: str) -> dict:
        """Почему упражнение подходит/не подходит."""
        info = self._one(f"api_exercise_info({ex_id}, N, M, T, D, Tech)")
        verdict = self._one(f"api_verdict({ex_id}, V)")["V"]
        lines = [r["L"] for r in self._all(f"api_explain({ex_id}, _, L)")]
        choice = self._one(f"api_choice({ex_id}, T)") if verdict == "suitable" else None
        return {
            "name": info["N"], "muscle": info["M"], "type": info["T"],
            "difficulty": info["D"], "technique": info["Tech"],
            "suitable": verdict == "suitable", "reasons": lines,
            "choice": choice["T"] if choice else "",
        }

    def all_exercises(self) -> list[tuple[str, str]]:
        res = self._all("exercise(Id, Name, _, _, _)")
        return sorted(((r["Id"], r["Name"]) for r in res), key=lambda x: x[1])

    def progression(self) -> list[tuple[int, float, str]]:
        return [(r["W"], r["K"], r["P"]) for r in self._all("api_progression(W, K, P)")]


def print_recommendation(rec: Recommendation) -> None:
    """Консольный вывод программы (для отладки и отчёта)."""
    print(f"Уровень: {rec.level_name}")
    if rec.ml is not None:
        print(f"  ML-оценка по тестам: {LEVELS[rec.ml.level]} ({rec.ml.confidence} %): "
              + "; ".join(rec.ml.path))
    print(f"Сплит: {rec.split_name}   (вывод за {rec.elapsed_ms:.1f} мс)")
    print("Сработавшие правила:")
    for rid, text in rec.rules:
        print(f"  [{rid}] {text}")
    for d in rec.days:
        print(f"\n== {d.weekday}: {d.name} ==")
        for e in d.exercises:
            rest = "по кругу" if rec.circuit else f"отдых {e.rest} с"
            print(f"  - {e.name}: {e.sets} x {e.reps}, {rest}")
        for n in d.notes:
            print(f"  ! {n}")
    print("\nВосстановление:", "OK" if rec.recovery_ok else "есть конфликты")


if __name__ == "__main__":
    kb = TrainingKB()
    p = Profile(level="beginner", goal="hypertrophy", days=3, age=25,
                equipment=["dumbbells", "bench"], injuries={"knee": "mild"})
    print_recommendation(kb.recommend(p))
    print("\n--- Гибридный вывод: самооценка «продвинутый», тесты слабые ---")
    p2 = Profile(level="advanced", goal="hypertrophy", days=5, age=22,
                 equipment=["barbell", "dumbbells", "bench"],
                 tests={"experience_months": 4, "pushups": 18, "pullups": 2,
                        "plank_sec": 50, "bmi": 23.5})
    print_recommendation(kb.recommend(p2))
    ex = kb.explain("squat")
    print("\nОбъяснение для «Приседания со штангой»:",
          "подходит" if ex["suitable"] else "не подходит")
    for line in ex["reasons"]:
        print("  ", line)
