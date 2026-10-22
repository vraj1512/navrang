"""PDF and Excel exports for hallmark dispatch sheets."""

from io import BytesIO
from html import escape
import ipaddress
import socket
from typing import Iterable
from urllib.parse import urlparse

import requests
from app.config import Config
from app.services.r2_service import get_r2_client
from app.services.pdf_generator import sanitize_pdf_text
from openpyxl import Workbook
from openpyxl.drawing.image import Image as ExcelImage
from openpyxl.styles import Alignment, Font, PatternFill
from PIL import Image as PillowImage
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Image as PdfImage
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


MAX_IMAGE_BYTES = 5 * 1024 * 1024


def _is_public_image_url(url: str) -> bool:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        return False
    try:
        default_port = 443 if parsed.scheme == "https" else 80
        addresses = {row[4][0] for row in socket.getaddrinfo(parsed.hostname, parsed.port or default_port)}
        return bool(addresses) and all(
            not (
                ipaddress.ip_address(address).is_private
                or ipaddress.ip_address(address).is_loopback
                or ipaddress.ip_address(address).is_link_local
                or ipaddress.ip_address(address).is_reserved
            )
            for address in addresses
        )
    except (OSError, ValueError):
        return False


def _download_image(url: str) -> bytes | None:
    if url.startswith("/api/images/"):
        object_key = url[len("/api/images/"):]
        if not object_key or "/" in object_key or ".." in object_key or "\\" in object_key:
            return None
        try:
            response = get_r2_client().get_object(Bucket=Config.R2_BUCKET_NAME, Key=object_key)
            content_type = response.get("ContentType", "")
            content = response["Body"].read(MAX_IMAGE_BYTES + 1)
            if len(content) > MAX_IMAGE_BYTES or not content_type.lower().startswith("image/"):
                return None
            return content
        except Exception:
            return None
    if not _is_public_image_url(url):
        return None
    try:
        response = requests.get(url, timeout=(2, 5), stream=True, allow_redirects=False)
        response.raise_for_status()
        content_type = response.headers.get("Content-Type", "")
        if not content_type.lower().startswith("image/"):
            return None
        chunks = []
        size = 0
        for chunk in response.iter_content(64 * 1024):
            size += len(chunk)
            if size > MAX_IMAGE_BYTES:
                return None
            chunks.append(chunk)
        return b"".join(chunks)
    except requests.RequestException:
        return None


def _centres(dispatch: dict) -> list[dict]:
    centres = dispatch.get("centres") or []
    if not centres and dispatch.get("centre"):
        centres = [dispatch["centre"]]
    return centres


def _centre_text(centre: dict) -> str:
    return " - ".join(filter(None, [centre.get("code"), centre.get("name")]))


def _cached_image(cache: dict, url: str) -> bytes | None:
    if url not in cache:
        cache[url] = _download_image(url)
    return cache[url]


def _fit_image(image_bytes: bytes, max_width: float, max_height: float) -> tuple[float, float]:
    with PillowImage.open(BytesIO(image_bytes)) as image:
        width, height = image.size
    scale = min(max_width / width, max_height / height)
    return width * scale, height * scale


def _piece_rows(dispatch: dict) -> Iterable[dict]:
    for item in dispatch.get("items") or []:
        physical_piece_count = max(1, int(item.get("piece_count") or 1))
        returned = item.get("returned_huids") or item.get("existing_huids") or []
        existing_by_code = {
            str(piece.get("huid") or "").strip().upper(): piece
            for piece in (item.get("existing_huids") or [])
            if str(piece.get("huid") or "").strip()
        }
        row_count = max(physical_piece_count, len(returned))
        centre = item.get("centre") or dispatch.get("centre") or {}
        for index in range(row_count):
            piece = returned[index] if index < len(returned) else {}
            original_piece = existing_by_code.get(str(piece.get("huid") or "").strip().upper()) or piece
            yield {
                "photo_url": str(item.get("image_url") or "") if str(item.get("image_url") or "").startswith(("/api/images/", "http://", "https://")) else "",
                "tag": item.get("tag_number"),
                "item": item.get("item_name") or item.get("category") or "",
                "category": piece.get("category") or item.get("category") or "",
                "purity": " / ".join(filter(None, [item.get("purity"), item.get("touch")])),
                "piece": f"{index + 1}/{row_count}",
                "gross": float(item.get("gross_weight_grams") or 0),
                "net": float(item.get("net_weight_grams") or 0),
                "actual": piece.get("weight_grams") or "",
                "original_huid_weight": original_piece.get("weight_grams") or "",
                "huid": piece.get("huid") or "",
                "issue_date": piece.get("issue_date") or "",
                "dispatch_date": dispatch.get("dispatch_date") or "",
                "centre": centre.get("code") or centre.get("name") or piece.get("centre") or "",
            }


def _summary(dispatch: dict) -> tuple[int, int, float, float]:
    items = dispatch.get("items") or []
    return (
        len(items),
        sum(max(1, int(item.get("piece_count") or 1), len(item.get("existing_huids") or [])) for item in items),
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
    centres = _centres(dispatch)
    centre_summary = ", ".join(_centre_text(centre) for centre in centres)
    phone_summary = ", ".join(filter(None, [centre.get("phone") for centre in centres]))
    address_summary = " | ".join(filter(None, [centre.get("address") for centre in centres]))
    item_count, piece_count, gross, net = _summary(dispatch)
    story = [
        Paragraph("NAVRANG JEWELLERS - HALLMARK DISPATCH", title),
        Spacer(1, 3 * mm),
        Table([
            ["Dispatch", dispatch.get("dispatch_number", ""), "Date", dispatch.get("dispatch_date", ""), "Status", str(dispatch.get("status", "")).replace("_", " ").title()],
            ["Centres", Paragraph(sanitize_pdf_text(centre_summary), small), "Phones", Paragraph(sanitize_pdf_text(phone_summary), small), "Reference", dispatch.get("reference") or ""],
            ["Addresses", Paragraph(sanitize_pdf_text(address_summary), small), "Batches", Paragraph(sanitize_pdf_text(", ".join(dispatch.get("batch_ids") or [])), small), "Totals", f"{item_count} products / {piece_count} pieces / {gross:.3f}g gross / {net:.3f}g net"],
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

    rows = [["Photo", "ERP tag", "Centre", "Product", "Category", "Purity", "Piece", "Gross g", "Net g", "Original HUID g", "Actual g", "HUID", "BIS issue date", "Dispatch date"]]
    image_cache = {}
    for row in _piece_rows(dispatch):
        image_bytes = _cached_image(image_cache, row["photo_url"]) if row["photo_url"] else None
        try:
            width, height = _fit_image(image_bytes, 32*mm, 32*mm) if image_bytes else (0, 0)
            photo = PdfImage(BytesIO(image_bytes), width=width, height=height) if image_bytes else None
        except Exception:
            photo = None
        if photo is None:
            photo = Paragraph(f'<link href="{escape(row["photo_url"], quote=True)}">Open</link>', small) if row["photo_url"] else "No"
        rows.append([
            photo, row["tag"], row["centre"], Paragraph(sanitize_pdf_text(str(row["item"])), small), Paragraph(sanitize_pdf_text(str(row["category"])), small),
            row["purity"], row["piece"], f"{row['gross']:.3f}", f"{row['net']:.3f}", row["original_huid_weight"], row["actual"], row["huid"], row["issue_date"], row["dispatch_date"],
        ])
    table = Table(rows, repeatRows=1, colWidths=[35*mm, 14*mm, 16*mm, 27*mm, 23*mm, 16*mm, 11*mm, 15*mm, 15*mm, 18*mm, 15*mm, 18*mm, 21*mm, 21*mm])
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#5C0E1B")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTNAME", (0, 1), (-1, -1), "Helvetica"),
        ("FONTSIZE", (0, 0), (-1, -1), 7),
        ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#CFC2AA")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("ALIGN", (0, 1), (1, -1), "CENTER"),
        ("ALIGN", (6, 1), (-1, -1), "CENTER"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#FBF8F1")]),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.append(table)
    if dispatch.get("notes"):
        story.extend([Spacer(1, 3 * mm), Paragraph(f"Notes: {sanitize_pdf_text(str(dispatch['notes']))}", small)])
    doc.build(story)
    return output.getvalue()


def generate_hallmark_dispatch_excel(dispatch: dict) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Hallmark Dispatch"
    centres = _centres(dispatch)
    centre_summary = ", ".join(_centre_text(centre) for centre in centres)
    phone_summary = ", ".join(filter(None, [centre.get("phone") for centre in centres]))
    address_summary = " | ".join(filter(None, [centre.get("address") for centre in centres]))
    item_count, piece_count, gross, net = _summary(dispatch)
    ws.append(["NAVRANG JEWELLERS - HALLMARK DISPATCH"])
    ws.merge_cells("A1:N1")
    ws["A1"].font = Font(size=16, bold=True, color="5C0E1B")
    ws.append(["Dispatch", dispatch.get("dispatch_number"), "Date", dispatch.get("dispatch_date"), "Status", dispatch.get("status")])
    ws.append(["Centres", centre_summary, "Phones", phone_summary, "Reference", dispatch.get("reference") or ""])
    ws.append(["Addresses", address_summary, "Batches", ", ".join(dispatch.get("batch_ids") or [])])
    ws.append(["Totals", f"{item_count} products", f"{piece_count} pieces", gross, "gross g", net, "net g"])
    ws.append([])
    headers = ["Photo", "ERP tag", "Centre", "Product", "Category", "Purity", "Piece", "Gross g", "Net g", "Original HUID g", "Actual g", "HUID", "BIS issue date", "Dispatch date"]
    ws.append(headers)
    header_row = ws.max_row
    for cell in ws[header_row]:
        cell.fill = PatternFill("solid", fgColor="5C0E1B")
        cell.font = Font(bold=True, color="FFFFFF")
        cell.alignment = Alignment(horizontal="center")
    image_cache = {}
    for row in _piece_rows(dispatch):
        ws.append(["Open" if row["photo_url"] else "No", *[row[key] for key in ("tag", "centre", "item", "category", "purity", "piece", "gross", "net", "original_huid_weight", "actual", "huid", "issue_date", "dispatch_date")]])
        if row["photo_url"]:
            photo_cell = ws.cell(row=ws.max_row, column=1)
            photo_cell.hyperlink = row["photo_url"]
            photo_cell.style = "Hyperlink"
            image_bytes = _cached_image(image_cache, row["photo_url"])
            if image_bytes:
                try:
                    image = ExcelImage(BytesIO(image_bytes))
                    image.width, image.height = _fit_image(image_bytes, 140, 140)
                    ws.add_image(image, photo_cell.coordinate)
                    ws.row_dimensions[ws.max_row].height = 108
                except Exception:
                    pass
    for row in ws.iter_rows(min_row=header_row + 1):
        row[7].number_format = "0.000"
        row[8].number_format = "0.000"
        row[9].number_format = "0.000"
        row[10].number_format = "0.000"
    widths = [23, 12, 13, 28, 22, 14, 10, 12, 12, 16, 12, 14, 16, 16]
    for index, width in enumerate(widths, start=1):
        ws.column_dimensions[chr(64 + index)].width = width
    ws.freeze_panes = f"A{header_row + 1}"
    output = BytesIO()
    wb.save(output)
    return output.getvalue()
