"""PDF and Excel exports for hallmark dispatch sheets."""

from io import BytesIO
from html import escape
from typing import Iterable

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def _piece_rows(dispatch: dict) -> Iterable[dict]:
    for item in dispatch.get("items") or []:
        piece_count = max(1, int(item.get("piece_count") or 1))
        returned = item.get("returned_huids") or []
        for index in range(piece_count):
            piece = returned[index] if index < len(returned) else {}
            yield {
                "photo_url": item.get("image_url") if str(item.get("image_url") or "").startswith(("http://", "https://")) else "",
                "tag": item.get("tag_number"),
                "item": item.get("item_name") or item.get("category") or "",
                "category": item.get("category") or "",
                "purity": " / ".join(filter(None, [item.get("purity"), item.get("touch")])),
                "piece": f"{index + 1}/{piece_count}",
                "gross": float(item.get("gross_weight_grams") or 0),
                "net": float(item.get("net_weight_grams") or 0),
                "actual": piece.get("weight_grams") or "",
                "huid": piece.get("huid") or "",
                "issue_date": piece.get("issue_date") or "",
            }


def _summary(dispatch: dict) -> tuple[int, int, float, float]:
    items = dispatch.get("items") or []
    return (
        len(items),
        sum(max(1, int(item.get("piece_count") or 1)) for item in items),
        round(sum(float(item.get("gross_weight_grams") or 0) for item in items), 3),
        round(sum(float(item.get("net_weight_grams") or 0) for item in items), 3),
    )


def generate_hallmark_dispatch_pdf(dispatch: dict) -> bytes:
    output = BytesIO()
    doc = SimpleDocTemplate(
        output,
        pagesize=landscape(A4),
        rightMargin=9 * mm,
        leftMargin=9 * mm,
        topMargin=9 * mm,
        bottomMargin=9 * mm,
        title=f"Hallmark Dispatch {dispatch.get('dispatch_number', '')}",
    )
    styles = getSampleStyleSheet()
    small = ParagraphStyle("DispatchSmall", parent=styles["BodyText"], fontSize=7, leading=8.5)
    title = ParagraphStyle("DispatchTitle", parent=styles["Title"], fontSize=15, leading=18, textColor=colors.HexColor("#5C0E1B"))
    centre = dispatch.get("centre") or {}
    item_count, piece_count, gross, net = _summary(dispatch)
    story = [
        Paragraph("NAVRANG JEWELLERS - HALLMARK DISPATCH", title),
        Spacer(1, 3 * mm),
        Table([
            ["Dispatch", dispatch.get("dispatch_number", ""), "Date", dispatch.get("dispatch_date", ""), "Status", str(dispatch.get("status", "")).replace("_", " ").title()],
            ["Centre", centre.get("name", ""), "Phone", centre.get("phone", ""), "Reference", dispatch.get("reference") or ""],
            ["Address", Paragraph(centre.get("address", ""), small), "Batches", Paragraph(", ".join(dispatch.get("batch_ids") or []), small), "Totals", f"{item_count} products / {piece_count} pieces / {gross:.3f}g gross / {net:.3f}g net"],
        ], colWidths=[18*mm, 54*mm, 17*mm, 46*mm, 19*mm, 102*mm], style=[
            ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#B99E68")),
            ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#F5EEDC")),
            ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#F5EEDC")),
            ("BACKGROUND", (4, 0), (4, -1), colors.HexColor("#F5EEDC")),
            ("FONTNAME", (0, 0), (-1, -1), "Helvetica"),
            ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
            ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
            ("FONTNAME", (4, 0), (4, -1), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 7.5),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 4),
            ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ]),
        Spacer(1, 4 * mm),
    ]

    rows = [["Photo", "ERP tag", "Product", "Category", "Purity", "Piece", "Gross g", "Net g", "Actual g", "HUID", "BIS issue date"]]
    for row in _piece_rows(dispatch):
        rows.append([
            Paragraph(f'<link href="{escape(row["photo_url"], quote=True)}">Open</link>', small) if row["photo_url"] else "No",
            row["tag"], Paragraph(str(row["item"]), small), Paragraph(str(row["category"]), small),
            row["purity"], row["piece"], f"{row['gross']:.3f}", f"{row['net']:.3f}", row["actual"], row["huid"], row["issue_date"],
        ])
    table = Table(rows, repeatRows=1, colWidths=[12*mm, 17*mm, 42*mm, 31*mm, 19*mm, 14*mm, 18*mm, 18*mm, 19*mm, 23*mm, 25*mm])
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#5C0E1B")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTNAME", (0, 1), (-1, -1), "Helvetica"),
        ("FONTSIZE", (0, 0), (-1, -1), 7),
        ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#CFC2AA")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("ALIGN", (0, 1), (1, -1), "CENTER"),
        ("ALIGN", (5, 1), (-1, -1), "CENTER"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#FBF8F1")]),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.append(table)
    if dispatch.get("notes"):
        story.extend([Spacer(1, 3 * mm), Paragraph(f"Notes: {dispatch['notes']}", small)])
    doc.build(story)
    return output.getvalue()


def generate_hallmark_dispatch_excel(dispatch: dict) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Hallmark Dispatch"
    centre = dispatch.get("centre") or {}
    item_count, piece_count, gross, net = _summary(dispatch)
    ws.append(["NAVRANG JEWELLERS - HALLMARK DISPATCH"])
    ws.merge_cells("A1:K1")
    ws["A1"].font = Font(size=16, bold=True, color="5C0E1B")
    ws.append(["Dispatch", dispatch.get("dispatch_number"), "Date", dispatch.get("dispatch_date"), "Status", dispatch.get("status")])
    ws.append(["Centre", centre.get("name"), "Phone", centre.get("phone"), "Reference", dispatch.get("reference") or ""])
    ws.append(["Address", centre.get("address"), "Batches", ", ".join(dispatch.get("batch_ids") or [])])
    ws.append(["Totals", f"{item_count} products", f"{piece_count} pieces", gross, "gross g", net, "net g"])
    ws.append([])
    headers = ["Photo", "ERP tag", "Product", "Category", "Purity", "Piece", "Gross g", "Net g", "Actual g", "HUID", "BIS issue date"]
    ws.append(headers)
    header_row = ws.max_row
    for cell in ws[header_row]:
        cell.fill = PatternFill("solid", fgColor="5C0E1B")
        cell.font = Font(bold=True, color="FFFFFF")
        cell.alignment = Alignment(horizontal="center")
    for row in _piece_rows(dispatch):
        ws.append(["Open" if row["photo_url"] else "No", *[row[key] for key in ("tag", "item", "category", "purity", "piece", "gross", "net", "actual", "huid", "issue_date")]])
        if row["photo_url"]:
            photo_cell = ws.cell(row=ws.max_row, column=1)
            photo_cell.hyperlink = row["photo_url"]
            photo_cell.style = "Hyperlink"
    for row in ws.iter_rows(min_row=header_row + 1):
        row[6].number_format = "0.000"
        row[7].number_format = "0.000"
        row[8].number_format = "0.000"
    widths = [10, 12, 28, 22, 14, 10, 12, 12, 12, 14, 16]
    for index, width in enumerate(widths, start=1):
        ws.column_dimensions[chr(64 + index)].width = width
    ws.freeze_panes = f"A{header_row + 1}"
    output = BytesIO()
    wb.save(output)
    return output.getvalue()
