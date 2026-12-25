"""ML-компонент: оценка уровня подготовки по результатам простых тестов.

Задача: пользователи часто неверно оценивают свой уровень (обычно завышают),
а от уровня зависят допустимая сложность упражнений и объём нагрузки.
Модель по объективным показателям (стаж, отжимания, подтягивания, планка,
возраст, ИМТ) предсказывает уровень, а продукционные правила Prolog
сопоставляют прогноз с самооценкой (см. inference.pl, правила r00_*).

Реальных данных нет, поэтому датасет синтетический: признаки генерируются
из распределений, заданных экспертно для каждого уровня, с перекрытием
классов, влиянием возраста и ИМТ и 5 % шума в метках.

Запуск: py ml_model.py  (генерация данных, обучение, сравнение моделей)
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (accuracy_score, classification_report, confusion_matrix,
                             f1_score, precision_score, recall_score)
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeClassifier, export_text

BASE_DIR = Path(__file__).resolve().parent
DATA_FILE = BASE_DIR / "data" / "fitness_tests.csv"
MODEL_FILE = BASE_DIR / "models" / "level_model.joblib"
FIG_DIR = BASE_DIR / "figures"

LEVELS = ["beginner", "intermediate", "advanced"]
LEVEL_RU = {"beginner": "Новичок", "intermediate": "Средний", "advanced": "Продвинутый"}
FEATURES = ["experience_months", "pushups", "pullups", "plank_sec", "age", "bmi"]
FEATURES_RU = {
    "experience_months": "Стаж тренировок, мес.",
    "pushups": "Отжимания, макс.",
    "pullups": "Подтягивания, макс.",
    "plank_sec": "Планка, с",
    "age": "Возраст, лет",
    "bmi": "ИМТ",
}


def generate_dataset(n: int = 2000, seed: int = 42) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    level = rng.choice(LEVELS, size=n, p=[0.45, 0.35, 0.20])
    params = {  # (стаж мин, макс), (отжим. ср, ско), (подтяг. ср, ско), (планка ср, ско)
        "beginner": ((0, 9), (12, 6), (1.0, 1.5), (45, 20)),
        "intermediate": ((6, 36), (28, 8), (6, 3), (90, 25)),
        "advanced": ((24, 120), (45, 11), (14, 4), (150, 40)),
    }
    rows = []
    for lv in level:
        (e0, e1), (pm, ps), (um, us), (km, ks) = params[lv]
        age = rng.uniform(16, 65)
        bmi = rng.normal(24, 3.5)
        age_pen = max(0.0, age - 35) * 0.012          # снижение показателей с возрастом
        bmi_pen = max(0.0, bmi - 26) * 0.05            # лишний вес мешает подтягиваниям
        rows.append({
            "experience_months": round(rng.uniform(e0, e1)),
            "pushups": max(0, round(rng.normal(pm, ps) * (1 - age_pen))),
            "pullups": max(0, round(rng.normal(um, us) * (1 - age_pen - bmi_pen))),
            "plank_sec": max(5, round(rng.normal(km, ks) * (1 - age_pen / 2))),
            "age": round(age),
            "bmi": round(bmi, 1),
            "level": lv,
        })
    df = pd.DataFrame(rows)
    noise = rng.random(n) < 0.05                       # 5 % ошибок разметки
    df.loc[noise, "level"] = rng.choice(LEVELS, size=int(noise.sum()))
    return df


def candidate_models() -> dict:
    return {
        "Дерево решений (глубина 4)": DecisionTreeClassifier(max_depth=4, min_samples_leaf=20,
                                                            random_state=42),
        "Логистическая регрессия": make_pipeline(StandardScaler(),
                                                 LogisticRegression(max_iter=1000)),
        "Случайный лес (200 деревьев)": RandomForestClassifier(n_estimators=200,
                                                              random_state=42),
    }


def evaluate(df: pd.DataFrame) -> tuple[pd.DataFrame, DecisionTreeClassifier, dict]:
    X, y = df[FEATURES], df["level"]
    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.25, stratify=y,
                                              random_state=42)
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    rows, fitted = [], {}
    for name, model in candidate_models().items():
        cv_f1 = cross_val_score(model, X_tr, y_tr, cv=cv, scoring="f1_macro")
        model.fit(X_tr, y_tr)
        pred = model.predict(X_te)
        fitted[name] = model
        rows.append({
            "Модель": name,
            "F1 (5-fold CV)": f"{cv_f1.mean():.3f} ± {cv_f1.std():.3f}",
            "Accuracy": round(accuracy_score(y_te, pred), 3),
            "Precision": round(precision_score(y_te, pred, average="macro"), 3),
            "Recall": round(recall_score(y_te, pred, average="macro"), 3),
            "F1": round(f1_score(y_te, pred, average="macro"), 3),
        })
    tree = fitted["Дерево решений (глубина 4)"]
    pred = tree.predict(X_te)
    extra = {
        "report": classification_report(y_te, pred, labels=LEVELS,
                                        target_names=[LEVEL_RU[l] for l in LEVELS]),
        "confusion": confusion_matrix(y_te, pred, labels=LEVELS),
        "importances": dict(zip(FEATURES, tree.feature_importances_)),
        "rules": export_text(tree, feature_names=FEATURES),
    }
    return pd.DataFrame(rows), tree, extra


@dataclass
class LevelEstimate:
    level: str
    confidence: int          # уверенность, %
    path: list[str]          # путь по дереву решений (объяснение прогноза)


class LevelEstimator:
    def __init__(self, model_file: Path = MODEL_FILE) -> None:
        self.model: DecisionTreeClassifier = joblib.load(model_file)

    def predict(self, features: dict) -> LevelEstimate:
        x = pd.DataFrame([[features[f] for f in FEATURES]], columns=FEATURES)
        proba = self.model.predict_proba(x)[0]
        i = int(np.argmax(proba))
        level = self.model.classes_[i]
        return LevelEstimate(level, int(round(proba[i] * 100)), self._path(x))

    def _path(self, x: pd.DataFrame) -> list[str]:
        """Условия, проверенные деревом для данного пользователя."""
        tree = self.model.tree_
        node_ids = self.model.decision_path(x).indices
        lines = []
        for node in node_ids:
            if tree.children_left[node] == tree.children_right[node]:
                continue  # лист
            f = FEATURES[tree.feature[node]]
            thr = tree.threshold[node]
            val = x.iloc[0][f]
            sign = "<=" if val <= thr else ">"
            lines.append(f"{FEATURES_RU[f]} = {val:g} {sign} {thr:.1f}")
        return lines


def save_figures(tree: DecisionTreeClassifier, extra: dict) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from sklearn.tree import plot_tree

    FIG_DIR.mkdir(exist_ok=True)
    names = [LEVEL_RU[l] for l in LEVELS]

    fig, ax = plt.subplots(figsize=(6.5, 5.2))
    cm = extra["confusion"]
    ax.imshow(cm, cmap="Blues")
    for i in range(3):
        for j in range(3):
            ax.text(j, i, cm[i, j], ha="center", va="center", fontsize=13,
                    color="white" if cm[i, j] > cm.max() / 2 else "black")
    ax.set_xticks(range(3), names)
    ax.set_yticks(range(3), names)
    ax.set_xlabel("Предсказанный уровень")
    ax.set_ylabel("Истинный уровень")
    ax.set_title("Матрица ошибок дерева решений (тестовая выборка)")
    fig.tight_layout()
    fig.savefig(FIG_DIR / "ml_confusion.png", dpi=150)
    plt.close(fig)

    imp = sorted(extra["importances"].items(), key=lambda kv: kv[1])
    fig, ax = plt.subplots(figsize=(7, 4))
    ax.barh([FEATURES_RU[k] for k, _ in imp], [v for _, v in imp], color="#4C78A8")
    for i, (_, v) in enumerate(imp):
        ax.text(v + 0.005, i, f"{v:.3f}", va="center")
    ax.set_xlabel("Важность признака (снижение неопределённости Джини)")
    ax.set_title("Важность признаков в дереве решений")
    ax.set_xlim(0, max(v for _, v in imp) * 1.18)
    fig.tight_layout()
    fig.savefig(FIG_DIR / "ml_importance.png", dpi=150)
    plt.close(fig)

    fig, ax = plt.subplots(figsize=(22, 10))
    plot_tree(tree, feature_names=[FEATURES_RU[f] for f in FEATURES],
              class_names=[LEVEL_RU[c] for c in tree.classes_], filled=True,
              rounded=True, fontsize=9, impurity=False, proportion=True, ax=ax)
    ax.set_title("Дерево решений для оценки уровня подготовки", fontsize=15)
    fig.tight_layout()
    fig.savefig(FIG_DIR / "ml_tree.png", dpi=120)
    plt.close(fig)


def main() -> None:
    df = generate_dataset()
    DATA_FILE.parent.mkdir(exist_ok=True)
    df.to_csv(DATA_FILE, index=False, encoding="utf-8")
    print(f"Датасет: {len(df)} записей -> {DATA_FILE.relative_to(BASE_DIR)}")
    print("Распределение классов:",
          {str(k): int(v) for k, v in df["level"].value_counts().items()})
    print("\nСредние значения признаков по уровням:")
    print(df.groupby("level")[FEATURES].mean().round(1).reindex(LEVELS).to_string())

    table, tree, extra = evaluate(df)
    pd.set_option("display.width", 200)
    print("\nСравнение моделей (тестовая выборка 25 %, метрики macro):")
    print(table.to_string(index=False))
    print("\nВыбрана модель: дерево решений (интерпретируемость, объяснение прогноза)")
    print("\nОтчёт по классам (дерево решений):")
    print(extra["report"])
    print("Матрица ошибок (строки - истина, столбцы - прогноз):")
    print(extra["confusion"])
    print("\nПравила дерева решений:")
    print(extra["rules"])

    # финальная модель обучается на всём датасете
    final = DecisionTreeClassifier(max_depth=4, min_samples_leaf=20, random_state=42)
    final.fit(df[FEATURES], df["level"])
    MODEL_FILE.parent.mkdir(exist_ok=True)
    joblib.dump(final, MODEL_FILE)
    print(f"Модель сохранена: {MODEL_FILE.relative_to(BASE_DIR)}")
    save_figures(tree, extra)
    print("Графики: figures/ml_confusion.png, ml_importance.png, ml_tree.png")

    est = LevelEstimator().predict({"experience_months": 3, "pushups": 35, "pullups": 2,
                                    "plank_sec": 60, "age": 30, "bmi": 27.0})
    print(f"\nПример прогноза: {LEVEL_RU[est.level]} (уверенность {est.confidence} %)")
    for line in est.path:
        print("  " + line)


if __name__ == "__main__":
    main()
