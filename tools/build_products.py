#!/usr/bin/env python3
"""Збирає data/products.json і data/products.js з data/raw.tsv.

raw.tsv: cat, name, price, unit, code, pid, [avail]
images.tsv: pid, шлях до фото (робить tools/import_photos.py)
avail: порожньо = в наявності, order = під замовлення / ціну уточнюйте, none = немає.
Запуск:  python3 tools/build_products.py
"""
import csv, json, re, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw.tsv"

CATS = [
    ("cable",    "Кабель і провід",              "cable"),
    ("lowvolt",  "Автоматика і низьковольтне",   "breaker"),
    ("energy",   "Енергонезалежність",          "battery"),
    ("light",    "Освітлення",                   "bulb"),
    ("flash",    "Ліхтарики та лампи",           "flash"),
    ("mount",    "Монтаж і кріплення",           "clamp"),
    ("hermetic", "Герметичне підключення",       "socket"),
    ("jumpers",  "Перемички для акумуляторів",   "jumper"),
    ("tools",    "Інструмент і техніка",         "tool"),
]

BRANDS = ["Schneider", "ETIMAT", "ETI", "ElectrO", "Electro House", "VIDEX", "TITANUM", "Ritar", "Fchao",
          "Könner & Söhnen", "Євросвітло", "ЄВРОСВЕТ", "Евросвет", "by FAR", "FAR", "Horoz", "Kapro", "Етал",
          "ZUBR", "NOAS", "Pelsan", "Bailong", "Gold Silver", "Енергоальянс", "ELAV", "ABB"]
BRAND_NORM = {"ETIMAT": "ETI", "ЄВРОСВЕТ": "Євросвітло", "Евросвет": "Євросвітло", "FAR": "by FAR", "Electro House": "ElectroHouse"}

CABLE_MARKS = ["ВББШВнг", "КВБбШв", "(N)HXH", "ВВГнг", "ШВВП", "КГНВ", "КВВГ", "МГШв", "ПКСВ", "ПНСВ",
               "ПВС", "ПВ-3", "СІП", "КГ"]

def num(s):
    return float(s.replace(",", "."))

def parse_attrs(cat, name):
    a = {}
    for b in BRANDS:
        if re.search(r"(?<![\wА-Яа-яІіЇїЄєҐґ])" + re.escape(b) + r"(?![\wА-Яа-яІіЇїЄєҐґ])", name):
            a["brand"] = BRAND_NORM.get(b, b)
            break
    if cat == "cable":
        for m in CABLE_MARKS:
            if m in name:
                a["mark"] = m
                break
        m = re.search(r"(\d+)\s*[хxX×]\s*(\d+(?:[.,]\d+)?)(?:\s*\+\s*(\d+)\s*[хxX×]\s*(\d+(?:[.,]\d+)?))?", name)
        if m:
            cores = int(m.group(1)) + (int(m.group(3)) if m.group(3) else 0)
            a["cores"] = cores
            a["section"] = num(m.group(2))
        else:
            m = re.search(r"(?:МГШв|ПВ-3)\s+(\d+(?:[.,]\d+)?)", name)
            if m:
                a["cores"] = 1
                a["section"] = num(m.group(1))
        a["material"] = "алюміній" if a.get("mark") == "СІП" else "мідь"
    if cat in ("lowvolt", "energy", "hermetic", "jumpers"):
        m = re.search(r"\b([1-4])P\b", name)
        if m:
            a["poles"] = m.group(1) + "P"
        m = re.search(r"(?<![\d,.])(\d{1,4})\s?(?:А|A)(?![а-яa-zА-Я])", name)
        if m:
            a["current"] = int(m.group(1))
        m = re.search(r"\b([BCD])\s?\d{1,3}\s?А", name)
        if m:
            a["curve"] = m.group(1)
    m = re.search(r"(\d+(?:[.,]\d+)?)\s?(W|Вт)\b", name)
    if m and cat in ("light", "flash", "energy"):
        a["power_w"] = num(m.group(1))
    m = re.search(r"IP\s?(\d\d)", name)
    if m:
        a["ip"] = "IP" + m.group(1)
    return a

def load_images():
    f = ROOT / "data" / "images.tsv"
    if not f.exists():
        return {}
    return dict(l.rstrip("\n").split("\t", 1) for l in f.open(encoding="utf-8") if "\t" in l)

def main():
    images = load_images()
    items, seen = [], set()
    with RAW.open(encoding="utf-8") as f:
        for row in csv.reader(f, delimiter="\t"):
            if not row or row[0] == "cat":
                continue
            row += [""] * (7 - len(row))
            cat, name, price, unit, code, pid, avail = [c.strip() for c in row[:7]]
            if pid in seen:
                continue
            seen.add(pid)
            p = round(float(price), 2) if price else None
            items.append({
                "id": pid, "cat": cat, "name": name, "price": p, "unit": unit or "шт",
                "code": code, "avail": {"": "in", "order": "order", "none": "out"}[avail],
                "image": images.get(pid, ""), "attrs": parse_attrs(cat, name),
            })
    order = {"in": 0, "order": 1, "out": 2}
    items.sort(key=lambda x: order[x["avail"]])
    cats = [{"id": c, "name": n, "icon": i, "count": sum(1 for x in items if x["cat"] == c)} for c, n, i in CATS]
    data = {"categories": [c for c in cats if c["count"]], "products": items}
    out = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    (ROOT / "data" / "products.json").write_text(out, encoding="utf-8")
    (ROOT / "data" / "products.js").write_text("window.ELAV_DATA=" + out + ";\n", encoding="utf-8")
    print(f"{len(items)} товарів, {len(data['categories'])} категорій, з фото: {sum(1 for x in items if x['image'])}")

if __name__ == "__main__":
    sys.exit(main())
