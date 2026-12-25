"""Prints the 'Сводка' sheet of books.xlsx as a console table."""
import sys

from openpyxl import load_workbook

ws = load_workbook(sys.argv[1] if len(sys.argv) > 1 else "books.xlsx", read_only=True)["Сводка"]
print(f"{'Категория':<23}{'Товаров':>7}{'Цена, £':>9}{'Рейтинг':>9}")
for i, (name, count, price, rating) in enumerate(ws.iter_rows(min_row=2, values_only=True)):
    if i == 10:
        break
    print(f"{name:<23}{count:>7}{price:>9}{rating:>9}")
