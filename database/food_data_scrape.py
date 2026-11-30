import time
import json
import csv
import requests

BASE_URL = "https://viendinhduong.vn/api/fe/tool/getPageFoodData"
DOMAIN = "https://viendinhduong.vn"
HEADERS = {
    "Accept": "application/json",
    "Referer": "https://viendinhduong.vn/vi/cong-cu-va-tien-ich/gia-tri-dinh-duong-mon-an",
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
}

def fetch_all_foods(page_size=100, delay=0.5):
    all_items = []
    page = 1

    while True:
        params = {
            "page": page,
            "pageSize": page_size,
            "name": "",
            "energy": 0,
        }
        resp = requests.get(BASE_URL, params=params, headers=HEADERS, timeout=20)
        resp.raise_for_status()
        payload = resp.json()

        items = payload.get("data", [])
        if not items:
            break

        all_items.extend(items)
        last_page = payload.get("last_page")
        print(f"Trang {page}/{last_page or '?'}: +{len(items)} món (tổng {len(all_items)})")

        if last_page and page >= last_page:
            break

        page += 1
        time.sleep(delay)

    return all_items

def save_outputs(foods, json_path="vdd_mon_an.json", csv_path="vdd_mon_an.csv"):
    # 1. Lưu JSON gốc đầy đủ
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(foods, f, ensure_ascii=False, indent=2)

    # 2. Gom toàn bộ tên cột dinh dưỡng (giữ đúng thứ tự xuất hiện)
    base_cols = [
        "_id", "code", "name_vi", "name_en",
        "total_energy", "category_id", "description", "image_url"
    ]
    nutrient_cols = []
    seen_nutrients = set()

    rows = []
    for item in foods:
        img = item.get("image") or ""
        row = {
            "_id": item.get("_id", ""),
            "code": item.get("code", ""),
            "name_vi": item.get("name_vi", ""),
            "name_en": item.get("name_en", ""),
            "total_energy": item.get("total_energy", ""),
            "category_id": item.get("category_id", ""),
            "description": item.get("description", ""),
            "image_url": f"{DOMAIN}{img}" if img.startswith("/") else img,
        }

        for comp in item.get("nutritional_components") or []:
            name = comp.get("name") or comp.get("key") or "unknown"
            unit = comp.get("unit_name") or ""
            col = f"{name} ({unit})" if unit else name
            if col not in seen_nutrients:
                seen_nutrients.add(col)
                nutrient_cols.append(col)
            row[col] = comp.get("amount", "")

        rows.append(row)

    # 3. Xuất CSV (utf-8-sig để Excel hiển thị đúng tiếng Việt)
    all_cols = base_cols + nutrient_cols
    with open(csv_path, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=all_cols, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)

    print(f"Đã lưu {len(foods)} món vào {json_path} và {csv_path} ({len(nutrient_cols)} cột dinh dưỡng).")

if __name__ == "__main__":
    data = fetch_all_foods(page_size=100, delay=0.5)
    save_outputs(data)