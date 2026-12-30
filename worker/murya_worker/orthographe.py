"""Règles d'écriture : remet un texte selon l'orthographe officielle de la langue.

Les règles sont dans UN SEUL fichier, packages/commun/src/orthographe.json, lu aussi par
l'espace équipe (packages/commun/src/orthography.ts, qui fait exactement les mêmes étapes).
Les deux programmes sont vérifiés sur la même liste d'exemples (orthographe.cas.json) : un
changement ici se fait aussi là-bas.

Les gens mélangent leur langue et le français : ce n'est pas une faute. Un mot français reste
exactement comme l'équipe l'a écrit, qu'il soit marqué [fr]…[/fr], dans la phrase française, ou
dans la liste mots-francais.json.
"""

from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Any, Iterable

from .dictionnaire import read_note

RULES_FILE = Path(__file__).resolve().parents[2] / "packages" / "commun" / "src" / "orthographe.json"
FRENCH_FILE = RULES_FILE.with_name("mots-francais.json")
COMMON_FRENCH_FILE = RULES_FILE.with_name("mots-francais-courants.json")

DECIDED = "mots décidés par l'équipe"

# Mêmes motifs, écrits pareil, dans orthography.ts.
SPACE = r"[\t\n\r\f\v \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+"
APOSTROPHE = r"[\u2018\u2019\u02bc\u0060\u00b4\u2032]"
INVISIBLE = r"[\u00ad\u200b-\u200f\u2060\ufeff\ue000-\uf8ff]"
#: Marques de l'équipe : mot français, et ce qu'on entend à côté des mots.
FRENCH_TAG = r"\[ *(/?) *fr *\]"
FRENCH_MARK = r"\[fr\] *((?:(?!\[/?fr\]).)*?) *\[/fr\]"
SOUND_MARK = r"\[ *(bruit|rire|inaudible) *\]"
PUNCTUATION = r" .,;:!?'\u2026\u00ab\u00bb\u201c\u201d\u0022()\-\u2013\u20140-9\ue000-\uf8ff"


@dataclass
class Corrected:
    texte: str
    #: Ce qui a été corrigé (« on_ecrit » des règles qui ont servi), dans l'ordre.
    regles: list[str] = field(default_factory=list)
    #: Ce qu'une personne doit regarder : mot inconnu, chiffre, signe inattendu.
    a_verifier: list[str] = field(default_factory=list)
    #: Mots français reconnus, pas encore marqués [fr], tels qu'ils sont écrits.
    francais: list[str] = field(default_factory=list)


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


@lru_cache(maxsize=None)
def _french_words() -> tuple[frozenset[str], tuple[str, ...]]:
    """Les mots des deux listes, sans accents, et les terminaisons des verbes en « -er »."""
    data = json.loads(FRENCH_FILE.read_text(encoding="utf-8"))
    common = json.loads(COMMON_FRENCH_FILE.read_text(encoding="utf-8"))["mots"]
    words = frozenset(
        _simple(word) for text in [*data["mots"].values(), common] for word in text.split(" ")
    )
    return words, tuple(data["verbes_en_er"])


@lru_cache(maxsize=None)
def _french_nouns() -> frozenset[str]:
    """Les noms choisis à la main, qui prennent les terminaisons de la langue même courts."""
    data = json.loads(FRENCH_FILE.read_text(encoding="utf-8"))
    groups = [text for name, text in data["mots"].items() if name not in data["sans_terminaison"]]
    return frozenset(_simple(word) for text in groups for word in text.split(" "))


def _in_french_list(word: str) -> bool:
    """« Voisins », « demandé » : le mot de la liste, son pluriel, ou une forme de son verbe."""
    words, endings = _french_words()
    if word in words or (len(word) > 4 and word[-1] in "sx" and word[:-1] in words):
        return True
    return any(
        word.endswith(end) and len(word) - len(end) >= 4 and word[: len(word) - len(end)] + "er" in words
        for end in endings
    )


@lru_cache(maxsize=None)
def _confirmed_words() -> frozenset[str]:
    """Mots confirmés par l'équipe : « dine » est zarma, pas « dîne »."""
    return frozenset(
        word for rules in load_rules()["langues"].values() for word in rules.get("mots_confirmes", [])
    )


def _team_french(decisions: Iterable[dict[str, Any]]) -> frozenset[str]:
    """Les mots français ajoutés par l'équipe (« WhatsApp »), et ceux d'où viennent ses mots modifiés
    (« cuisine », pour « cuisino ») : reconnus aussi avec une terminaison (« whatsappo »)."""
    words = []
    for decision in decisions:
        kind, french, _ = read_note(decision.get("note"))
        if kind == "mot français":
            words.append(decision["chosen_spelling"])
        elif kind == "mot français modifié":
            words.append(french or "")
    return frozenset(word for word in (_simple(clean(w)) for w in words) if len(word) >= 4)


def _french_part(
    word: str, sentence: tuple[str, ...], endings: Iterable[str], team: frozenset[str]
) -> int:
    """Longueur du mot français au début de ce mot, 0 sinon : 6 pour « voisino » (« voisin », et la
    terminaison zarma « o », qui suit les règles). `sentence` : les mots de la phrase française ;
    `team` : ceux de l'équipe."""
    simple = _simple(word)
    if word.lower() in _confirmed_words():
        return 0
    if _in_french_list(simple) or simple in team:
        return len(word)
    for end in endings:
        if word.lower().endswith(end):
            stem = _simple(word[: len(word) - len(end)])
            if any(
                form in team
                or (len(stem) >= 5 and _in_french_list(form))
                or (len(stem) == 4 and form in _french_nouns())
                for form in (stem, stem + "e")
            ):
                return len(word) - len(end)
    return len(word) if sentence and simple.startswith(sentence) else 0


def without_marks(text: str) -> str:
    """Le texte sans [fr], [/fr], [bruit], [rire] ni [inaudible]."""
    return clean(_regex(SOUND_MARK).sub(" ", _regex(FRENCH_TAG).sub("", text)))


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

    `french` : la phrase française, si on l'a. Elle aide à reconnaître les mots français dits dans
    la langue (gardés tels quels), les sigles, et à mettre la ponctuation de fin."""
    language_rules = load_rules()["langues"].get(language, {})
    letters: list[dict[str, Any]] = language_rules.get("regles", [])
    odd = _regex(language_rules["a_relire"]) if "a_relire" in language_rules else None
    looks_french = (
        _regex(language_rules["semble_francais"]) if "semble_francais" in language_rules else None
    )
    word_regex = _regex("{L}+")
    french = clean(french or "")
    french_words = word_regex.findall(french)
    s = clean(text)
    aside = _Aside(0xE000)
    decided = False
    to_check: list[str] = []
    recognized: list[str] = []

    # 0. Ce que l'équipe a marqué : un mot [fr]…[/fr] ne change jamais, même pas par un mot décidé.
    s = _regex(FRENCH_TAG).sub(lambda m: f"[{m.group(1)}fr]", s)
    s = _regex(FRENCH_MARK).sub(
        lambda m: aside.put(f"[fr]{m.group(1)}[/fr]") if m.group(1) else "", s
    )
    s = _regex(SOUND_MARK).sub(lambda m: aside.put(f"[{m.group(1).lower()}]"), s)

    # 1. Mots décidés par l'équipe : la bonne écriture, à l'abri des règles de lettres.
    decisions = list(decisions)
    decided_regex, table = _decided_words(json.dumps(decisions))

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
    #    le reste passe en minuscules) ; mots français : gardés tels quels. Un mot inconnu qui a
    #    l'air français reste aussi comme il est, et une personne le regarde.
    for name in language_rules.get("gardes", []):
        s = _regex("(?<!{L})" + name + "(?!{L})").sub(lambda _: aside.put(name), s)
    shouting = s == s.upper()
    acronyms = {w for w in french_words if len(w) > 1 and w == w.upper() and w != w.lower()}
    borrowed = tuple({_simple(w) for w in french_words if len(w) >= 4})
    team = _team_french(decisions)

    def sort_out(match: re.Match[str]) -> str:
        word = match.group(0)
        if word == word.upper() and word != word.lower():
            if word in acronyms:
                return aside.put(word)
            if len(word) > 1 or shouting:
                word = word.lower()
        if not letters:
            return word
        length = _french_part(word, borrowed, language_rules.get("terminaisons", ()), team)
        if length:
            recognized.append(word)
            return aside.put(word[:length]) + word[length:]
        if looks_french and looks_french.search(word):
            if (odd and odd.search(word)) or _letter_rules(word, letters)[1]:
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
    s = _regex(
        r"(^|[?!](?:\[/fr\])? |[^.]\.(?:\[/fr\])? )"
        r"((?:\[[a-z]+\] )*[\u0022'(\u00ab]?(?:\[fr\])?)({L})({L}*)"
    ).sub(
        lambda m: m.group(0)
        if m.group(4) != m.group(4).lower()
        else m.group(1) + m.group(2) + m.group(3).upper() + m.group(4),
        aside.restore(s),
    )
    if s and french[-1:] in {".", "?", "!"}:
        s = _regex(r"[ ,;:\-]+$").sub("", s)
        if not _regex(r"[.?!\u2026](?:[\u0022')\u00bb]| ?\[/?[a-z]+\])*$").search(s):
            s += french[-1:]
    # Un mot très court (« ou », « pas ») ne prouve rien : on ne propose pas de le marquer.
    shown = list(dict.fromkeys(word for word in recognized if len(word) >= 4))
    return Corrected(texte=s, regles=used, a_verifier=checks, francais=shown)
