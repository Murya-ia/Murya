"""Fabrique les deux dictionnaires de Murya, à partir de recueils publics et libres.

  packages/commun/src/dictionnaire-dje.json        mots zarma : une seule écriture par mot
  packages/commun/src/mots-francais-courants.json  mots français courants, sans ceux qui se
                                                   confondent avec un mot zarma

Seuls des MOTS et leur fréquence sortent d'ici, jamais une phrase. Aucune donnée de Murya n'est lue.

Recueils (à télécharger soi-même, ils ne sont pas dans le dépôt) :
  mt560.json   60 515 phrases anglais-zarma, OPUS MT560 (CC BY 4.0), en JSON : [{"dje": "…"}, …].
               La référence : chaque mot y est toujours écrit pareil.
  smol/        google/smol, fichiers *dje_en.jsonl (CC BY 4.0)
  oral.json    textes de facebook/omnilingual-asr-corpus, dje_Latn (CC BY 4.0) : du zarma parlé,
               [{"raw_text": "…", "speaker_id": "…"}, …]
  Lexique383.tsv   https://www.lexique.org (CC BY-SA 4.0)

Lancement, depuis la racine :
  worker/.venv/Scripts/python.exe -X utf8 scripts/dictionnaire.py DOSSIER_DES_RECUEILS
"""

from __future__ import annotations

import csv
import itertools
import json
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "worker"))

from murya_worker import orthographe as o  # noqa: E402

OUT = ROOT / "packages" / "commun" / "src"
RULES = o.load_rules()["langues"]["dje"]
WORD = o._regex("{L}+")
#: Un mot du recueil de référence doit y être au moins trois fois : moins, c'est souvent une faute.
MIN_REFERENCE = 3
#: Un mot français de moins de quatre lettres prouve trop peu ; un mot rare ne sert pas.
MIN_FRENCH_LETTERS, MIN_FRENCH_FREQUENCY = 4, 2.0

#: Mots français pris pour un prénom courant au Niger : « Moussa » n'est pas « mousse » + « a ».
LIKE_A_NAME = {"mousse", "mousses", "mousser"}

# Comment un francophone écrit souvent les sons du zarma (ce que les règles de lettres remettent).
HABITS = [
    [("ŋ", "ng"), ("ŋ", "n")],
    [("ɲ", "ny"), ("ɲ", "gn")],
    [("c", "tch"), ("c", "ch")],
    [("u", "ou")],
    [("j", "dj")],
    [("w", "ou")],
    [("y", "i")],
    [("s", "ss")],
    [("s", "c")],
    [("k", "c")],
]


def written(text: str) -> str:
    """Le texte écrit selon les règles de Murya."""
    return o._letter_rules(o.clean(text), RULES["regles"])[0]


def single(word: str) -> str:
    """« kwaara » -> « kwara » : les lettres doubles écrites une fois."""
    return re.sub(r"(.)\1", r"\1", word)


def sound(word: str) -> str:
    """Deux écritures du même mot ont le même « son » (même calcul dans dictionnaire.ts)."""
    s = re.sub("[\u0300-\u036f]", "", o.unicodedata.normalize("NFD", word.lower()))
    s = single(s.replace("ŋ", "n").replace("ɲ", "n"))
    s = re.sub("m(?=[bp])", "n", s).replace("sh", "s").replace("ch", "c")
    s = re.sub("(?<=[kg])way(?![aeiou])", "oy", s)
    return re.sub("ay(?![aeiou])", "ey", s)


def french_spellings(word: str) -> set[str]:
    """Les façons dont un francophone peut écrire ce mot zarma : « fu » -> « fou »."""
    out = {word, single(word)}
    for choices in HABITS:
        out |= {w.replace(a, b) for w in out for a, b in choices if a in w}
    return {o._simple(w) for w in out}


def zarma(folder: Path) -> tuple[Counter[str], Counter[tuple[str, str]], Counter[str], set[str]]:
    """Mots zarma retenus (et leur fréquence), suites de deux mots, autres écritures vues dans les
    recueils, et tous les mots rencontrés."""
    reference, names, pairs = Counter(), Counter(), Counter()
    for row in json.loads((folder / "mt560.json").read_text(encoding="utf-8")):
        text = written(row["dje"].replace(" ' ", "'").replace(" '", "'"))
        previous, end = "", -9
        for match in WORD.finditer(text):
            word = match.group(0).lower()
            reference[word] += 1
            starts = not text[: match.start()].strip(" \"'(«“‹") or re.search(r"[.?!:;] *[\"'(«“‹]* *$", text[: match.start()])
            if match.group(0)[0] != word[0] and not starts:
                names[word] += 1
            if match.start() == end + 1:
                pairs[(previous, word)] += 1
            previous, end = word, match.end()

    others: dict[str, set[str]] = defaultdict(set)
    amount = Counter()
    voices: dict[str, set[str]] = defaultdict(set)
    for file in sorted((folder / "smol").glob("*dje_en.jsonl")):
        for line in file.read_text(encoding="utf-8").splitlines():
            row = json.loads(line)
            for text in row.get("srcs") or [row["src"]]:
                for word in WORD.findall(written(text).lower()):
                    others[word].add(file.name)
                    amount[word] += 1
    for row in json.loads((folder / "oral.json").read_text(encoding="utf-8")):
        text = row["raw_text"]
        if re.search("[\x00-\x08\x0e-\x1f]", text):
            continue  # quelques lignes du recueil sont abîmées
        for word in WORD.findall(written(re.sub(r"<[^>]*>|\[[^\]]*\]", " ", text)).lower()):
            voices[word].add(row["speaker_id"])
            amount[word] += 1
    for word, speakers in voices.items():
        others[word].update(["oral"] if len(speakers) >= 2 else [], ["oral+"] if len(speakers) >= 4 else [])

    odd = o._regex(RULES["a_relire"])
    kept = Counter()
    for word, n in reference.items():
        if n >= MIN_REFERENCE and names[word] < 0.8 * n and not odd.search(word) and word[0].isalpha():
            kept[word] = n
    pairs = Counter({p: n for p, n in pairs.items() if n >= 30 and p[0] in kept and p[1] in kept})
    joined = {a + b for a, b in pairs}
    sounds = {sound(word) for word in kept}
    french = o._french_words()[0]
    for word, where in sorted(others.items(), key=lambda item: (-amount[item[0]], item[0])):
        # Un mot absent de la référence : vu à deux endroits, et pas une autre écriture d'un mot déjà là.
        if len(where) >= 2 and amount[word] >= 5 and len(word) > 1 and sound(word) not in sounds:
            if not odd.search(word) and o._simple(word) not in french and word not in joined:
                kept[word] = amount[word]
                sounds.add(sound(word))
    for word in RULES["mots_confirmes"]:
        kept[word] = max(kept[word], MIN_REFERENCE)
    met = {w for w, n in reference.items() if n >= 2} | {w for w, where in others.items() if len(where) >= 2}
    seen = Counter({w: n for w, n in amount.items() if n >= 3 and w not in kept and (sound(w) in sounds or w in joined)})
    return kept, pairs, seen, met | set(kept)


def common_french(folder: Path, kept: Counter[str], met: set[str]) -> list[str]:
    """Mots français courants, sans ceux qu'on confondrait avec un mot zarma, même mal écrit."""
    frequency = Counter()
    with (folder / "Lexique383.tsv").open(encoding="utf-8") as file:
        for row in csv.DictReader(file, delimiter="\t", quoting=csv.QUOTE_NONE):
            if re.fullmatch("[a-zà-öø-ÿœæ]+", row["ortho"]):
                frequency[row["ortho"]] += float(row["freqfilms2"] or 0) + float(row["freqlivres"] or 0)
    confusing = {o._simple(w) for w in met}
    for word in kept:
        confusing |= french_spellings(word)
    return sorted(
        word
        for word, n in frequency.items()
        if len(word) >= MIN_FRENCH_LETTERS and n >= MIN_FRENCH_FREQUENCY and o._simple(word) not in confusing
        and word not in LIKE_A_NAME
        # « bang », « gang » : c'est ainsi qu'on écrit souvent un mot zarma en « ŋ ».
        and not re.fullmatch(".{1,3}ng", word)
    )


def by_level(words: dict[str, int]) -> dict[str, str]:
    """Les mots rangés par fréquence : « 10 » = vu au moins 2 puissance 10 fois."""
    groups: dict[int, list[str]] = defaultdict(list)
    for word, n in words.items():
        groups[int(math.log2(n))].append(word)
    return {str(level): " ".join(sorted(groups[level])) for level in sorted(groups, reverse=True)}


def write(name: str, data: dict) -> None:
    (OUT / name).write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"{name} : {(OUT / name).stat().st_size // 1024} Ko")


def main() -> None:
    folder = Path(sys.argv[1])
    kept, pairs, seen, met = zarma(folder)
    write("dictionnaire-dje.json", {
        "LISEZMOI": [
            "Mots zarma, une seule écriture par mot. Fabriqué par scripts/dictionnaire.py : ne pas modifier à la main.",
            "Un mot à ajouter : « mots_confirmes » dans orthographe.json, puis relancer le programme.",
            "« mots » : rangés par fréquence, « 10 » = vu au moins 2 puissance 10 fois.",
            "« suites » : deux mots qui se suivent souvent, pour séparer « haykulu » en « hay kulu ».",
            "« autres » : d'autres écritures vues dans les recueils. Plus une écriture y est courante, moins Murya est sûr de lui.",
        ],
        "sources": [
            "OPUS MT560, anglais-zarma (CC BY 4.0) : https://opus.nlpl.eu/MT560",
            "Google SMOL, zarma (CC BY 4.0) : https://huggingface.co/datasets/google/smol",
            "Meta Omnilingual ASR Corpus, dje_Latn (CC BY 4.0) : https://huggingface.co/datasets/facebook/omnilingual-asr-corpus",
        ],
        "mots": by_level(kept),
        "suites": by_level({"+".join(p): n for p, n in pairs.items()}),
        "autres": by_level(seen),
    })
    french = common_french(folder, kept, met)
    write("mots-francais-courants.json", {
        "LISEZMOI": [
            "Mots français courants. Fabriqué par scripts/dictionnaire.py : ne pas modifier à la main.",
            "Un mot à ajouter : mots-francais.json. Les mots qui ressemblent à un mot zarma n'y sont pas.",
        ],
        "source": "Lexique 3.83, New & Pallier, https://www.lexique.org ; mots de quatre lettres et plus, assez fréquents.",
        "licence": "Ce fichier est sous licence CC BY-SA 4.0, comme Lexique : https://creativecommons.org/licenses/by-sa/4.0/deed.fr",
        "mots": " ".join(french),
    })
    print(len(kept), "mots zarma,", len(pairs), "suites,", len(french), "mots français")
    # Un mot zarma que les règles prendraient pour du français : à regarder à chaque fabrication.
    o._french_words.cache_clear()
    wrong = [w for w in kept if o._french_part(w, (), RULES["terminaisons"])]
    print("mots zarma pris pour du français :", len(wrong), wrong[:60])


if __name__ == "__main__":
    main()
