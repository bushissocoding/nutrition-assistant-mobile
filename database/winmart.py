import csv
import json
import re
import time
from pathlib import Path
import requests

CATEGORY_URL = "https://api-crownx.winmart.vn/mt/api/web/v1/category"
ITEM_URL = "https://api-crownx.winmart.vn/it/api/web/v3/item/category"

HEADERS = {
    "Accept": "application/json",
    "Origin": "https://winmart.vn",
    "Referer": "https://winmart.vn/",
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Safari/605.1.15",
    "X-API-MERCHANT": "WCM",
}

# HCMC store identifiers (update from DevTools if you want a different branch)
STORE_CODE = "1535"
STORE_GROUP_CODE = "1998"

# Keep only food & drink top-level categories (lowercase match)
FOOD_PARENT_NAMES = {
    "sữa các loại",
    "rau - củ - trái cây",
    "thịt - hải sản tươi",
    "bánh kẹo",
    "đồ uống có cồn",
    "đồ uống - giải khát",
    "mì - thực phẩm ăn liền",
    "thực phẩm khô",
    "thực phẩm chế biến",
    "gia vị",
    "thực phẩm đông lạnh",
    "trứng - đậu hũ",
}

# Set to True if you want to include non-food categories too
SCRAPE_ALL_CATEGORIES = False

WEIGHT_PATTERN = re.compile(
    r"(\d+(?:[.,]\d+)?)\s*(kg|kilogram|g|gr|gram|ml|l|lít)\b",
    re.IGNORECASE,
)


def extract_child_categories(children, parent_name):
    """Handle lstChild items whether they are flat dicts or nested {parent, lstChild} nodes."""
    found = []
    for child in children or []:
        if not isinstance(child, dict):
            continue
        node = child.get("parent") if isinstance(child.get("parent"), dict) else child
        slug = node.get("seoName")
        name = node.get("name", "")
        sub_children = child.get("lstChild") or node.get("lstChild") or []

        if sub_children:
            found.extend(extract_child_categories(sub_children, parent_name))
        elif slug:
            found.append({
                "parent_category": parent_name,
                "sub_category": name,
                "slug": slug,
            })
    return found


def fetch_food_categories(session):
    resp = session.get(CATEGORY_URL, timeout=20)
    resp.raise_for_status()
    payload = resp.json()

    targets = []
    seen_slugs = set()

    for group in payload.get("data") or []:
        parent = group.get("parent") or {}
        parent_name = (parent.get("name") or "").strip()
        parent_slug = parent.get("seoName")

        if not SCRAPE_ALL_CATEGORIES and parent_name.lower() not in FOOD_PARENT_NAMES:
            continue

        # Prefer leaf subcategories so each product gets an accurate sub_category label
        children = extract_child_categories(group.get("lstChild"), parent_name)
        entries = children if children else (
            [{"parent_category": parent_name, "sub_category": parent_name, "slug": parent_slug}]
            if parent_slug else []
        )

        for entry in entries:
            if entry["slug"] not in seen_slugs:
                seen_slugs.add(entry["slug"])
                targets.append(entry)

    return targets


def extract_items(payload):
    data = payload.get("data")
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        for key in ("items", "products", "records", "list"):
            if isinstance(data.get(key), list):
                return data[key]
    return []


def parse_grams_or_ml(name, uom):
    text = f"{name or ''} {uom or ''}"
    match = WEIGHT_PATTERN.search(text)
    if not match:
        if (uom or "").strip().lower() in ("kg", "ký", "kilogram"):
            return 1000.0, "g"
        return None, None

    value = float(match.group(1).replace(",", "."))
    unit = match.group(2).lower()
    if unit in ("kg", "kilogram"):
        return value * 1000.0, "g"
    if unit in ("g", "gr", "gram"):
        return value, "g"
    if unit in ("l", "lít"):
        return value * 1000.0, "ml"
    if unit == "ml":
        return value, "ml"
    return None, None


def fetch_category_items(session, slug, page_size=100, delay=0.4):
    items_all = []
    page = 1

    while True:
        params = {
            "orderByDesc": "true",
            "pageNumber": page,
            "pageSize": page_size,
            "slug": slug,
            "storeCode": STORE_CODE,
            "storeGroupCode": STORE_GROUP_CODE,
        }
        resp = session.get(ITEM_URL, params=params, timeout=20)
        resp.raise_for_status()
        payload = resp.json()

        items = extract_items(payload)
        if not items:
            break

        items_all.extend(items)
        if len(items) < page_size:
            break

        page += 1
        time.sleep(delay)

    return items_all


def main():
    out_dir = Path("data")
    out_dir.mkdir(parents=True, exist_ok=True)

    session = requests.Session()
    session.headers.update(HEADERS)

    categories = fetch_food_categories(session)
    print(f"Discovered {len(categories)} food subcategories.")

    with open(out_dir / "winmart_categories.json", "w", encoding="utf-8") as f:
        json.dump(categories, f, ensure_ascii=False, indent=2)

    raw_by_key = {}
    rows = []

    for idx, cat in enumerate(categories, start=1):
        slug = cat["slug"]
        try:
            items = fetch_category_items(session, slug)
        except requests.RequestException as exc:
            print(f"[{idx}/{len(categories)}] ERROR {slug}: {exc}")
            continue

        added = 0
        for item in items:
            dedup_key = item.get("sku") or item.get("id") or item.get("seoName") or item.get("name")
            if dedup_key in raw_by_key:
                continue
            raw_by_key[dedup_key] = item
            added += 1

            name = item.get("name")
            price = item.get("price")
            sale_price = item.get("salePrice")
            effective_price = sale_price if sale_price not in (None, 0) else price
            uom = item.get("uomName") or item.get("uom")

            amount, base_unit = parse_grams_or_ml(name, uom)
            price_per_100 = (
                round((effective_price / amount) * 100, 2)
                if effective_price and amount
                else None
            )

            rows.append({
                "sku": item.get("sku") or item.get("id") or "",
                "parent_category": cat["parent_category"],
                "sub_category": cat["sub_category"],
                "category_slug": slug,
                "name": name,
                "price_vnd": price,
                "sale_price_vnd": sale_price,
                "effective_price_vnd": effective_price,
                "unit": uom,
                "parsed_amount": amount,
                "parsed_base_unit": base_unit,
                "price_per_100_base_unit_vnd": price_per_100,
                "url": f"https://winmart.vn/products/{item.get('seoName')}" if item.get("seoName") else "",
            })

        print(f"[{idx}/{len(categories)}] {cat['parent_category']} > {cat['sub_category']} ({slug}): +{added} unique items")
        time.sleep(0.4)

    with open(out_dir / "winmart_prices.json", "w", encoding="utf-8") as f:
        json.dump(list(raw_by_key.values()), f, ensure_ascii=False, indent=2)

    if rows:
        with open(out_dir / "winmart_prices.csv", "w", encoding="utf-8-sig", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=rows[0].keys())
            writer.writeheader()
            writer.writerows(rows)

    print(f"Done! Saved {len(rows)} unique food products to data/winmart_prices.json and data/winmart_prices.csv.")


if __name__ == "__main__":
    main()