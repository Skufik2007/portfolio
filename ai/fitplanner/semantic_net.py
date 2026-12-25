"""Построение и визуализация семантической сети и схемы онтологии.

Семантическая сеть строится по фактам базы знаний Prolog (networkx),
рисуется фрагмент сети (для читаемости) и считается статистика полной сети.

Запуск: py semantic_net.py
Результат: figures/semantic_net.png, figures/ontology_schema.png
"""
from __future__ import annotations

from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import networkx as nx  # noqa: E402
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch  # noqa: E402

from kb_bridge import TrainingKB  # noqa: E402

BASE_DIR = Path(__file__).resolve().parent
FIG_DIR = BASE_DIR / "figures"

COLORS = {
    "exercise": "#4C78A8",
    "muscle": "#59A14F",
    "equipment": "#F28E2B",
    "joint": "#E15759",
}
EDGE_STYLE = {
    "прорабатывает": ("#4C78A8", "solid"),
    "часть": ("#59A14F", "solid"),
    "требует": ("#F28E2B", "dashed"),
    "высокая нагрузка": ("#E15759", "dotted"),
}


def build_graph(kb: TrainingKB) -> nx.DiGraph:
    """Полная семантическая сеть: вершины - понятия, дуги - отношения."""
    q = kb._all
    g = nx.DiGraph()
    for r in q("body_part(Id, N)"):
        g.add_node(r["Id"], label=r["N"], kind="muscle")
    for r in q("part_of(X, Y)"):
        g.add_edge(r["X"], r["Y"], rel="часть")
    for r in q("equipment(Id, N)"):
        g.add_node(r["Id"], label=r["N"], kind="equipment")
    for r in q("joint(Id, N)"):
        g.add_node(r["Id"], label=r["N"], kind="joint")
    for r in q("exercise(Id, N, M, _, _)"):
        g.add_node(r["Id"], label=r["N"], kind="exercise")
        g.add_edge(r["Id"], r["M"], rel="прорабатывает")
    for r in q("requires(E, L)"):
        for e in r["L"]:
            g.add_edge(r["E"], str(e), rel="требует")
    for r in q("stress(E, J, high)"):
        g.add_edge(r["E"], r["J"], rel="высокая нагрузка")
    return g


def draw_fragment(g: nx.DiGraph, out: Path) -> None:
    exercises = ["squat", "goblet_squat", "deadlift", "bench_press", "pushups",
                 "pullups", "ohp", "barbell_curl", "plank"]
    nodes = set(exercises)
    for e in exercises:
        for _, v in g.out_edges(e):
            nodes.add(v)
    # подняться по иерархии part_of до корня
    frontier = [n for n in nodes if g.nodes[n]["kind"] == "muscle"]
    while frontier:
        n = frontier.pop()
        for _, v, d in g.out_edges(n, data=True):
            if d["rel"] == "часть" and v not in nodes:
                nodes.add(v)
                frontier.append(v)
    sub = g.subgraph(nodes)

    # послойная раскладка: инвентарь | упражнения | мышцы | группы | области | всё тело
    def depth(n):  # расстояние до корня whole_body по part_of
        d = 0
        while n != "whole_body":
            n = next(v for _, v, dd in g.out_edges(n, data=True) if dd["rel"] == "часть")
            d += 1
        return d

    layers: dict[float, list[str]] = {}
    for n in sub.nodes:
        kind = g.nodes[n]["kind"]
        if kind == "equipment":
            x = -1.0
        elif kind == "joint":
            x = -1.0
        elif kind == "exercise":
            x = 0.0
        else:
            x = 4.0 - depth(n)
        layers.setdefault(x, []).append(n)

    pos = {}
    for x, ns in layers.items():
        if x == -1.0:
            eq = sorted(n for n in ns if g.nodes[n]["kind"] == "equipment")
            jt = sorted(n for n in ns if g.nodes[n]["kind"] == "joint")
            ns = eq + ["__gap__"] + jt
        else:
            ns = sorted(ns, key=lambda n: g.nodes[n]["label"])
        for i, n in enumerate(ns):
            if n != "__gap__":
                pos[n] = (x * 3.2, -(i - (len(ns) - 1) / 2) * 1.25)

    fig, ax = plt.subplots(figsize=(20, 11.5))
    for rel, (color, style) in EDGE_STYLE.items():
        edges = [(u, v) for u, v, d in sub.edges(data=True) if d["rel"] == rel]
        nx.draw_networkx_edges(sub, pos, edgelist=edges, ax=ax, edge_color=color,
                               style=style, width=1.4, arrows=True, arrowsize=14,
                               node_size=2600, connectionstyle="arc3,rad=0.04")
    for kind, color in COLORS.items():
        ns = [n for n in sub.nodes if g.nodes[n]["kind"] == kind]
        nx.draw_networkx_nodes(sub, pos, nodelist=ns, node_color=color, node_size=2600,
                               node_shape="o", alpha=0.18, ax=ax)
    labels = {n: g.nodes[n]["label"].replace(" (", "\n(").replace(" / ", "/\n")
              for n in sub.nodes}
    for n, (x, y) in pos.items():
        ax.text(x, y, labels[n], ha="center", va="center", fontsize=9.5,
                bbox=dict(boxstyle="round,pad=0.35", fc="white",
                          ec=COLORS[g.nodes[n]["kind"]], lw=1.6))

    handles = [plt.Line2D([], [], color=c, ls=s, lw=2, label=r)
               for r, (c, s) in EDGE_STYLE.items()]
    handles += [plt.Line2D([], [], marker="s", ls="", ms=12, mfc="white", mec=c, mew=2,
                           label=lbl)
                for lbl, c in (("упражнение", COLORS["exercise"]),
                               ("мышца / группа / область", COLORS["muscle"]),
                               ("инвентарь", COLORS["equipment"]),
                               ("сустав", COLORS["joint"]))]
    ax.legend(handles=handles, loc="lower right", fontsize=11, frameon=True)
    ax.set_title("Фрагмент семантической сети предметной области «Планирование тренировок»",
                 fontsize=15)
    ax.axis("off")
    fig.tight_layout()
    fig.savefig(out, dpi=150)
    plt.close(fig)


def draw_ontology_schema(out: Path) -> None:
    """Графическая схема онтологии: классы, иерархия is-a и свойства.

    Верхние классы показаны вложенными в рамку owl:Thing (нотация вложения
    вместо отдельных стрелок is-a к корню).
    """
    fig, ax = plt.subplots(figsize=(17, 11.5))
    ax.set_xlim(0, 17)
    ax.set_ylim(0, 11.5)
    ax.axis("off")

    def box(x, y, text, color, dashed=False, fs=10.5, bold_first=True):
        lines = text.split("\n")
        w = max(len(s) for s in lines) * 0.11 + 0.5
        h = len(lines) * 0.3 + 0.3
        ax.add_patch(FancyBboxPatch((x - w / 2, y - h / 2), w, h,
                                    boxstyle="round,pad=0.05", fc=color, ec="#333333",
                                    lw=1.3, ls="--" if dashed else "-", zorder=2))
        if bold_first and len(lines) > 1:
            ax.text(x, y + h / 2 - 0.3, lines[0], ha="center", va="center", fontsize=fs,
                    weight="bold", zorder=3)
            ax.text(x, y - 0.15, "\n".join(lines[1:]), ha="center", va="center",
                    fontsize=fs, zorder=3)
        else:
            ax.text(x, y, text, ha="center", va="center", fontsize=fs, zorder=3)
        return {"l": x - w / 2, "r": x + w / 2, "t": y + h / 2, "b": y - h / 2,
                "x": x, "y": y}

    def arrow(p1, p2, color="#333333", ls="-", rad=0.0):
        ax.add_patch(FancyArrowPatch(p1, p2, arrowstyle="-|>", mutation_scale=18,
                                     color=color, lw=1.6, ls=ls, zorder=1,
                                     connectionstyle=f"arc3,rad={rad}"))

    def label(x, y, text, color):
        ax.text(x, y, text, ha="center", va="center", fontsize=10, color=color,
                bbox=dict(fc="white", ec="none", pad=1.0), zorder=4)

    # рамка owl:Thing
    ax.add_patch(FancyBboxPatch((0.3, 4.75), 16.4, 5.85, boxstyle="round,pad=0.1",
                                fc="#fafafa", ec="#888888", lw=1.4, zorder=0))
    ax.text(0.55, 10.35, "owl:Thing", fontsize=12, weight="bold", color="#555555")

    ex = box(5.0, 8.75, "Exercise\nУпражнение\nhasDifficulty: int\nneedsEquipment: bool\n"
                        "technique: string", "#cfe0f3")
    eq = box(1.5, 8.75, "Equipment\nИнвентарь", "#fbe0c4")
    bp = box(10.3, 8.75, "BodyPart\nЧасть тела\n(мышца, группа, область)", "#d5ecd0")
    jt = box(10.3, 5.85, "Joint\nСустав", "#f6d0d1")
    co = box(3.3, 5.85, "CompoundExercise\nБазовое", "#cfe0f3")
    iso = box(6.7, 5.85, "IsolationExercise\nИзолирующее", "#cfe0f3")
    box(15.1, 9.4, "FitnessLevel\nУровень подготовки\nmaxDifficulty: int", "#eeeeee")
    box(15.1, 7.75, "TrainingGoal\nЦель", "#eeeeee")
    box(15.1, 6.35, "Split\nСплит", "#eeeeee")

    # is-a
    arrow((co["x"], co["t"]), (co["x"] + 0.6, ex["b"]), color="#777777")
    arrow((iso["x"], iso["t"]), (iso["x"] - 0.6, ex["b"]), color="#777777")
    label(5.0, 6.75, "is-a", "#777777")

    # объектные свойства
    arrow((ex["l"], 8.75), (eq["r"], 8.75), color="#c05f00")
    label((ex["l"] + eq["r"]) / 2, 9.05, "requires-\nEquipment", "#c05f00")
    arrow((ex["r"], 9.0), (bp["l"], 9.0), color="#2b5d8f")
    label((ex["r"] + bp["l"]) / 2, 9.3, "targetsMuscle (функциональное)", "#2b5d8f")
    arrow((ex["r"], 8.2), (jt["l"], jt["y"] + 0.15), color="#b03a2e")
    label(8.3, 7.15, "loadsJoint\n(high / medium / lowLoadOn)", "#b03a2e")
    ax.add_patch(FancyArrowPatch((bp["r"], 8.95), (bp["r"], 8.45), arrowstyle="-|>",
                                 mutation_scale=18, color="#2f7d32", lw=1.6,
                                 connectionstyle="arc3,rad=-1.8", zorder=1))
    ax.text(bp["r"] + 0.55, 8.7, "partOf\n(транзитивное)", fontsize=10, color="#2f7d32",
            va="center")

    # определяемые классы
    ax.text(8.5, 4.3, "Определяемые классы (подклассы Exercise, заполняются ризонером HermiT)",
            ha="center", fontsize=11.5, weight="bold")
    defs = [
        ("LowerBody / UpperBody / Core / Chest /\nBack / Shoulder / Arm / LegExercise",
         "≡ Exercise ⊓ ∃targetsMuscle.(∃partOf.{область тела})"),
        ("BodyweightExercise", "≡ Exercise ⊓ needsEquipment = false"),
        ("Knee / Shoulder / SpineRiskExercise", "≡ Exercise ⊓ ∃highLoadOn.{сустав}"),
        ("AdvancedExercise", "≡ Exercise ⊓ hasDifficulty = 3"),
    ]
    yy = 3.55
    for name, axiom in defs:
        box(4.6, yy, name, "#f3f7fc", dashed=True, fs=10, bold_first=False)
        ax.text(7.9, yy, axiom, va="center", fontsize=11)
        yy -= 0.9 if "\n" not in name else 1.0
    ax.text(8.5, 0.2, "Классы внутри рамки - подклассы owl:Thing (попарно непересекающиеся); "
            "серые стрелки - is-a; цветные - объектные свойства; пунктир - определяемый класс",
            ha="center", fontsize=9.5, color="#555555")
    ax.set_title("Схема онтологии предметной области (OWL 2, файл fitplanner.owl)", fontsize=15)
    fig.tight_layout()
    fig.savefig(out, dpi=150)
    plt.close(fig)


def main() -> None:
    FIG_DIR.mkdir(exist_ok=True)
    kb = TrainingKB()
    g = build_graph(kb)
    kinds = {}
    for _, d in g.nodes(data=True):
        kinds[d["kind"]] = kinds.get(d["kind"], 0) + 1
    rels = {}
    for _, _, d in g.edges(data=True):
        rels[d["rel"]] = rels.get(d["rel"], 0) + 1
    print(f"Полная семантическая сеть: вершин {g.number_of_nodes()}, дуг {g.number_of_edges()}")
    print("  вершины по типам:", kinds)
    print("  дуги по отношениям:", rels)
    hubs = sorted(((g.in_degree(n), g.nodes[n]["label"]) for n in g.nodes
                   if g.nodes[n]["kind"] != "exercise"), reverse=True)[:5]
    print("  самые связанные понятия (входящие дуги):", hubs)
    draw_fragment(g, FIG_DIR / "semantic_net.png")
    draw_ontology_schema(FIG_DIR / "ontology_schema.png")
    print("Сохранено: figures/semantic_net.png, figures/ontology_schema.png")


if __name__ == "__main__":
    main()
