"""Règles d'écriture : remet un texte selon l'orthographe officielle de la langue.

Les règles sont dans UN SEUL fichier, packages/commun/src/orthographe.json, lu aussi par
l'espace équipe (packages/commun/src/orthography.ts, qui fait exactement les mêmes étapes).
Les deux programmes sont vérifiés sur la même liste d'exemples (orthographe.cas.json) : un
changement ici se fait aussi là-bas.
"""

from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Any, Iterable

RULES_FILE = Path(__file__).resolve().parents[2] / "packages" / "commun" / "src" / "orthographe.json"

DECIDED = "mots décidés par l'équipe"

# Mêmes motifs, écrits pareil, dans orthography.ts.
SPACE = r"[\t\n\r\f\v \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+"
APOSTROPHE = r"[\u2018\u2019\u02bc\u0060\u00b4\u2032]"
INVISIBLE = r"[\u00ad\u200b-\u200f\u2060\ufeff\ue000-\uf8ff]"
PUNCTUATION = r" .,;:!?'\u2026\u00ab\u00bb\u201c\u201d\u0022()\-\u2013\u20140-9\ue000-\uf8ff"


@dataclass
class Corrected:
    texte: str
    #: Ce qui a été corrigé (« on_ecrit » des règles qui ont servi), dans l'ordre.
    regles: list[str] = field(default_factory=list)
    #: Ce qu'une personne doit regarder : mot français ?, chiffre, signe inattendu.
    a_verifier: list[str] = field(default_factory=list)


class _Aside:
    """Mots mis de côté pendant que les règles de lettres s'appliquent : chacun est remplacé par
    un caractère de la zone « privée » d'Unicode (jamais utilisée dans un vrai texte)."""

    def __init__(self, base: int) -> None:
        self.base = base
        self.words: list[str] = []

    def put(self, word: str) -> str:
        self.words.append(word)
        return chr(self.base + len(self.words) - 1)

    def restore(self, text: str) -> str:
        for i, word in enumerate(self.words):
            text = text.replace(chr(self.base + i), word)
        return text


@lru_cache(maxsize=None)
def load_rules() -> dict[str, Any]:
    return json.loads(RULES_FILE.read_text(encoding="utf-8"))


def _expand(pattern: str) -> str:
    for name, value in load_rules()["classes"].items():
        pattern = pattern.replace("{" + name + "}", value)
    return pattern


@lru_cache(maxsize=4096)
def _regex(pattern: str, case: bool = False) -> re.Pattern[str]:
    return re.compile(_expand(pattern), 0 if case else re.IGNORECASE)


def _capital(text: str) -> str:
    return text[:1].upper() + text[1:]


def _starts_with_capital(text: str) -> bool:
    return text[:1] != text[:1].lower()


def _replace(regex: re.Pattern[str], replacement: str, text: str) -> str:
    """Remplace en gardant la majuscule : « Tch » → « C », « tch » → « c »."""

    def one(match: re.Match[str]) -> str:
        out = re.sub(r"\$([1-9])", lambda g: match.group(int(g.group(1))), replacement)
        return _capital(out) if _starts_with_capital(match.group(0)) else out

    return regex.sub(one, text)


def clean(text: str) -> str:
    """Ce qui est vrai dans toutes les langues : espaces, apostrophes, signes invisibles."""
    s = unicodedata.normalize("NFC", text)
    # Des « i » et « s » étrangers que chaque programme lirait à sa façon.
    s = s.replace("ı", "i").replace("İ", "I").replace("ſ", "s")
    s = _regex(INVISIBLE).sub("", s)
    s = _regex(APOSTROPHE).sub("'", s)
    s = _regex(SPACE).sub(" ", s).strip(" ")
    s = _regex(r" +([.,;:!?\u2026])").sub(lambda m: m.group(1), s)
    return _regex(r"([!?])\1+").sub(lambda m: m.group(1), s)


@lru_cache(maxsize=4)
def _decided_words(decisions: str) -> tuple[re.Pattern[str] | None, dict[str, str]]:
    """Mots décidés : chaque écriture refusée → l'orthographe retenue (elle-même protégée).
    Reçus en JSON pour être gardés en mémoire : un export a des milliers de textes, et une
    seule liste de mots."""
    refused: dict[str, str] = {}
    chosen: dict[str, str] = {}
    for decision in json.loads(decisions):
        spelling = clean(decision["chosen_spelling"])
        if not spelling:
            continue
        chosen[spelling.lower()] = spelling
        for variant in [decision.get("word") or "", *(decision.get("rejected_variants") or [])]:
            if clean(variant):
                refused[clean(variant).lower()] = spelling
    table = {**refused, **chosen}
    if not table:
        return None, table
    # Les plus longs d'abord : « han fo » avant « han ».
    words = "|".join(re.escape(word) for word in sorted(table, key=lambda w: (-len(w), w)))
    return re.compile(_expand("(?<!{L})(?:") + words + _expand(")(?!{L})"), re.IGNORECASE), table


def _simple(word: str) -> str:
    """Le mot en minuscules et sans accents, pour comparer (« Réseau » = « reseau »)."""
    parts = unicodedata.normalize("NFD", word.lower())
    return "".join(c for c in parts if not "\u0300" <= c <= "\u036f")


def _letter_rules(text: str, rules: list[dict[str, Any]]) -> tuple[str, list[str]]:
    """Règles de lettres, dans l'ordre du fichier : texte corrigé, et règles qui ont servi."""
    s = text
    used = []
    for rule in rules:
        if "si" in rule and not _regex(rule["si"]).search(text):
            continue
        before = s
        for pattern, replacement, *options in rule["remplacements"]:
            s = _replace(_regex(pattern, "casse" in options), replacement, s)
        if s != before:
            used.append(rule["on_ecrit"])
    return unicodedata.normalize("NFC", s), used


def correct(
    text: str,
    language: str = "dje",
    decisions: Iterable[dict[str, Any]] = (),
    french: str | None = None,
) -> Corrected:
    """Remet un texte selon les règles de sa langue et les mots décidés par l'équipe.

    `french` : la phrase française, si on l'a. Elle sert à reconnaître les mots français restés
    dans le texte (gardés, à vérifier), les sigles, et à mettre la ponctuation de fin."""
    language_rules = load_rules()["langues"].get(language, {})
    letters: list[dict[str, Any]] = language_rules.get("regles", [])
    odd = _regex(language_rules["a_relire"]) if "a_relire" in language_rules else None
    word_regex = _regex("{L}+")
    french = clean(french or "")
    french_words = word_regex.findall(french)
    s = clean(text)
    aside = _Aside(0xE000)
    decided = False
    to_check: list[str] = []

    # 1. Mots décidés par l'équipe : la bonne écriture, à l'abri des règles de lettres.
    decided_regex, table = _decided_words(json.dumps(list(decisions)))

    def decide(match: re.Match[str]) -> str:
        nonlocal decided
        found = match.group(0)
        word = table[found.lower()]
        decided = decided or found.lower() != word.lower()
        shouted = len(found) > 1 and found == found.upper()
        return aside.put(_capital(word) if _starts_with_capital(found) and not shouted else word)

    if decided_regex:
        s = decided_regex.sub(decide, s)

    # 2. Noms gardés tels quels ; mots TOUT EN MAJUSCULES (un sigle de la phrase française reste,
    #    le reste passe en minuscules) ; mots français de la phrase : gardés, à vérifier.
    for name in language_rules.get("gardes", []):
        s = _regex("(?<!{L})" + name + "(?!{L})").sub(lambda _: aside.put(name), s)
    shouting = s == s.upper()
    acronyms = {w for w in french_words if len(w) > 1 and w == w.upper() and w != w.lower()}
    borrowed = tuple({_simple(w) for w in french_words if len(w) >= 4})

    def sort_out(match: re.Match[str]) -> str:
        word = match.group(0)
        if word == word.upper() and word != word.lower():
            if word in acronyms:
                return aside.put(word)
            if len(word) > 1 or shouting:
                word = word.lower()
        if odd and borrowed and _simple(word).startswith(borrowed):
            if odd.search(word) or _letter_rules(word, letters)[1]:
                to_check.append(word)
                return aside.put(word)
        return word

    s = word_regex.sub(sort_out, s)

    # 3. Règles de lettres. Un mot décidé peut apparaître grâce à elles (« koubey » → « kubey »).
    s, used = _letter_rules(s, letters)
    if decided_regex:
        s = decided_regex.sub(decide, s)
    if decided:
        used.append(DECIDED)

    # 4. Ce qu'une personne doit regarder (les mots mis de côté sont déjà réglés).
    checks: list[str] = []
    strange = [w for w in word_regex.findall(s) if odd and odd.search(w)]
    if to_check or strange:
        checks.append("mots à vérifier : " + ", ".join(dict.fromkeys([*to_check, *strange])))
    numbers = _regex("[0-9]+").findall(s)
    if numbers:
        checks.append("chiffres à écrire en lettres : " + ", ".join(dict.fromkeys(numbers)))
    if "alphabet" in language_rules:
        rest = word_regex.sub(lambda m: "" if m.group(0) in strange else m.group(0), s)
        signs = _regex("[^" + language_rules["alphabet"] + PUNCTUATION + "]").findall(rest)
        if signs:
            checks.append("signes inattendus : " + " ".join(dict.fromkeys(signs)))

    # 5. Majuscule au début et après . ? ! (sauf « iPhone ») ; ponctuation de la phrase française.
    s = _regex(r"(^|[?!] |[^.]\. )([\u0022'(\u00ab]?)({L})({L}*)").sub(
        lambda m: m.group(0)
        if m.group(4) != m.group(4).lower()
        else m.group(1) + m.group(2) + m.group(3).upper() + m.group(4),
        aside.restore(s),
    )
    if s and french[-1:] in {".", "?", "!"}:
        s = _regex(r"[ ,;:\-]+$").sub("", s)
        if not _regex(r"[.?!\u2026][\u0022')\u00bb]*$").search(s):
            s += french[-1:]
    return Corrected(texte=s, regles=used, a_verifier=checks)
