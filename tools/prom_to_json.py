#!/usr/bin/env python3
"""Конвертер вивантаження з кабінету Prom.ua у data/products.json + data/products.js.

Дає сайту ФОТО, описи та характеристики, яких немає у публічних сторінках.

Як отримати файл у Prom: Товари та послуги → Експорт → формат Excel (xlsx) або YML (xml).
Запуск:
    pip install openpyxl          # тільки для xlsx
    python3 tools/prom_to_json.py export.xlsx
    python3 tools/prom_to_json.py export.yml

Категорії сайту визначаються за назвою групи Prom (див. GROUP_MAP нижче, можна дописати).
"""
import json, re, sys, pathlib
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from build_products import CATS, parse_attrs  # noqa: E402

GROUP_MAP = [  # (фрагмент назви групи Prom, нижній регістр) -> категорія сайту
    ("перемич", "jumpers"), ("кабел", "cable"), ("провод", "cable"), ("провід", "cable"),
    ("низьковольт", "lowvolt"), ("низковольт", "lowvolt"), ("автомат", "lowvolt"), ("запобіж", "lowvolt"),
    ("трансформатор", "lowvolt"), ("термометр", "lowvolt"),
    ("енергет", "energy"), ("энергет", "energy"), ("інвертор", "energy"), ("стабіліз", "energy"),
    ("ліхтар", "flash"), ("фонар", "flash"), ("освітл", "light"), ("освещ", "light"),
    ("герметич", "hermetic"), ("монтаж", "mount"), ("кріпл", "mount"), ("сіп", "mount"),
    ("könner", "tools"), ("інструмент", "tools"),
]

def guess_cat(group, name):
    s = (group + " " + name).lower()
    for frag, cat in GROUP_MAP:
        if frag in s:
            return cat
    return "tools"

def find(headers, *variants):
    norm = lambda x: re.sub(r"[\s_]+", "", str(x or "")).lower()
    hs = [norm(h) for h in headers]
    for v in variants:
        v = norm(v)
        for i, h in enumerate(hs):
            if h == v or h.startswith(v):
                return i
    return None

def avail_of(v):
    v = str(v or "").strip().lower()
    if v in ("+", "в наявності", "в наличии", "true", "1") or v.isdigit() and int(v) > 0:
        return "in"
    if v in ("-", "немає", "нет", "false", "0"):
        return "out"
    if v in ("@", "під замовлення", "под заказ") or "замов" in v or "заказ" in v:
        return "order"
    return "in" if not v else "order"

def from_xlsx(path):
    from openpyxl import load_workbook
    ws = load_workbook(path, read_only=True, data_only=True).worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    h = rows[0]
    ix = dict(
        name=find(h, "Назва_позиції", "Назва_позиции", "Название_позиции", "Назва_позиції_укр"),
        price=find(h, "Ціна", "Цена"), unit=find(h, "Одиниця_виміру", "Единица_измерения"),
        code=find(h, "Код_товару", "Код_товара"), pid=find(h, "Унікальний_ідентифікатор", "Уникальный_идентификатор", "Ідентифікатор_товару", "Идентификатор_товара"),
        img=find(h, "Посилання_зображення", "Ссылка_изображения"), avail=find(h, "Наявність", "Наличие"),
        group=find(h, "Назва_групи", "Название_группы"), brand=find(h, "Виробник", "Производитель"),
        desc=find(h, "Опис", "Описание"), wholesale=find(h, "Оптова_ціна", "Оптовая_цена"),
    )
    char_pairs = [(i, i + 2) for i, x in enumerate(h)
                  if str(x or "").lower().startswith(("назва_характеристики", "название_характеристики"))]
    out = []
    for n, r in enumerate(rows[1:]):
        g = lambda k: r[ix[k]] if ix[k] is not None and ix[k] < len(r) else None
        name = str(g("name") or "").strip()
        if not name:
            continue
        imgs = [u.strip() for u in str(g("img") or "").split(",") if u.strip()]
        specs = {}
        for a, b in char_pairs:
            if b < len(r) and r[a] and r[b] not in (None, ""):
                specs[str(r[a]).strip()] = str(r[b]).strip()
        out.append(dict(id=str(g("pid") or g("code") or f"x{n}"), name=name, price=g("price"),
                        unit=g("unit"), code=g("code"), avail=avail_of(g("avail")), images=imgs,
                        group=str(g("group") or ""), brand=g("brand"), desc=str(g("desc") or ""),
                        wholesale=g("wholesale"), specs=specs))
    return out

def from_yml(path):
    root = ET.parse(path).getroot()
    groups = {c.get("id"): (c.text or "") for c in root.iter("category")}
    out = []
    for o in root.iter("offer"):
        t = lambda tag: (o.findtext(tag) or "").strip()
        avail = o.get("available", "true")
        out.append(dict(id=o.get("id"), name=t("name") or t("model"), price=t("price"), unit="",
                        code=t("vendorCode"), avail="in" if avail == "true" else ("order" if avail == "" else "out"),
                        images=[p.text.strip() for p in o.findall("picture") if p.text],
                        group=groups.get(t("categoryId"), ""), brand=t("vendor"), desc=t("description"),
                        wholesale=None, specs={p.get("name"): (p.text or "").strip() for p in o.findall("param")}))
    return out

def main():
    if len(sys.argv) < 2:
        print(__doc__); return 1
    src = pathlib.Path(sys.argv[1])
    rows = from_yml(src) if src.suffix.lower() in (".xml", ".yml") else from_xlsx(src)
    items = []
    for r in rows:
        cat = guess_cat(r["group"], r["name"])
        try:
            price = round(float(str(r["price"]).replace(",", ".").replace(" ", "")), 2) if r["price"] not in (None, "") else None
        except ValueError:
            price = None
        attrs = parse_attrs(cat, r["name"])
        if r.get("brand"):
            attrs["brand"] = str(r["brand"])
        items.append(dict(id=str(r["id"]), cat=cat, name=r["name"], price=price, unit=str(r["unit"] or "шт"),
                          code=str(r["code"] or ""), avail=r["avail"],
                          image=r["images"][0] if r["images"] else "", images=r["images"],
                          desc=re.sub(r"<[^>]+>", " ", r["desc"])[:2000], specs=r["specs"], attrs=attrs))
    order = {"in": 0, "order": 1, "out": 2}
    items.sort(key=lambda x: order[x["avail"]])
    cats = [{"id": c, "name": n, "icon": i, "count": sum(1 for x in items if x["cat"] == c)} for c, n, i in CATS]
    data = {"categories": [c for c in cats if c["count"]], "products": items}
    out = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    (ROOT / "data" / "products.json").write_text(out, encoding="utf-8")
    (ROOT / "data" / "products.js").write_text("window.ELAV_DATA=" + out + ";\n", encoding="utf-8")
    print(f"{len(items)} товарів, з фото: {sum(1 for x in items if x['image'])}")

if __name__ == "__main__":
    sys.exit(main())
