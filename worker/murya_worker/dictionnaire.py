"""Le dictionnaire de l'équipe, donné avec chaque export : un mot par ligne, avec ce mot en
français, sa sorte, les écritures qu'il remplace et le nombre de fois où il est dit.

Les mots viennent des « mots décidés » de l'espace équipe. Leur sorte et leur équivalent français
sont dans la note, écrite par packages/commun/src/origine.ts : changer les deux ensemble.
"""

from __future__ import annotations

import csv
import re
from collections import Counter
from collections.abc import Iterable
from pathlib import Path
from typing import Any

#: Colonnes de dictionnaire.csv, et ce qu'elles contiennent (expliqué dans la fiche de version).
COLUMNS = {
    "mot": "le mot, dans la seule écriture retenue par l'équipe",
    "francais": "ce mot en français : son sens, ou le mot français d'où il vient",
    "sorte": "`mot de la langue`, `mot français` (dit tel quel), `mot français modifié` "
             "(« cuisino », de « cuisine ») ou `nom propre`",
    "autres_ecritures": "les écritures que l'export a remplacées par celle-ci, séparées par des virgules",
    "fois": "nombre de fois où le mot est dit dans les audios de cette version",
    "note": "remarque de l'équipe",
}
FILE = "dictionnaire.csv"

_CHANGED, _MEANING, _BETWEEN = "Mot français modifié : ", "En français : ", " · "
_WORD = re.compile(r"[^\W\d_]+")


def read_note(note: str | None) -> tuple[str, str | None, str]:
    """« Mot français modifié : cuisine · Boukoki » → sorte, ce mot en français, reste de la note."""
    kind, _, rest = (note or "").partition(_BETWEEN)
    if kind.startswith(_CHANGED):
        return "mot français modifié", kind.removeprefix(_CHANGED), rest
    if kind.startswith(_MEANING):
        return "mot de la langue", kind.removeprefix(_MEANING), rest
    if kind == "Mot français":
        return "mot français", None, rest
    if kind == "Nom propre":
        return "nom propre", None, rest
    return "mot de la langue", None, note or ""


def dictionary(decisions: Iterable[dict[str, Any]], texts: Iterable[str]) -> list[dict[str, Any]]:
    """Les mots de l'équipe, rangés par ordre alphabétique."""
    spoken = [" ".join(_WORD.findall(text.lower())) for text in texts]
    times = Counter(word for text in spoken for word in text.split())
    rows = []
    for decision in decisions:
        word = decision["chosen_spelling"]
        key = " ".join(_WORD.findall(word.lower()))
        kind, french, note = read_note(decision.get("note"))
        others = {decision["word"], *(decision.get("rejected_variants") or [])}
        rows.append({
            "mot": word,
            "francais": french or (word if kind == "mot français" else ""),
            # Une base pas encore à jour ne donne pas la note : on ne devine pas.
            "sorte": kind if "note" in decision else "",
            "autres_ecritures": ", ".join(sorted(w for w in others if w.lower() != word.lower())),
            "fois": times[key] if " " not in key
            else sum(f" {text} ".count(f" {key} ") for text in spoken),
            "note": note,
        })
    return sorted(rows, key=lambda row: row["mot"].lower())


def write_dictionary(words: list[dict[str, Any]], path: Path) -> None:
    with path.open("w", encoding="utf-8", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(COLUMNS))
        writer.writeheader()
        writer.writerows(words)
