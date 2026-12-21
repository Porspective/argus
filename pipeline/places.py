"""Build compressed city and place-name shards from GeoNames cities500.

    python3 pipeline/places.py /tmp/cities500.zip

Country codes are resolved with Intl.DisplayNames on the client. All coordinate
pairs refer to places, not municipal outlines. No submitted searches are stored.
"""

from collections import defaultdict
from pathlib import Path
import gzip
import json
import re
import sys
import unicodedata
import zipfile


def initial(value):
    plain = unicodedata.normalize("NFD", value.lower())
    name = re.sub(r"[\u0300-\u036f]", "", plain)
    name = re.sub(r"[^a-z0-9\u0080-\uffff]+", " ", name).strip()
    return name[0] if name and "a" <= name[0] <= "z" else "misc"


def spelling_keys(aliases, country):
    # GeoNames alternates can be in dozens of languages. Do not trim this
    # alphabetically, or native spellings toward the end disappear.
    for alias in aliases.split(","):
        if not 1 < len(alias) <= 44:
            continue
        if initial(alias) == "misc" and any(ord(c) >= 0x370 for c in alias):
            yield alias
            if country in ("CN", "JP", "TW", "KR") and len(alias) >= 3 and alias.endswith(("市", "시")):
                yield alias[:-1].strip()


target = Path(__file__).resolve().parents[1] / "docs/data/cities"
target.mkdir(exist_ok=True)
parts = defaultdict(list)
unique = 0
with zipfile.ZipFile(sys.argv[1]).open("cities500.txt") as rows:
    for line in rows:
        fields = line.decode().split("\t")
        _, name, ascii_name, alts, lat, lon, _, kind, country, _, admin = fields[:11]
        if not re.fullmatch("[A-Z]{2}", country):
            continue
        region = admin if country == "US" else ""
        item = [
            name,
            country,
            round(float(lat), 5),
            round(float(lon), 5),
            region,
            ascii_name if ascii_name != name else "",
        ]
        pop = int(fields[14] or 0)
        keys = {initial(name), initial(ascii_name)}
        variants = []
        if pop >= 15000 or kind in ("PPLC", "PPLA") or country in ("CN", "KR", "JP", "TW"):
            variants = list(
                dict.fromkeys(a for a in spelling_keys(alts, country) if a not in (name, ascii_name))
            )
            if variants:
                keys.add("misc")
        unique += 1
        for key in keys:
            row = item + [variants] if key == "misc" and variants else item
            parts[key].append((pop, row))
for key, items in parts.items():
    sorted_items = sorted(items, key=lambda x: -x[0])
    data = json.dumps([item[1] for item in sorted_items], ensure_ascii=False, separators=(",", ":"))
    (target / (key + ".bin")).write_bytes(gzip.compress(data.encode(), compresslevel=7, mtime=0))
print(unique, "locations in", len(parts), "shards")
