#!/usr/bin/env python3
"""Controleer de vaste vorm van een Sligro-weekupdate. Geen inhoudelijke broncontrole.

Edities vóór 14-12-2026: tien genummerde blokken, niet acht zoals de AI-weekupdate.
Edities vanaf 14-12-2026: twaalf genummerde blokken (nieuwe blokken 9 en 10,
9 en 10 van de oude vorm schuiven op naar 11 en 12).
De lijst wordt gekozen op de datum in de bestandsnaam (report-YYYY-MM-DD.md of
updates/sligro/YYYY-MM-DDTHH-MM.md). Zonder datum in de naam geldt de nieuwe vorm.
"""
import re
import sys
from pathlib import Path

THEMES = [
    "Top 3 van de week",
    "Cijfers en financiële prestaties",
    "Persberichten en nieuws",
    "Management en governance",
    "Zorgen en risico's",
    "Strategie en nieuwe ontwikkelingen",
    "Concurrenten en markt",
    "IT-innovaties en TCS-kansen per tower",
    "Gespreksstarters voor de directie",
    "Om in de gaten te houden",
]
THEMES_12 = [
    "Top 3 van de week",
    "Cijfers en financiële prestaties",
    "Persberichten en nieuws",
    "Management en governance",
    "Zorgen en risico's",
    "Strategie en nieuwe ontwikkelingen",
    "Concurrenten en markt",
    "IT-innovaties en TCS-kansen per tower",
    "AI, data, e-commerce en customer engagement",
    "Partner Lab Digital",
    "Gespreksstarters voor directie en CIO",
    "Om in de gaten te houden",
]
SWITCH_DATE = "2026-12-14"
DATE_IN_NAME = re.compile(r"(20\d{2}-\d{2}-\d{2})")


def themes_for(name: str) -> tuple[list[str], str]:
    m = DATE_IN_NAME.search(Path(name).name) if name else None
    if m and m.group(1) < SWITCH_DATE:
        return THEMES, "1–10"
    return THEMES_12, "1–12"


H1 = re.compile(r"^# Sligro — weekupdate \S")
THEME = re.compile(r"^## (1[0-2]|[1-9])\. (.+?)\s*$")
SUMMARY = "## Samenvatting en conclusies"


def check(text: str, name: str = "") -> list[str]:
    errors = []
    lines = text.replace("\r\n", "\n").split("\n")
    heads = [ln for ln in lines if ln.startswith("#")]
    h1 = [ln for ln in heads if ln.startswith("# ") and not ln.startswith("## ")]
    if len(h1) != 1 or not H1.match(h1[0]):
        errors.append("titel moet één regel zijn: # Sligro — weekupdate <datum> (met —)")
    summary_at = next((i for i, ln in enumerate(lines) if ln.strip() == SUMMARY), None)
    if summary_at is None:
        errors.append("mist ## Samenvatting en conclusies")
    elif any(ln.startswith("## ") and not ln.startswith("### ") and i < summary_at for i, ln in enumerate(lines)):
        errors.append("samenvatting moet de eerste ##-kop zijn")
    expected, rng = themes_for(name)
    themes = []
    for ln in lines:
        if not ln.startswith("## ") or ln.startswith("### "):
            continue
        m = THEME.match(ln)
        if m:
            themes.append((int(m.group(1)), m.group(2)))
        elif ln.strip() == SUMMARY:
            continue
        elif re.match(r"^## \d+\. ", ln):
            errors.append(f"themakop buiten {rng}: {ln}")
        else:
            errors.append(f"onverwachte ##-kop: {ln}")
    expect = list(enumerate(expected, start=1))
    if themes != expect:
        errors.append(f"thema's moeten exact {rng} zijn, kreeg: {themes}")
    if name and "2026-12-03" in name:
        for needle in ("EBITDA", "TCS", "CRM", "SAP", "## 10. Om in de gaten te houden"):
            if needle not in text:
                errors.append(f"editie 1 mist: {needle}")
    return errors


def main() -> int:
    if len(sys.argv) != 2:
        print("gebruik: python3 tests/check_sligro_report.py <rapport.md>", file=sys.stderr)
        return 2
    path = Path(sys.argv[1])
    errors = check(path.read_text(encoding="utf-8"), path.name)
    if errors:
        print(f"{path}: NIET in orde")
        for err in errors:
            print(f"- {err}")
        return 1
    print(f"{path}: vorm in orde ({len(themes_for(path.name)[0])} blokken, samenvatting eerst)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
