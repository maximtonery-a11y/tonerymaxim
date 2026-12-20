"""Offline: derive only ranked public model keys, never commit search query/metric rows.

Usage: python scripts/build-search-model-priority.py MAP.csv FULL_CATALOG.csv OUTPUT.ts
MAP is the reviewed Slovak GSC query-to-catalog candidate mapping, FULL_CATALOG
the current complete public ChatGPT CSV. Neither input is copied into the repo.
"""
import csv
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path


def key(value):
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", value.lower()))


def main(mapping, catalog, destination):
    with open(catalog, encoding="utf-8-sig", newline="") as file:
        by_id = {
            row["item_id"]: {key(model) for model in row["compatible_printers"].split(" | ") if model}
            for row in csv.DictReader(file) if row["product_type"] == "compatible"
        }
    aggregate = Counter()
    ambiguous = accepted = 0
    with open(mapping, encoding="utf-8-sig", newline="") as file:
        for row in csv.DictReader(file, delimiter=";"):
            aliases = set(row["Modelové kandidáty"].split(" | ")) - {""}
            ids = row["Kandidátske Woo ID (kompatibilné)"].split(" | ")
            if not aliases or not any(ids):
                continue
            valid = set().union(*(by_id.get(pid, set()) for pid in ids))
            matched = aliases & valid
            if not matched:
                matched = {model for model in valid for alias in aliases
                           if len(alias) >= 5 and model.endswith(alias)}
            # Ambiguous aliases never determine a preferred model. The runtime
            # additionally requires exact presence in each product's own list.
            if len(matched) != 1:
                ambiguous += 1
                continue
            impressions = int(row["Zobrazenia"])
            if impressions > 0:
                aggregate[next(iter(matched))] += impressions
                accepted += 1
    ranked = sorted(aggregate, key=lambda model: (-aggregate[model], model))
    lines = ["// Generated from reviewed query/model candidates and current public catalogue.",
             "// Only public printer keys in priority order; no raw queries, accounts or counts.",
             "export const SEARCH_MODEL_PRIORITY = ["]
    for start in range(0, len(ranked), 5):
        lines.append("  " + ", ".join(f'"{model}"' for model in ranked[start:start + 5]) + ",")
    lines.append("] as const;")
    Path(destination).write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Accepted {accepted} query rows, skipped {ambiguous} ambiguous/unmatched rows; "
          f"{len(ranked)} models; {sum(bool(models & aggregate.keys()) for models in by_id.values())}"
          f"/{len(by_id)} compatible offers with a ranked model.")


if __name__ == "__main__":
    main(*sys.argv[1:])
