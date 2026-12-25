"""Построение OWL-онтологии предметной области из базы знаний Prolog.

Факты читаются из knowledge.pl через PySWIP (единый источник знаний),
переводятся в классы, свойства и индивиды OWL 2 (Owlready2),
затем онтология классифицируется ризонером HermiT и сохраняется
в fitplanner.owl (файл открывается в Protégé).

Запуск: py ontology.py
"""
from __future__ import annotations

import types
from pathlib import Path

from owlready2 import (AllDisjoint, DataProperty, FunctionalProperty, ObjectProperty,
                       Thing, TransitiveProperty, get_ontology, locstr, sync_reasoner)

from kb_bridge import TrainingKB

BASE_DIR = Path(__file__).resolve().parent
OWL_FILE = BASE_DIR / "fitplanner.owl"
IRI = "http://example.org/fitplanner.owl#"


def build(kb: TrainingKB):
    q = kb._all
    onto = get_ontology(IRI)

    with onto:
        # Классы
        class Exercise(Thing): pass
        class CompoundExercise(Exercise): pass
        class IsolationExercise(Exercise): pass
        class BodyPart(Thing): pass
        class Equipment(Thing): pass
        class Joint(Thing): pass
        class FitnessLevel(Thing): pass
        class TrainingGoal(Thing): pass
        class Split(Thing): pass
        AllDisjoint([Exercise, BodyPart, Equipment, Joint, FitnessLevel, TrainingGoal, Split])
        AllDisjoint([CompoundExercise, IsolationExercise])

        # Свойства
        class targetsMuscle(Exercise >> BodyPart, FunctionalProperty): pass
        class partOf(BodyPart >> BodyPart, TransitiveProperty): pass
        class requiresEquipment(Exercise >> Equipment): pass
        class loadsJoint(Exercise >> Joint): pass
        class highLoadOn(loadsJoint): pass
        class mediumLoadOn(loadsJoint): pass
        class lowLoadOn(loadsJoint): pass
        class hasDifficulty(Exercise >> int, FunctionalProperty): pass
        class needsEquipment(Exercise >> bool, FunctionalProperty): pass
        class technique(Exercise >> str, FunctionalProperty): pass
        class maxDifficulty(FitnessLevel >> int, FunctionalProperty): pass

        # Индивиды
        parts = {}
        for r in q("body_part(Id, N)"):
            parts[r["Id"]] = BodyPart(r["Id"], label=[locstr(r["N"], "ru")])
        for r in q("part_of(X, Y)"):
            parts[r["X"]].partOf.append(parts[r["Y"]])

        equip = {r["Id"]: Equipment(r["Id"], label=[locstr(r["N"], "ru")])
                 for r in q("equipment(Id, N)")}
        joints = {r["Id"]: Joint(r["Id"], label=[locstr(r["N"], "ru")])
                  for r in q("joint(Id, N)")}
        for r in q("level(Id, N, _, Max)"):
            FitnessLevel(r["Id"], label=[locstr(r["N"], "ru")], maxDifficulty=r["Max"])
        for r in q("goal(Id, N)"):
            TrainingGoal(r["Id"], label=[locstr(r["N"], "ru")])
        for r in q("split(Id, N)"):
            Split(r["Id"], label=[locstr(r["N"], "ru")])

        load_prop = {"high": "highLoadOn", "medium": "mediumLoadOn", "low": "lowLoadOn"}
        for r in q("exercise(Id, N, M, Mech, D)"):
            cls = CompoundExercise if r["Mech"] == "compound" else IsolationExercise
            ex = cls(r["Id"], label=[locstr(r["N"], "ru")])
            ex.targetsMuscle = parts[r["M"]]
            ex.hasDifficulty = r["D"]
            req = q(f"requires({r['Id']}, L)")[0]["L"]
            ex.requiresEquipment = [equip[str(e)] for e in req]
            ex.needsEquipment = bool(req)
            tech = q(f"technique({r['Id']}, T)")
            if tech:
                ex.technique = tech[0]["T"]
            for s in q(f"stress({r['Id']}, J, S)"):
                getattr(ex, load_prop[s["S"]]).append(joints[s["J"]])

        # Определяемые классы (для ризонера)
        def region_class(name, region):
            c = types.new_class(name, (Exercise,))
            c.equivalent_to = [Exercise & targetsMuscle.some(partOf.value(parts[region]))]
            return c

        region_class("LowerBodyExercise", "lower_body")
        region_class("UpperBodyExercise", "upper_body")
        region_class("CoreExercise", "core")
        region_class("ChestExercise", "chest")
        region_class("BackExercise", "back")
        region_class("ShoulderExercise", "shoulders")
        region_class("ArmExercise", "arms")
        region_class("LegExercise", "legs")

        class BodyweightExercise(Exercise):
            equivalent_to = [Exercise & needsEquipment.value(False)]
        class KneeRiskExercise(Exercise):
            equivalent_to = [Exercise & highLoadOn.value(joints["knee"])]
        class ShoulderRiskExercise(Exercise):
            equivalent_to = [Exercise & highLoadOn.value(joints["shoulder"])]
        class SpineRiskExercise(Exercise):
            equivalent_to = [Exercise & highLoadOn.value(joints["spine"])]
        class AdvancedExercise(Exercise):
            equivalent_to = [Exercise & hasDifficulty.value(3)]

    return onto


def verify(onto, kb: TrainingKB) -> list[str]:
    """Сверка классификации ризонера с выводом Prolog по targets/2."""
    report = []
    pairs = [("LowerBodyExercise", "lower_body"), ("UpperBodyExercise", "upper_body"),
             ("CoreExercise", "core"), ("ChestExercise", "chest"), ("BackExercise", "back"),
             ("ShoulderExercise", "shoulders"), ("ArmExercise", "arms"), ("LegExercise", "legs")]
    for cls_name, region in pairs:
        owl = {i.name for i in onto[cls_name].instances()}
        pl = {r["E"] for r in kb._all(f"targets(E, {region})")}
        status = "совпадает" if owl == pl else f"РАСХОЖДЕНИЕ: {sorted(owl ^ pl)}"
        report.append(f"{cls_name:<20} OWL: {len(owl):>2}  Prolog: {len(pl):>2}  -> {status}")
    return report


def main() -> None:
    kb = TrainingKB()
    onto = build(kb)
    n_ind = len(list(onto.individuals()))
    print(f"Классов: {len(list(onto.classes()))}, "
          f"объектных свойств: {len(list(onto.object_properties()))}, "
          f"свойств-данных: {len(list(onto.data_properties()))}, индивидов: {n_ind}")

    with onto:
        sync_reasoner(infer_property_values=True, debug=0)  # HermiT
    print("Ризонер HermiT: онтология непротиворечива, классификация выполнена\n")

    for name in ("BodyweightExercise", "KneeRiskExercise", "ShoulderRiskExercise",
                 "SpineRiskExercise", "AdvancedExercise"):
        inst = sorted(i.label.first() for i in onto[name].instances())
        print(f"{name} ({len(inst)}): {', '.join(inst)}")

    quads = onto["quads"]
    print("\nТранзитивность partOf: quads ->",
          ", ".join(sorted(p.name for p in quads.partOf)))

    print("\nСверка с Prolog (targets/2):")
    for line in verify(onto, kb):
        print("  " + line)

    onto.save(file=str(OWL_FILE), format="rdfxml")
    print(f"\nСохранено: {OWL_FILE.name}")


if __name__ == "__main__":
    main()
