"""Le tableau Excel d'un export, fait pour être lu par l'équipe (les programmes, eux, lisent
metadata.csv ou metadata.jsonl). Quatre feuilles : toutes les phrases, celles à corriger, les
mots que les règles d'écriture ont changés, et le dictionnaire de l'équipe.
"""

from __future__ import annotations

from collections import Counter
from pathlib import Path
from typing import Any

import xlsxwriter

from .arranger import word_changes


def write_table(rows: list[dict[str, Any]], path: Path, language_name: str,
                words: list[dict[str, Any]] | None = None) -> None:
    columns: list[tuple[str, int, Any]] = [
        ("Phrase", 15, lambda r: r["id_phrase"]),
        ("Voix", 8, lambda r: r["voix"]),
        ("Français", 45, lambda r: r["francais"] or r["question"]),  # réponse libre : la question
        (language_name, 45, lambda r: r["texte"]),
        ("À corriger", 38, lambda r: r["a_verifier"]),
        # Seulement s'il a changé : on voit tout de suite ce que les règles ont fait.
        ("Écrit par l'équipe", 45,
         lambda r: r["texte_equipe"].strip() if r["texte_equipe"] != r["texte_balises"] else ""),
        ("Avec les marques [fr]", 45,
         lambda r: r["texte_balises"] if r["texte_balises"] != r["texte"] else ""),
        ("Durée (s)", 10, lambda r: r["duree_s"]),
        ("Partie", 9, lambda r: r["partition"]),
        ("Fichier", 42, lambda r: r["file_name"]),
    ]
    changes = Counter(
        change for row in rows for change in word_changes(row["texte_equipe"], row["texte"])
    )

    # Un texte reste un texte, même s'il commence par « = » ou ressemble à une adresse.
    options = {"strings_to_formulas": False, "strings_to_urls": False}
    with xlsxwriter.Workbook(path, options) as book:
        header = book.add_format({"bold": True, "font_color": "white", "bg_color": "#0F5C4A",
                                  "valign": "vcenter", "border": 1, "border_color": "#D9D9D9"})
        cell = book.add_format({"text_wrap": True, "valign": "top"})
        flagged = book.add_format({"text_wrap": True, "valign": "top", "bg_color": "#FFF1D6"})
        note = book.add_format({"italic": True, "text_wrap": True, "valign": "top"})

        def sheet(name: str, titles: list[tuple[str, int]], lines: list[tuple[list[Any], Any]],
                  help_text: str = "") -> None:
            page = book.add_worksheet(name)
            top = 0
            if help_text:
                page.merge_range(0, 0, 0, len(titles) - 1, help_text, note)
                page.set_row(0, 36)
                top = 1
            for column, (title, width) in enumerate(titles):
                page.set_column(column, column, width)
                page.write(top, column, title, header)
            for number, (values, style) in enumerate(lines, start=top + 1):
                page.write_row(number, 0, values, style)
            page.freeze_panes(top + 1, 0)
            page.autofilter(top, 0, top + max(len(lines), 1), len(titles) - 1)

        titles = [(title, width) for title, width, _ in columns]
        lines = [
            ([value(row) for *_, value in columns], flagged if row["a_verifier"] else cell)
            for row in rows
        ]
        sheet("Phrases", titles, lines)
        sheet(
            "À corriger", titles, [line for line in lines if line[1] is flagged],
            "Pour corriger un de ces textes, dans l'espace équipe : Écoute → Textes validés, puis "
            "cherchez le numéro de la phrase. Au prochain export, elle sera dans le dossier « pret ».",
        )
        sheet(
            "Mots corrigés", [("Écrit par l'équipe", 32), ("Devient", 32), ("Nombre de fois", 16)],
            [([*change, count], cell) for change, count in changes.most_common()],
            "Ce que les règles d'écriture ont changé. Un mot mal corrigé ? Donnez sa bonne "
            "écriture dans l'espace équipe : Phrases → Mots décidés.",
        )
        if words:
            # En jaune : un mot de la langue dont l'équipe n'a pas encore écrit le français.
            missing = [word["sorte"] == "mot de la langue" and not word["francais"] for word in words]
            sheet(
                "Dictionnaire",
                [(language_name, 26), ("En français", 30), ("Sorte", 22), ("Écritures remplacées", 32),
                 ("Nombre de fois", 16), ("Note", 40)],
                [(list(word.values()), flagged if blank else cell)
                 for word, blank in zip(words, missing, strict=True)],
                "Les mots ajoutés par l'équipe. En jaune : il manque le mot en français. Complétez-le "
                "dans l'espace équipe : Phrases → Mots décidés → Compléter.",
            )
