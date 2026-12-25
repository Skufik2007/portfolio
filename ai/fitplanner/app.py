"""Графический интерфейс системы планирования тренировок (tkinter).

Запуск: py app.py
"""
from __future__ import annotations

import tkinter as tk
from tkinter import messagebox, ttk

from kb_bridge import EQUIPMENT, GOALS, JOINTS, LEVELS, SEVERITIES, Profile, TrainingKB

NO_INJURY = "нет"
FONT = ("Segoe UI", 10)
FONT_BOLD = ("Segoe UI", 10, "bold")
FONT_TITLE = ("Segoe UI", 13, "bold")
MONO = ("Consolas", 10)


class App(tk.Tk):
    def __init__(self) -> None:
        super().__init__()
        self.title("FitPlanner - интеллектуальная система планирования тренировок")
        self.geometry("1280x880")
        self.minsize(1100, 650)
        self.option_add("*Font", FONT)

        style = ttk.Style(self)
        style.theme_use("clam")
        style.configure("Treeview", rowheight=24, font=FONT)
        style.configure("Treeview.Heading", font=FONT_BOLD)
        style.configure("Accent.TButton", font=FONT_BOLD)
        style.configure("TLabelframe.Label", font=FONT_BOLD)

        self.kb = TrainingKB()
        self.rec = None
        self.tree_ex: dict[str, str] = {}  # id строки дерева -> id упражнения

        self._build_form()
        self._build_tabs()
        self.status = ttk.Label(self, text="Заполните анкету и нажмите «Составить программу»",
                                anchor="w", relief="sunken", padding=(8, 2))
        self.status.grid(row=1, column=0, columnspan=2, sticky="ew")
        self.columnconfigure(1, weight=1)
        self.rowconfigure(0, weight=1)

    def _build_form(self) -> None:
        f = ttk.Frame(self, padding=10)
        f.grid(row=0, column=0, sticky="ns")
        ttk.Label(f, text="Анкета", font=FONT_TITLE).pack(anchor="w", pady=(0, 6))

        box = ttk.LabelFrame(f, text="Цель и режим", padding=6)
        box.pack(fill="x", pady=3)
        self.level = tk.StringVar(value=LEVELS["beginner"])
        ttk.Label(box, text="Уровень (самооценка):").grid(row=0, column=0, sticky="w")
        ttk.Combobox(box, textvariable=self.level, values=list(LEVELS.values()),
                     state="readonly", width=24).grid(row=0, column=1, pady=2)
        self.goal = tk.StringVar(value=GOALS["hypertrophy"])
        ttk.Label(box, text="Цель:").grid(row=1, column=0, sticky="w")
        ttk.Combobox(box, textvariable=self.goal, values=list(GOALS.values()),
                     state="readonly", width=24).grid(row=1, column=1, pady=2)
        self.days = tk.IntVar(value=3)
        ttk.Label(box, text="Тренировок в неделю:").grid(row=2, column=0, sticky="w")
        ttk.Spinbox(box, from_=1, to=7, textvariable=self.days, width=6,
                    state="readonly").grid(row=2, column=1, sticky="w", pady=2)
        self.age = tk.IntVar(value=25)
        ttk.Label(box, text="Возраст:").grid(row=3, column=0, sticky="w")
        ttk.Spinbox(box, from_=10, to=100, textvariable=self.age, width=6).grid(
            row=3, column=1, sticky="w", pady=2)

        box = ttk.LabelFrame(f, text="Тесты для ML-оценки уровня", padding=6)
        box.pack(fill="x", pady=3)
        self.use_tests = tk.BooleanVar(value=False)
        ttk.Checkbutton(box, text="Учесть результаты тестов (гибридный вывод)",
                        variable=self.use_tests).grid(row=0, column=0, columnspan=4,
                                                      sticky="w")
        self.tests = {}
        defaults = {"experience_months": 6, "pushups": 20, "pullups": 3,
                    "plank_sec": 60, "bmi": 23.0}
        short = {"experience_months": "Стаж, мес.", "pushups": "Отжимания",
                 "pullups": "Подтягивания", "plank_sec": "Планка, с", "bmi": "ИМТ"}
        for i, (key, val) in enumerate(defaults.items()):
            var = tk.DoubleVar(value=val) if key == "bmi" else tk.IntVar(value=val)
            r, c = 1 + i // 2, (i % 2) * 2
            ttk.Label(box, text=short[key] + ":").grid(row=r, column=c, sticky="w")
            ttk.Spinbox(box, from_=0, to=600, increment=0.5 if key == "bmi" else 1,
                        textvariable=var, width=6).grid(row=r, column=c + 1, sticky="w",
                                                        padx=(2, 8), pady=1)
            self.tests[key] = var

        box = ttk.LabelFrame(f, text="Доступный инвентарь", padding=6)
        box.pack(fill="x", pady=3)
        self.equip = {k: tk.BooleanVar(value=False) for k in EQUIPMENT}
        for i, (key, name) in enumerate(EQUIPMENT.items()):
            ttk.Checkbutton(box, text=name, variable=self.equip[key]).grid(
                row=i // 2, column=i % 2, sticky="w", padx=(0, 10))

        box = ttk.LabelFrame(f, text="Травмы и ограничения", padding=6)
        box.pack(fill="x", pady=3)
        self.injury = {}
        values = [NO_INJURY] + list(SEVERITIES.values())
        for i, (key, name) in enumerate(JOINTS.items()):
            ttk.Label(box, text=name + ":").grid(row=i, column=0, sticky="w")
            var = tk.StringVar(value=NO_INJURY)
            ttk.Combobox(box, textvariable=var, values=values, state="readonly",
                         width=12).grid(row=i, column=1, pady=1)
            self.injury[key] = var

        ttk.Button(f, text="Составить программу", style="Accent.TButton",
                   command=self.run).pack(fill="x", pady=(10, 3))
        ttk.Button(f, text="Сбросить анкету", command=self.reset_form).pack(fill="x")

    def reset_form(self) -> None:
        self.level.set(LEVELS["beginner"])
        self.use_tests.set(False)
        self.goal.set(GOALS["hypertrophy"])
        self.days.set(3)
        self.age.set(25)
        for v in self.equip.values():
            v.set(False)
        for v in self.injury.values():
            v.set(NO_INJURY)

    def read_profile(self) -> Profile:
        goal = next(k for k, v in GOALS.items() if v == self.goal.get())
        sev_by_name = {v: k for k, v in SEVERITIES.items()}
        injuries = {j: sev_by_name[v.get()] for j, v in self.injury.items()
                    if v.get() != NO_INJURY}
        level = next(k for k, v in LEVELS.items() if v == self.level.get())
        try:
            tests = ({k: float(v.get()) for k, v in self.tests.items()}
                     if self.use_tests.get() else None)
            days, age = int(self.days.get()), int(self.age.get())
        except (tk.TclError, ValueError):
            raise ValueError("Числовые поля анкеты заполнены некорректно")
        return Profile(level=level, goal=goal, days=days, age=age,
                       equipment=[k for k, v in self.equip.items() if v.get()],
                       injuries=injuries, tests=tests)

    def _build_tabs(self) -> None:
        self.nb = ttk.Notebook(self)
        self.nb.grid(row=0, column=1, sticky="nsew", padx=(0, 10), pady=10)

        # Программа
        tab = ttk.Frame(self.nb, padding=8)
        self.nb.add(tab, text="Программа на неделю")
        self.header = ttk.Label(tab, text="Программа ещё не составлена", font=FONT_TITLE)
        self.header.pack(anchor="w")
        self.subheader = ttk.Label(tab, text="")
        self.subheader.pack(anchor="w", pady=(0, 6))

        pane = ttk.PanedWindow(tab, orient="vertical")
        pane.pack(fill="both", expand=True)
        frame = ttk.Frame(pane)
        cols = ("sets", "reps", "rest", "muscle")
        self.tree = ttk.Treeview(frame, columns=cols, show="tree headings")
        self.tree.heading("#0", text="День / упражнение")
        self.tree.heading("sets", text="Подходы")
        self.tree.heading("reps", text="Повторы")
        self.tree.heading("rest", text="Отдых")
        self.tree.heading("muscle", text="Основная мышца")
        self.tree.column("#0", width=380)
        for c, w in (("sets", 80), ("reps", 90), ("rest", 90), ("muscle", 300)):
            self.tree.column(c, width=w, anchor="center")
        self.tree.tag_configure("day", font=FONT_BOLD, background="#e8eef7")
        self.tree.tag_configure("section", foreground="#555555")
        self.tree.tag_configure("note", foreground="#b03a2e")
        sb = ttk.Scrollbar(frame, orient="vertical", command=self.tree.yview)
        self.tree.configure(yscrollcommand=sb.set)
        self.tree.pack(side="left", fill="both", expand=True)
        sb.pack(side="right", fill="y")
        self.tree.bind("<<TreeviewSelect>>", self.on_select)
        pane.add(frame, weight=3)

        why = ttk.LabelFrame(pane, text="Почему это упражнение? (выберите строку в таблице)",
                             padding=6)
        self.why_text = tk.Text(why, height=8, wrap="word", font=FONT, relief="flat",
                                background="#fbfbfb")
        self.why_text.pack(fill="both", expand=True)
        pane.add(why, weight=1)

        # Ход вывода
        tab = ttk.Frame(self.nb, padding=8)
        self.nb.add(tab, text="Ход логического вывода")
        ttk.Label(tab, text="Сработавшие продукционные правила (прямой вывод)",
                  font=FONT_TITLE).pack(anchor="w", pady=(0, 6))
        self.rules = tk.Text(tab, wrap="word", font=FONT, background="#fbfbfb", height=14,
                             spacing1=3, spacing3=3)
        self.rules.tag_configure("id", font=FONT_BOLD, foreground="#2b5d8f")
        self.rules.tag_configure("hybrid", background="#fff4d6")
        self.rules.pack(fill="both", expand=True)
        ml = ttk.LabelFrame(tab, text="ML-оценка уровня по тестам (дерево решений)", padding=6)
        ml.pack(fill="x", pady=(8, 0))
        self.ml_text = tk.Text(ml, height=7, wrap="word", font=FONT, relief="flat",
                               background="#fbfbfb")
        self.ml_text.pack(fill="x")

        # Объяснение упражнения
        tab = ttk.Frame(self.nb, padding=8)
        self.nb.add(tab, text="Объяснения (обратный вывод)")
        top = ttk.Frame(tab)
        top.pack(fill="x")
        ttk.Label(top, text="Упражнение:").pack(side="left")
        self.ex_list = self.kb.all_exercises()
        self.ex_var = tk.StringVar()
        ttk.Combobox(top, textvariable=self.ex_var, values=[n for _, n in self.ex_list],
                     state="readonly", width=48).pack(side="left", padx=6)
        ttk.Button(top, text="Объяснить", command=self.explain_selected).pack(side="left")
        self.explain_text = tk.Text(tab, wrap="none", font=MONO, background="#fbfbfb")
        self.explain_text.pack(fill="both", expand=True, pady=(8, 0))

        # Периодизация
        tab = ttk.Frame(self.nb, padding=8)
        self.nb.add(tab, text="Периодизация")
        ttk.Label(tab, text="Прогрессия нагрузки по неделям (рекурсивное правило progression/2)",
                  font=FONT_TITLE).pack(anchor="w", pady=(0, 6))
        prog = ttk.Treeview(tab, columns=("w", "k", "pct", "phase"), show="headings", height=13)
        for c, t, w in (("w", "Неделя", 90), ("k", "Коэффициент", 120),
                        ("pct", "Рабочий вес, % от 1-й недели", 230), ("phase", "Фаза", 300)):
            prog.heading(c, text=t)
            prog.column(c, width=w, anchor="center")
        for w, k, phase in self.kb.progression():
            prog.insert("", "end", values=(w, f"{k:.3f}", f"{k * 100:.1f} %", phase))
        prog.pack(anchor="w")
        ttk.Label(tab, wraplength=900, justify="left", text=(
            "Недели 1-3 мезоцикла: рабочий вес растёт на 5 % в неделю (принцип прогрессии). "
            "Каждая 4-я неделя разгрузочная: вес снижается на 30 % для восстановления. "
            "После разгрузки нагрузка возвращается к прежнему уровню с прибавкой 2,5 %."
        )).pack(anchor="w", pady=8)

    def run(self) -> None:
        try:
            profile = self.read_profile()
            self.rec = self.kb.recommend(profile)
        except (ValueError, RuntimeError) as exc:
            messagebox.showerror("Ошибка", str(exc))
            return
        self._set_text(self.why_text, "")
        self.show_plan()
        self.show_rules()
        self.status.config(text=f"Программа составлена за {self.rec.elapsed_ms:.1f} мс. "
                                f"Тренировочных дней: {len(self.rec.days)}")

    def show_plan(self) -> None:
        rec = self.rec
        self.tree.delete(*self.tree.get_children())
        self.tree_ex.clear()
        self.header.config(text=f"Сплит: {rec.split_name}")
        rec_text = ("одна мышца не нагружается два дня подряд" if rec.recovery_ok
                    else "есть мышцы, нагружаемые два дня подряд")
        fmt = "круговой формат" if rec.circuit else "классические подходы"
        self.subheader.config(text=f"Уровень: {rec.level_name}. Проверка восстановления: "
                                    f"{rec_text}; {fmt}")

        for d in rec.days:
            day = self.tree.insert("", "end", text=f"{d.weekday}: {d.name}",
                                   open=True, tags=("day",))
            w = self.tree.insert(day, "end", text="Разминка", open=False, tags=("section",))
            for t, m in d.warmup:
                self.tree.insert(w, "end", text=t, values=("", "", f"{m} мин", ""))
            title = "Основная часть" + (" (круговая)" if rec.circuit else "")
            main = self.tree.insert(day, "end", text=title, open=True, tags=("section",))
            for e in d.exercises:
                rest = "по кругу" if rec.circuit else f"{e.rest} с"
                iid = self.tree.insert(main, "end", text=e.name,
                                       values=(e.sets, e.reps, rest, e.muscle))
                self.tree_ex[iid] = e.id
            c = self.tree.insert(day, "end", text="Заминка", open=False, tags=("section",))
            for t, s in d.cooldown:
                self.tree.insert(c, "end", text=t, values=("", "", f"{s} с" if s else "", ""))
            for n in d.notes:
                self.tree.insert(day, "end", text="! " + n, tags=("note",))

    def show_rules(self) -> None:
        self.rules.config(state="normal")
        self.rules.delete("1.0", "end")
        for n, (rid, text) in enumerate(self.rec.rules, 1):
            tags = ("hybrid",) if rid.startswith("r00") else ()
            self.rules.insert("end", f"{n}. [{rid}] ", ("id",) + tags)
            self.rules.insert("end", text + "\n", tags)
        self.rules.config(state="disabled")
        ml = self.rec.ml
        if ml is None:
            txt = ("Тесты не пройдены: уровень взят из анкеты. Отметьте «Учесть результаты "
                   "тестов», чтобы модель оценила уровень и правила r00_* сопоставили её "
                   "прогноз с самооценкой.")
        else:
            txt = (f"Прогноз модели: {LEVELS[ml.level]} (уверенность {ml.confidence} %)\n"
                   "Путь по дереву решений:\n" + "\n".join("  " + p for p in ml.path)
                   + f"\nИтоговый уровень после продукционных правил: {self.rec.level_name}")
        self._set_text(self.ml_text, txt)

    def on_select(self, _event=None) -> None:
        sel = self.tree.selection()
        if not sel or sel[0] not in self.tree_ex:
            return
        info = self.kb.explain(self.tree_ex[sel[0]])
        lines = [f"{info['name']} ({info['type']}, сложность {info['difficulty']})",
                 f"Техника: {info['technique']}", ""]
        if info["choice"]:
            lines.append(info["choice"])
        lines += info["reasons"]
        self._set_text(self.why_text, "\n".join(lines))

    def explain_selected(self) -> None:
        if self.rec is None:
            messagebox.showinfo("Объяснение", "Сначала составьте программу по анкете")
            return
        name = self.ex_var.get()
        ex_id = next((i for i, n in self.ex_list if n == name), None)
        if ex_id is None:
            return
        info = self.kb.explain(ex_id)
        verdict = "ПОДХОДИТ" if info["suitable"] else "НЕ ПОДХОДИТ"
        text = [f"Упражнение: {info['name']}", f"Вердикт: {verdict}", "",
                "Обоснование:"] + ["  " + r for r in info["reasons"]]
        self._set_text(self.explain_text, "\n".join(text))

    @staticmethod
    def _set_text(widget: tk.Text, text: str) -> None:
        widget.config(state="normal")
        widget.delete("1.0", "end")
        widget.insert("1.0", text)
        widget.config(state="disabled")


if __name__ == "__main__":
    try:  # чёткий интерфейс на мониторах с масштабированием
        import ctypes
        ctypes.windll.shcore.SetProcessDpiAwareness(1)
    except Exception:
        pass
    App().mainloop()
