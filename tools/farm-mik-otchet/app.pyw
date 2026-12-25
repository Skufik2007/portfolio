"""Окно для сотрудника: выбрать реестр СДЭК из письма и получить отчет xlsx.

Вся логика в otchet.py, здесь только кнопки и вывод итогов.
"""
import os
import re
import threading
import tkinter as tk
from datetime import date
from pathlib import Path
from tkinter import filedialog, messagebox, simpledialog

import otchet


class App:
    def __init__(self, root):
        self.root = root
        self.out = None
        root.title("Отчет СДЭК - ФАРМ-МИК")
        root.geometry("640x420")
        root.minsize(480, 300)

        top = tk.Frame(root, padx=12, pady=12)
        top.pack(fill="x")
        self.load_btn = tk.Button(top, text="Загрузить реестр СДЭК", font=("Arial", 12, "bold"),
                                  padx=12, pady=6, command=self.choose)
        self.load_btn.pack(side="left")
        self.open_btn = tk.Button(top, text="Открыть отчет", font=("Arial", 11), padx=10, pady=6,
                                  state="disabled", command=lambda: os.startfile(self.out))
        self.open_btn.pack(side="left", padx=(12, 0))
        tk.Button(top, text="Папка с отчетами", font=("Arial", 11), padx=10, pady=6,
                  command=self.open_folder).pack(side="left", padx=(12, 0))

        self.log = tk.Text(root, font=("Arial", 11), wrap="word", padx=8, pady=8, state="disabled")
        self.log.pack(fill="both", expand=True, padx=12, pady=(0, 12))
        self.say("Нажмите \"Загрузить реестр СДЭК\" и выберите файл xlsx из письма СДЭК.")

    def say(self, text, clear=True):
        self.log.config(state="normal")
        if clear:
            self.log.delete("1.0", "end")
        self.log.insert("end", text + "\n")
        self.log.config(state="disabled")

    def open_folder(self):
        folder = otchet.HERE / "отчеты"
        folder.mkdir(exist_ok=True)
        os.startfile(folder)

    def choose(self):
        path = filedialog.askopenfilename(title="Реестр СДЭК",
                                          filetypes=[("Excel", "*.xlsx"), ("Все файлы", "*.*")])
        if not path:
            return
        title_date = None
        if not re.search(r"\d{1,2}[._]\d{1,2}[._]\d{2,4}", Path(path).stem):
            title_date = simpledialog.askstring(
                "Дата отчета", "В имени файла нет даты. Дата для заголовка отчета (дд.мм.гг):",
                initialvalue=date.today().strftime("%d.%m.%y"), parent=self.root)
            if not title_date:
                return
        self.load_btn.config(state="disabled")
        self.open_btn.config(state="disabled")
        self.say(f"Файл: {Path(path).name}\nЗапрашиваю заказы в СДЭК, подождите...")
        threading.Thread(target=self.work, args=(path, title_date), daemon=True).start()

    def work(self, path, title_date):
        try:
            out, summary, warnings = otchet.make_report(otchet.load_config(), path, title_date)
        except Exception as e:  # покажем сотруднику любую ошибку, а не закроем окно молча
            self.root.after(0, self.failed, f"{type(e).__name__}: {e}" if not isinstance(e, RuntimeError) else str(e))
            return
        self.root.after(0, self.done, out, summary, warnings)

    def done(self, out, summary, warnings):
        self.out = out
        text = "\n".join(summary)
        if warnings:
            text += "\n\nПроверьте вручную:\n" + "\n".join(" - " + w for w in warnings)
        text += f"\n\nОтчет сохранен: {out}"
        self.say(text)
        self.load_btn.config(state="normal")
        self.open_btn.config(state="normal")

    def failed(self, message):
        self.say("Отчет не сделан.\n\n" + message)
        self.load_btn.config(state="normal")
        messagebox.showerror("Ошибка", message, parent=self.root)


if __name__ == "__main__":
    root = tk.Tk()
    App(root)
    root.mainloop()
