"""Эксперимент: эффективность гибридного вывода уровня подготовки.

Сравниваются три стратегии определения уровня:
  A) только самооценка пользователя (анкета);
  B) только прогноз ML-модели по тестам;
  C) гибрид: прогноз модели + продукционные правила Prolog (r00_*).

Тестовые пользователи генерируются тем же генератором, что и обучающая
выборка, но с другим зерном (независимая выборка). Самооценка моделирует
типичную ошибку: 55 % оценивают себя верно, 35 % завышают уровень на одну
ступень, 10 % занижают.

Метрики:
  - точность уровня (совпадение с истинным);
  - доля завышений (опасная ошибка: нагрузка выше возможностей);
  - доля программ, где есть упражнение сложнее допустимого
    для ИСТИННОГО уровня пользователя;
  - среднее время построения программы.

Запуск: py evaluate_hybrid.py
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from kb_bridge import Profile, TrainingKB
from ml_model import FEATURES, LEVELS, generate_dataset

BASE_DIR = Path(__file__).resolve().parent
RANK = {lv: i for i, lv in enumerate(LEVELS)}
MAX_DIFF = {"beginner": 2, "intermediate": 3, "advanced": 3}
EQUIPMENT_ALL = ["barbell", "dumbbells", "machine", "bands", "pullup_bar", "bench"]
GOALS = ["strength", "hypertrophy", "fat_loss", "endurance"]


def self_report(true_level: str, rng) -> str:
    r = rng.random()
    i = RANK[true_level]
    if r < 0.35:
        i = min(i + 1, 2)      # завышение
    elif r < 0.45:
        i = max(i - 1, 0)      # занижение
    return LEVELS[i]


def main(n: int = 300) -> None:
    rng = np.random.default_rng(7)
    users = generate_dataset(n=n, seed=7)
    kb = TrainingKB()
    difficulty = {r["E"]: r["D"] for r in kb._all("exercise(E, _, _, _, D)")}

    rows = []
    for _, u in users.iterrows():
        true = u["level"]
        base = dict(goal=str(rng.choice(GOALS)), days=int(rng.integers(2, 7)),
                    age=int(u["age"]), equipment=EQUIPMENT_ALL)
        tests = {f: float(u[f]) for f in FEATURES if f != "age"}
        stated = self_report(true, rng)

        strategies = {
            "A: самооценка": Profile(level=stated, **base),
            "C: гибрид (ML + правила)": Profile(level=stated, tests=tests, **base),
        }
        ml_level = kb.estimator.predict({**tests, "age": float(u["age"])}).level
        strategies["B: только ML"] = Profile(level=ml_level, **base)

        for name, prof in strategies.items():
            rec = kb.recommend(prof)
            too_hard = any(difficulty[e.id] > MAX_DIFF[true]
                           for d in rec.days for e in d.exercises)
            rows.append({
                "strategy": name,
                "correct": rec.level_id == true,
                "over": RANK[rec.level_id] > RANK[true],
                "under": RANK[rec.level_id] < RANK[true],
                "too_hard": too_hard,
                "ms": rec.elapsed_ms,
            })

    df = pd.DataFrame(rows)
    order = ["A: самооценка", "B: только ML", "C: гибрид (ML + правила)"]
    summary = (df.groupby("strategy")
                 .agg(accuracy=("correct", "mean"), overestimate=("over", "mean"),
                      underestimate=("under", "mean"), unsafe_plan=("too_hard", "mean"),
                      time_ms=("ms", "mean"))
                 .reindex(order))
    table = summary.copy()
    for c in ("accuracy", "overestimate", "underestimate", "unsafe_plan"):
        table[c] = (table[c] * 100).round(1).astype(str) + " %"
    table["time_ms"] = table["time_ms"].round(1)
    table.columns = ["Точность уровня", "Завышение", "Занижение",
                     "Программ со слишком сложным упр.", "Время, мс"]
    pd.set_option("display.width", 200)
    print(f"Пользователей: {n}; истинные уровни:",
          {str(k): int(v) for k, v in users['level'].value_counts().items()})
    print(table.to_string())
    out = BASE_DIR / "data" / "hybrid_eval.csv"
    table.to_csv(out, encoding="utf-8-sig")
    print(f"\nТаблица сохранена: {out.relative_to(BASE_DIR)}")
    (BASE_DIR / "figures").mkdir(exist_ok=True)
    plot(summary, BASE_DIR / "figures" / "hybrid_eval.png")
    print("График: figures/hybrid_eval.png")


def plot(summary: pd.DataFrame, out: Path) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    metrics = [("accuracy", "Точность уровня"), ("overestimate", "Завышение уровня"),
               ("unsafe_plan", "Программы со слишком\nсложными упражнениями")]
    colors = ["#BAB0AC", "#4C78A8", "#59A14F"]
    fig, ax = plt.subplots(figsize=(10, 5))
    w = 0.26
    for i, (strategy, row) in enumerate(summary.iterrows()):
        vals = [row[m] * 100 for m, _ in metrics]
        xs = [j + (i - 1) * w for j in range(len(metrics))]
        bars = ax.bar(xs, vals, w, label=strategy, color=colors[i])
        for b, v in zip(bars, vals):
            ax.text(b.get_x() + b.get_width() / 2, v + 1, f"{v:.1f}", ha="center",
                    fontsize=9)
    ax.set_xticks(range(len(metrics)), [t for _, t in metrics])
    ax.set_ylabel("%")
    ax.set_ylim(0, 110)
    ax.set_title("Сравнение стратегий определения уровня подготовки")
    ax.legend()
    fig.tight_layout()
    fig.savefig(out, dpi=150)
    plt.close(fig)


if __name__ == "__main__":
    main()
