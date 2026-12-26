#!/usr/bin/env python3
"""Імпорт фото товарів: map.txt (pid код) + папка зі знімками -> assets/img/p/*.webp і data/images.tsv.

Однакові фото зберігаються один раз (ім'я файлу = хеш вмісту).
Запуск: python3 tools/import_photos.py MAP.txt BLOB_DIR
"""
import sys, glob, hashlib, pathlib
from PIL import Image, ImageStat

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "img" / "p"

def main(mapfile, blobdir):
    OUT.mkdir(parents=True, exist_ok=True)
    rows, blanks, made = {}, [], {}
    for line in open(mapfile, encoding="utf-8"):
        parts = line.split()
        if len(parts) == 2:
            rows[parts[0]] = parts[1]          # останній запис для pid перемагає
    for pid, code in rows.items():
        files = glob.glob(f"{blobdir}/mcp-remote-browser-blob-*-{code}-*.jpg")
        if not files:
            blanks.append((pid, "немає файлу")); continue
        im = Image.open(files[0]).convert("RGB")
        w, h = im.size
        im = im.crop((3, 3, w - 3, h - 3)).resize((300, 300), Image.LANCZOS)
        if max(ImageStat.Stat(im.convert("L")).stddev) < 4:
            blanks.append((pid, "порожній знімок")); continue
        tmp = OUT / "_tmp.webp"
        im.save(tmp, "WEBP", quality=80, method=6)
        digest = hashlib.sha1(tmp.read_bytes()).hexdigest()[:12]
        dest = OUT / f"{digest}.webp"
        tmp.replace(dest)
        made[pid] = f"assets/img/p/{digest}.webp"
    with open(ROOT / "data" / "images.tsv", "w", encoding="utf-8") as f:
        for pid in sorted(made):
            f.write(f"{pid}\t{made[pid]}\n")
    files = list(OUT.glob("*.webp"))
    size = sum(p.stat().st_size for p in files)
    print(f"фото у товарів: {len(made)}, унікальних файлів: {len(files)}, {size/1024:.0f} КБ")
    for pid, why in blanks:
        print("ПРОПУЩЕНО", pid, why)

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
