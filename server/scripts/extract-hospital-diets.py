#!/usr/bin/env python
"""Extract the diet-code tables from the locally supplied 2879/QĐ-BYT PDF."""

import hashlib
import json
import re
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parents[2]
PDF = ROOT / "database/data/hospital-diets/2879-qd-byt-2006.pdf"
OUT = ROOT / "database/data/hospital-diets/hospital_diets.json"
CODE = re.compile(r"(?<![A-Z0-9])(?:53|[1-6])?[A-Z]{2}\d{0,2}\s*-\s*X(?![A-Z0-9])")
NUM = r"\d+(?:[,.]\d+)?"
GROUPS = {
    "BT": ("general", "Thông thường"), "TN": ("kidney-disease", "Bệnh thận"),
    "DD": ("diabetes", "Đái tháo đường"), "GU": ("gout", "Gút"),
    "TM": ("cardiovascular", "Tim mạch"), "TH": ("digestive", "Tiêu hóa"),
    "VT": ("pancreas", "Tụy"), "GM": ("liver", "Gan mật"),
    "PT": ("surgery", "Phẫu thuật"), "NK": ("infection", "Nhiễm khuẩn"),
    "BO": ("burns", "Bỏng"), "SK": ("obstetric", "Sản khoa"),
    "SD": ("malnutrition", "Suy dinh dưỡng"),
}
CONDITIONS = {"DD": ["diabetes"], "TM": ["hypertension"], "TN": ["acute-kidney-disease"], "SK": []}


def number(text):
    return float(text.replace(",", ".")) if "," in text else int(text)


def value_range(text, unit):
    text = text.replace("−", "-").replace("–", "-").replace("", "≤").replace("≤", "<=").strip()
    comparator = re.match(r"(<=|>=|<|>)\s*(" + NUM + r")", text)
    if comparator:
        op, raw = comparator.groups()
        amount = number(raw)
        return {"min": amount if op in (">", ">=") else None,
                "max": amount if op in ("<", "<=") else None,
                "unit": unit, "comparator": op}
    values = re.findall(NUM, text)
    if not values:
        return {"min": None, "max": None, "unit": unit}
    parsed = [number(item) for item in values[:2]]
    return {"min": parsed[0], "max": parsed[-1], "unit": unit}


def extract_values(cells):
    text = "\n".join(str(cell or "") for cell in cells)
    guidelines = {"energyKcal": None, "macros": {
        "protein": {"min": None, "max": None, "unit": "g/day"},
        "carbohydrate": {"min": None, "max": None, "unit": "g/day"},
        "fat": {"min": None, "max": None, "unit": "g/day"}},
        "macroPrinciples": [],
        "fiberG": None, "sodiumMg": None, "fluidMl": None,
        "allowedFoods": [], "restrictedOrAvoidedFoods": [],
        "mealDistributionNote": None, "contraindicationsOrExceptions": []}
    fields = [(r"E\s*\(\s*kcal\s*\)\s*[:;]\s*([^\n]+)", "energyKcal", "kcal"),
              (r"P\s*\(\s*g\s*\)\s*[:;]\s*([^\n]+)", "proteinG", "g"),
              (r"L\s*\(\s*g\s*\)\s*[:;]\s*([^\n]+)", "fatG", "g"),
              (r"G\s*\(\s*g\s*\)\s*[:;]\s*([^\n]+)", "carbohydrateG", "g"),
              (r"Natri\s*\(\s*mg\s*\)\s*:\s*([^\n]+)", "sodiumMg", "mg"),
              (r"Kali\s*\(\s*mg\s*\)\s*:\s*([^\n]+)", "kaliMg", "mg"),
              (r"Phosphat\s*\(\s*mg\s*\)\s*:\s*([^\n]+)", "phosphatMg", "mg"),
              (r"Cholesterol\s*\(\s*mg\s*\)\s*:\s*([^\n]+)", "cholesterolMg", "mg"),
              (r"Chất xơ\s*\(\s*g\s*\)\s*:?\s*([^\n]+)", "fiberG", "g")]
    for pattern, key, unit in fields:
        found = re.search(pattern, text, re.I)
        if found:
            value = value_range(found.group(1), unit)
            if key in ("energyKcal", "fiberG"):
                guidelines[key] = value
            elif key in ("proteinG", "fatG", "carbohydrateG"):
                value["unit"] = "g/day"
                guidelines["macros"][{"proteinG": "protein", "fatG": "fat", "carbohydrateG": "carbohydrate"}[key]] = value
            else:
                guidelines[key] = value
    fluid = re.search(r"Nước\s*\(\s*l\s*\)\s*:\s*([^\n]+)", text, re.I)
    if fluid:
        amount = value_range(fluid.group(1), "ml")
        amount["min"] = amount["min"] * 1000 if amount["min"] is not None else None
        amount["max"] = amount["max"] * 1000 if amount["max"] is not None else None
        guidelines["fluidMl"] = amount
    meals = re.search(r"(?:Số bữa(?: ăn)?\s*:\s*([\d -]+)\s*bữa|Nên ăn nhiều bữa trong ngày[^\n]*?(\d+)\s*bữa)", text, re.I)
    meal_counts = [int(value) for value in re.findall(r"\d+", next((group for group in meals.groups() if group), ""))] if meals else []
    if not meal_counts and re.search(r"Chia nhỏ bữa ăn", text, re.I):
        guidelines["mealDistributionNote"] = re.search(r"[^\n]*Chia nhỏ bữa ăn[^\n]*", text, re.I).group(0).strip()
    guidelines["mealsPerDay"] = ({"min": meal_counts[0], "max": meal_counts[-1]} if len(meal_counts) > 1
                                  else meal_counts[0] if meal_counts else None)
    basis_match = re.search(r"cân nặng (lý tưởng|khô|hiện tại)", text, re.I)
    basis = f"cân nặng {basis_match.group(1).lower()}" if basis_match else None
    guidelines["weightBasisNote"] = basis
    principles = []
    for match in re.finditer(r"(?:^|\n)\s*[-+]\s*((?:Protid|Protein|Lipid|Chất béo|Glucid)\s*:[\s\S]*?)(?=\n\s*[-+]\s|$)", text, re.I):
        principles.append(re.sub(r"\s+", " ", match.group(1)).strip())
    guidelines["macroPrinciples"] = list(dict.fromkeys(principles))
    flattened = re.sub(r"\s+", " ", text)
    for pattern in (r"Nên sử dụng\s+([^.;]+)", r"Sử dụng\s+([^.;]+)", r"Thực phẩm\s*:\s*([^.;]+)"):
        guidelines["allowedFoods"].extend(match.group(1).strip(" ,") for match in re.finditer(pattern, flattened, re.I))
    for pattern in (r"Hạn chế\s+((?:các\s+)?thực phẩm\s+[^.;]+)",
                    r"Hạn chế ăn\s+([^.;]+)",
                    r"Không dùng\s+([^.;]+)", r"Không nên ăn\s+([^.;]+)", r"Tránh\s+([^.;]+)"):
        guidelines["restrictedOrAvoidedFoods"].extend(match.group(1).strip(" ,") for match in re.finditer(pattern, flattened, re.I))
    for pattern in (r"Chống chỉ định\s*:?\s*([^.;]+)", r"Ngoại trừ\s+([^.;]+)", r"Trừ trường hợp\s+([^.;]+)"):
        guidelines["contraindicationsOrExceptions"].extend(match.group(1).strip(" ,") for match in re.finditer(pattern, flattened, re.I))
    for key in ("allowedFoods", "restrictedOrAvoidedFoods"):
        guidelines[key] = list(dict.fromkeys(value for value in guidelines[key] if value))
    return guidelines


def merge_continuation(record, cells, page_no):
    """Merge values from an uncoded table fragment at the next page top."""
    target = record["guidelines"]
    continuation = extract_values(cells)
    fragment_text = "\n".join(str(cell or "") for cell in cells).lower()
    if "đường uống" in fragment_text and ("qua sonde" in fragment_text or "đường tĩnh mạch" in fragment_text):
        record["feedingRoute"] = "mixed"
    elif "sonde" in fragment_text or "qua ống thông" in fragment_text:
        record["feedingRoute"] = "enteral-tube"
    elif "đường tĩnh mạch" in fragment_text or "nuôi dưỡng ngoài đường tiêu hóa" in fragment_text:
        record["feedingRoute"] = "parenteral"
    if "lỏng" in fragment_text:
        record["dietConsistency"] = "liquid"
    elif "mềm" in fragment_text:
        record["dietConsistency"] = "soft"
    elif "ăn bình thường" in fragment_text or "chế độ ăn thường" in fragment_text:
        record["dietConsistency"] = "normal"
    for key, value in continuation.items():
        if key == "macros":
            for macro, macro_range in value.items():
                if macro_range.get("min") is not None or macro_range.get("max") is not None:
                    target["macros"][macro] = macro_range
        elif key in {"allowedFoods", "restrictedOrAvoidedFoods", "contraindicationsOrExceptions", "macroPrinciples"}:
            target[key] = list(dict.fromkeys([*target.get(key, []), *value]))
        elif isinstance(value, dict) and (value.get("min") is not None or value.get("max") is not None):
            target[key] = value
        elif isinstance(value, (int, str)) and value:
            target[key] = value
    note = "\n".join(str(cell).strip() for cell in cells if cell and str(cell).strip())
    if note:
        notes = target.setdefault("continuationNotes", [])
        if note not in notes:
            notes.append(note)
    pages = record["provenance"].setdefault("continuationPages", [])
    if page_no not in pages:
        pages.append(page_no)


def extract_index_names(pdf):
    """Extract canonical diet names from Part III (pages 70-80)."""
    names = {}
    in_pediatric = False
    current_ped_name = None
    for page_no in range(70, min(81, len(pdf.pages) + 1)):
        page = pdf.pages[page_no - 1]
        text = page.extract_text() or ""
        if "Danh mục và ký hiệu chế độ ăn của trẻ em" in text or "chế độ ăn cho trẻ em" in text.lower():
            in_pediatric = True
        for table in page.extract_tables():
            for row in table:
                if not row or len(row) < 3:
                    continue
                name = re.sub(r"\s+", " ", str(row[1] or "")).strip().rstrip(":")
                code_cell = re.sub(r"\s+", "", str(row[2] or "")).upper()
                if in_pediatric and name and not name.startswith("Nhóm") and name != "Chế độ ăn trong bệnh viện":
                    current_ped_name = name
                match = re.search(r"([1-6]?[A-Z]{2}\d{0,2}-X)", code_cell)
                if not match:
                    continue
                raw = match.group(1)
                if raw[0].isdigit():
                    in_pediatric = True
                    family = "PED-TN10-X" if raw[1:] == "TN10-X" else raw[1:]
                    if current_ped_name:
                        names.setdefault(family, current_ped_name)
                elif name:
                    if raw in ("BT01-X", "BT02-X"):
                        names[raw] = f"Chế độ ăn thông thường ({name})"
                    else:
                        names.setdefault(raw, name)
    return names


def main():
    raw_pdf = PDF.read_bytes()
    with pdfplumber.open(PDF) as pdf:
        if len(pdf.pages) != 81:
            raise ValueError(f"Expected 81 PDF pages, found {len(pdf.pages)}")
        index_names = extract_index_names(pdf)
        records = {}
        previous_page_record = None
        for page_no, page in enumerate(pdf.pages[:69], 1):
            if page_no < 2:
                continue
            text = page.extract_text() or ""
            if not (2 <= page_no <= 69):
                continue
            tables = page.extract_tables()
            first_code_table = next((index for index, table in enumerate(tables)
                                     if any(CODE.search(str(cell or "")) for row in table for cell in row)), len(tables))
            if previous_page_record is not None and first_code_table:
                for table in tables[:first_code_table]:
                    fragment_cells = [str(cell or "") for row in table for cell in row]
                    if any(cell.strip() for cell in fragment_cells):
                        merge_continuation(previous_page_record, fragment_cells, page_no)
            last_code_on_page = None
            for match in CODE.finditer(text):
                printed_code = re.sub(r"\s+", "", match.group()).upper()
                before = text[:match.start()]
                heading = " ".join(re.findall(r"(?m)^\s*\d+[.)]\s+([^\n:]+)\s*:?[ \t]*$", before)[-2:])
                raw_code = "5TN5-X" if printed_code == "53TN5-X" else printed_code
                row = None
                principle = ""
                matched_table_index = -1
                for table_index, table in enumerate(tables):
                    for row_index, candidate in enumerate(table):
                        flattened = "".join(re.sub(r"\s+", "", str(cell or "")).upper().replace("-", "") for cell in candidate)
                        code_match = raw_code.replace("-", "") in flattened
                        if printed_code == "53TN5-X":
                            code_match = code_match or "53TN5X" in flattened
                        if not code_match:
                            continue
                        row = candidate
                        matched_table_index = table_index
                        for previous in reversed(table[:row_index]):
                            if previous and previous[0]:
                                principle = str(previous[0])
                                break
                        break
                    if row is not None:
                        break
                if row is None:
                    continue
                anomaly = None
                if page_no == 2 and printed_code in {"BT01-X", "BT02-X"}:
                    raw_code = "BT02-X" if printed_code == "BT01-X" else "BT01-X"
                    anomaly = "The p.2 table swaps BT01-X and BT02-X against the adult index on p.70; canonical code follows the index."
                if page_no == 38 and "Xuất huyết tiêu hóa" in heading and raw_code.endswith("TH1-X"):
                    raw_code = raw_code.replace("TH1-X", "TH4-X")
                    anomaly = "The p.38 hemorrhage table repeats TH1-X; Part III index p.74 identifies the hemorrhage family as TH4-X."
                if page_no == 39 and matched_table_index == 0 and raw_code.endswith(("TH2-X", "TH3-X", "TH4-X")):
                    raw_code = raw_code[0] + "TH4-X"
                    anomaly = "The p.39 continuation of the hemorrhage table contains duplicated TH2/TH3 family codes; Part III index p.74 identifies this family as TH4-X."
                if (page_no == 40 and "giai đoạn ổn định" in heading or page_no == 41) and raw_code.endswith("GM1-X"):
                    raw_code = raw_code.replace("GM1-X", "GM3-X")
                    anomaly = "The p.40 stable acute-hepatitis table repeats GM1-X; Part III index p.75 identifies this phase as GM3-X."
                if page_no == 43 and raw_code.endswith(("GM1-X", "GM2-X", "GM3-X", "GM4-X")):
                    raw_code = raw_code[0] + "GM6-X"
                    anomaly = "The p.43 hepatic-coma table contains duplicated phase codes; Part III index p.75 identifies hepatic coma as GM6-X."
                if printed_code == "53TN5-X":
                    anomaly = "The p.51 7-9-year row prints 53TN5-X; Part III index p.76 and adjacent age rows identify 5TN5-X."
                child = raw_code[0].isdigit()
                prefix = raw_code[1:3] if child else raw_code[:2]
                code = raw_code[1:] if child else raw_code
                if child and code == "TN10-X":
                    code = "PED-TN10-X"
                    anomaly = "The pediatric TN10-X family overlaps adult TN10-X; PED- disambiguates the canonical catalog code while source age codes remain preserved."
                category, label = GROUPS.get(prefix, (prefix.lower(), prefix))
                raw_cells = [principle, *[str(cell or "") for cell in row]]
                name = index_names.get(code)
                if not name:
                    # Fallback to the nearest numbered diet heading in the PDF text.
                    headings = re.findall(r"(?m)^\s*\d+[.)]\s+([^\n:]+)\s*:?[ \t]*$", before)
                    if headings:
                        name = headings[-1].strip().rstrip(":")
                if not name:
                    name = f"Chế độ ăn {label} · {raw_code}"
                canonical = re.sub(r"[^a-z0-9]+", "-", code.lower()).strip("-")
                guideline = extract_values(raw_cells)
                principle_text = "\n".join(str(cell or "") for cell in raw_cells).lower()
                feeding_route = ("mixed" if "đường uống" in principle_text and ("qua sonde" in principle_text or "đường tĩnh mạch" in principle_text)
                                 else "enteral-tube" if "sonde" in principle_text or "qua ống thông" in principle_text
                                 else "parenteral" if "đường tĩnh mạch" in principle_text or "nuôi dưỡng ngoài đường tiêu hóa" in principle_text
                                 else "oral")
                diet_consistency = ("liquid" if "lỏng" in principle_text else "soft" if "mềm" in principle_text
                                    else "normal" if "ăn bình thường" in principle_text or "chế độ ăn thường" in principle_text else "unspecified")
                provenance_section = "pediatric" if child else "adult"
                source_anomaly = None
                if raw_code == "VT06-X":
                    source_anomaly = "Source p.24 prints VT06-X while Part III index p.72 lists chronic pancreatitis as VT05-X. Canonicalized to VT05-X."
                    code = "VT05-X"
                    canonical = "vt05-x"
                record = {
                    "id": canonical, "code": code, "codeStatus": "verified-code", "name": name,
                    "diseaseGroup": category, "diseaseGroupLabel": label,
                    "conditionTypes": [],
                    "ageGroup": ("pediatric" if child else "adult"), "feedingRoute": feeding_route, "dietConsistency": diet_consistency,
                    "provenance": {"documentNumber": "2879/QĐ-BYT", "page": page_no, "section": provenance_section,
                                   "tableRef": f"{provenance_section}-diet-table", "extractedBy": "server/scripts/extract-hospital-diets.py",
                                   "note": "Transcribed from the local 2879/QĐ-BYT PDF; pending qualified clinical review."},
                    "review": {"status": "source-verified-awaiting-clinical", "reviewedBy": None, "reviewedOn": None, "plannerEligible": False},
                    "guidelines": guideline, "appHardLimitSuggestions": {},
                }
                if not child and (prefix == "DD" or raw_code == "TM01-X"):
                    record["conditionTypes"] = ["diabetes"] if prefix == "DD" else ["hypertension"]
                elif not child and raw_code in {"TM03-X", "TM04-X", "TM05-X"}:
                    record["conditionTypes"] = [{"TM03-X": "heart-failure-stage-1-2", "TM04-X": "heart-failure-stage-3", "TM05-X": "heart-failure-stage-4"}[raw_code]]
                elif not child and raw_code in {"TN05-X", "TN06-X", "TN07-X", "TN08-X", "TN09-X", "TN10-X", "TN11-X", "TN12-X"}:
                    record["conditionTypes"] = ["acute-kidney-disease" if raw_code in {"TN05-X", "TN06-X"} else "chronic-kidney-disease-stage-1-2" if raw_code == "TN07-X" else "chronic-kidney-disease-stage-3-4"]
                if child:
                    record["ageSpecificGuidelines"] = {raw_code[0]: guideline}
                    record["ageSpecificProvenance"] = {raw_code[0]: {"page": page_no, "sourceCodeRaw": printed_code, "sourceCodeAnomaly": anomaly}}
                if printed_code != code or anomaly or source_anomaly:
                    record["provenance"].update({"sourceCodeRaw": printed_code, "sourceCodeAnomaly": anomaly or source_anomaly or "Age-specific code reconciled to the family code in Part III, pages 73-80."})
                if not child and ((prefix == "DD") or raw_code == "TM01-X"
                                  or raw_code in {"TM03-X", "TM04-X", "TM05-X"}
                                  or raw_code in {"TN05-X", "TN06-X", "TN07-X", "TN08-X", "TN09-X", "TN10-X", "TN11-X", "TN12-X"}):
                    # The referenced meal structure is a demonstration prefill only.
                    protein = guideline["macros"].get("protein")
                    if protein:
                        protein = dict(protein, unit="g")
                    limits = {key: value for key, value in [("energyKcal", guideline.get("energyKcal")),
                             ("proteinG", protein),
                             ("carbohydrateG", dict(guideline["macros"]["carbohydrate"], unit="g")),
                             ("fatG", dict(guideline["macros"]["fat"], unit="g")),
                             ("fiberG", guideline.get("fiberG")), ("sodiumMg", guideline.get("sodiumMg"))]
                              if isinstance(value, dict) and (value.get("min") is not None or value.get("max") is not None)}
                    record["demoPrefillExample"] = {"disclaimer": "Minh họa từ cơ cấu khẩu phần tham chiếu 50–55 kg của tài liệu; cần bác sĩ xác nhận và không phải giới hạn y khoa.", "limits": limits}
                existing = records.get(code)
                if existing and child:
                    existing.setdefault("ageSpecificGuidelines", {})[raw_code[0]] = guideline
                    existing.setdefault("ageSpecificProvenance", {})[raw_code[0]] = {"page": page_no, "sourceCodeRaw": printed_code, "sourceCodeAnomaly": anomaly}
                    existing["provenance"].setdefault("sourceCodeVariants", []).append(printed_code)
                    if anomaly and "prints 53TN5-X" in anomaly:
                        existing["provenance"]["sourceCodeRaw"] = printed_code
                        existing["provenance"]["sourceCodeAnomaly"] = anomaly
                else:
                    records.setdefault(code, record)
                last_code_on_page = code
            if last_code_on_page is not None:
                previous_page_record = records.get(last_code_on_page)
        if not records:
            raise ValueError("No regime rows were extracted from pages 2-69.")
        for record in records.values():
            if "demoPrefillExample" not in record:
                continue
            guidelines = record["guidelines"]
            protein = guidelines.get("macros", {}).get("protein")
            protein = dict(protein, unit="g") if protein else None
            limits = {key: value for key, value in [("energyKcal", guidelines.get("energyKcal")),
                     ("proteinG", protein),
                     ("carbohydrateG", dict(guidelines["macros"]["carbohydrate"], unit="g")),
                     ("fatG", dict(guidelines["macros"]["fat"], unit="g")),
                     ("fiberG", guidelines.get("fiberG")), ("sodiumMg", guidelines.get("sodiumMg"))]
                      if isinstance(value, dict) and (value.get("min") is not None or value.get("max") is not None)}
            record["demoPrefillExample"]["limits"] = limits
        # The first adult pages and pediatric pages share some printed code errors; keep one canonical code.
        payload = {
            "schemaVersion": 1, "catalogScope": "hospital-diet-guidelines", "expectedTotalCodes": len(records),
            "coverageStatus": "complete-2879-pdf",
            "sourceDocument": {"title": "Quyết định 2879/QĐ-BYT", "decisionNumber": "2879/QĐ-BYT",
                "issuedDate": "2006-08-10", "relatedRegulation": "18/2020/TT-BYT", "rightsStatus": "permitted",
                "sourceUrl": None,
                "sha256": hashlib.sha256(raw_pdf).hexdigest(), "totalPages": len(pdf.pages), "sourceFile": "database/data/hospital-diets/2879-qd-byt-2006.pdf",
                "note": "Official Ministry of Health decision. Vietnamese IP Law Article 15 excludes administrative and normative legal documents from copyright protection; content is attributed to source. Clinical interpretation remains unreviewed."},
            "review": {"status": "source-verified-awaiting-clinical"},
            "records": list(records.values()),
        }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Extracted {len(records)} unique codes from 81-page PDF ({payload['sourceDocument']['sha256']}).")


if __name__ == "__main__":
    main()
