"""Shared look for output workbooks: headers, number formats, bar charts."""
from openpyxl.chart import BarChart, Reference
from openpyxl.chart.label import DataLabelList
from openpyxl.chart.shapes import GraphicalProperties
from openpyxl.drawing.line import LineProperties
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

INK, MUTE, LINE = "1F2933", "6B7785", "D9DFE5"
SERIES = ("257DE0", "F47230", "00B894", "F2A600")  # fixed order, colour-blind safe
# Excel shows "," as the thousands separator of the user's own locale.
RUB, INT, PCT, DATE = '#,##0 "₽"', "#,##0", "0.0%", "dd.mm.yyyy"
# Chart labels lose the first separator of a 7-digit number with "#,##0", so spaces are explicit.
RUB_LABEL = '[>=1000000]#\\ ###\\ ##0" ₽";[>=1000]#\\ ##0" ₽";0" ₽"'
INT_LABEL = "[>=1000000]#\\ ###\\ ##0;[>=1000]#\\ ##0;0"
FONT = "Calibri"
thin = Side(style="thin", color=LINE)


def fill(color):
    # conditional formatting takes the colour from bgColor, ordinary cells from fgColor
    return PatternFill("solid", fgColor=color, bgColor=color)


def title(ws, text, sub="", row=1, col=1):
    ws.cell(row, col, text).font = Font(name=FONT, size=20, bold=True, color=INK)
    ws.cell(row + 1, col, sub).font = Font(name=FONT, size=11, color=MUTE)
    ws.row_dimensions[row].height = 30


def header(ws, row, titles, col=1, color="1E6E43", right=99):
    """Columns from index `right` hold numbers and are aligned like them."""
    for i, t in enumerate(titles):
        c = ws.cell(row, col + i, t)
        c.font = Font(name=FONT, bold=True, color="FFFFFF")
        c.fill = fill(color)
        c.alignment = Alignment(horizontal="right" if i >= right else "left", vertical="center", wrap_text=True)
    ws.row_dimensions[row].height = 32


def rows(ws, top, data, formats=(), col=1, border=True):
    """Writes data rows, formats is a list of number formats by column."""
    for r, line in enumerate(data):
        for i, v in enumerate(line):
            c = ws.cell(top + r, col + i, v)
            if i < len(formats) and formats[i]:
                c.number_format = formats[i]
            if border:
                c.border = Border(bottom=thin)
    return top + len(data) - 1


def widths(ws, *w, start=1):
    for i, v in enumerate(w):
        ws.column_dimensions[get_column_letter(start + i)].width = v


def freeze(ws, cell, last_row, last_col, top=1):
    ws.freeze_panes = cell
    ws.auto_filter.ref = f"A{top}:{get_column_letter(last_col)}{last_row}"


def kpi(ws, row, col, name, value, fmt=INT, span=2):
    """A number tile: small caption, large value."""
    ws.merge_cells(start_row=row, start_column=col, end_row=row, end_column=col + span - 1)
    ws.merge_cells(start_row=row + 1, start_column=col, end_row=row + 1, end_column=col + span - 1)
    for r in (row, row + 1):
        for i in range(span):
            ws.cell(r, col + i).fill = fill("EEF5F1")
    a, b = ws.cell(row, col, name), ws.cell(row + 1, col, value)
    a.font = Font(name=FONT, size=11, color=MUTE)
    a.alignment = b.alignment = Alignment(horizontal="left", vertical="center", indent=1)
    b.font = Font(name=FONT, size=20, bold=True, color=INK)
    b.number_format = fmt
    ws.row_dimensions[row].height = 22
    ws.row_dimensions[row + 1].height = 34


def bars(ws, anchor, name, data, cats, horizontal=False, colors=SERIES, size=(16, 8), labels=None, fmt=None, gap=60, legend=None, top=None):
    """data and cats are openpyxl References, data includes the header row.
    top is the largest value: it leaves room for the label of the longest bar."""
    ch = BarChart()
    ch.type = "bar" if horizontal else "col"
    ch.title = name
    ch.title.overlay = False
    ch.roundedCorners = False
    ch.graphical_properties = GraphicalProperties(ln=LineProperties(noFill=True))
    ch.add_data(data, titles_from_data=True)
    ch.set_categories(cats)
    ch.gapWidth = gap
    ch.width, ch.height = size
    for s, color in zip(ch.series, colors):
        s.graphicalProperties = GraphicalProperties(solidFill=color)
        s.graphicalProperties.line = LineProperties(noFill=True)
        s.invertIfNegative = False
    ch.x_axis.delete = ch.y_axis.delete = False  # openpyxl hides axes otherwise
    ch.y_axis.majorGridlines.spPr = GraphicalProperties(ln=LineProperties(solidFill="E6EAEE"))
    ch.y_axis.number_format = ch.y_axis.numFmt.formatCode = fmt or INT
    ch.y_axis.numFmt.sourceLinked = False
    ch.x_axis.graphicalProperties = GraphicalProperties(ln=LineProperties(solidFill="B8C1CA"))
    ch.y_axis.graphicalProperties = GraphicalProperties(ln=LineProperties(noFill=True))
    if top:
        ch.y_axis.scaling.max = top * 1.2
    if horizontal:
        ch.x_axis.scaling.orientation = "maxMin"  # first row on top
        ch.y_axis.delete = bool(labels)
        if labels:
            ch.y_axis.majorGridlines = None
    if labels:
        ch.dataLabels = DataLabelList()
        ch.dataLabels.showVal = True
        for k in ("showSerName", "showCatName", "showLegendKey", "showPercent"):
            setattr(ch.dataLabels, k, False)
        ch.dataLabels.numFmt = labels
        plain = ch.dataLabels.to_tree

        def own_format(*a, **k):  # without sourceLinked="0" Excel takes the format of the cells
            tree = plain(*a, **k)
            tree.find("numFmt").set("sourceLinked", "0")
            return tree
        ch.dataLabels.to_tree = own_format
    if legend:
        ch.legend.position = legend
        ch.legend.overlay = False
    else:
        ch.legend = None
    ws.add_chart(ch, anchor)
    return ch


def ref(ws, c1, r1, c2=None, r2=None):
    return Reference(ws, min_col=c1, min_row=r1, max_col=c2 or c1, max_row=r2 or r1)
