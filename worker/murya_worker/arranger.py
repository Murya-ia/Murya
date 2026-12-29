"""Arrange un audio et son texte pour entraîner l'IA. À l'export seulement : ce que Murya garde
(audios d'origine, textes écrits par l'équipe) ne change pas.

  - Le texte suit les règles d'écriture de la langue et les mots décidés par l'équipe. Les mots
    français dits dans l'audio restent tels que l'équipe les a écrits.
  - Le volume est monté, comme quand l'équipe écoute (packages/commun/src/audio/listening.ts).
  - Ce qui paraît anormal est signalé pour qu'une personne le regarde, jamais supprimé.
"""

from __future__ import annotations

import io
import re
import wave
from difflib import SequenceMatcher
from typing import Any, Iterable

import numpy as np

from .orthographe import correct, without_marks

#: Gain maximal (+30 dB) et niveau visé pour le son le plus fort, comme à l'écoute.
MAX_GAIN = 31.6
TARGET_PEAK = 0.9

#: Lettres par seconde d'audio, silences compris. Une phrase normale en a entre 3 et 15 : en
#: dehors de ces limites, le texte est sans doute incomplet, ou ce n'est pas le bon.
MIN_LETTERS_PER_SECOND = 2
MAX_LETTERS_PER_SECOND = 18

LETTERS = re.compile(r"[^\W\d_]")
WORDS = re.compile(r"[^\W_][\w\u0300-\u036f'-]*")


def louder(data: bytes) -> bytes:
    """Le même WAV, assez fort pour être entendu. Un audio déjà assez fort est rendu tel quel."""
    with wave.open(io.BytesIO(data)) as reader:
        params = reader.getparams()
        frames = reader.readframes(params.nframes)
    if params.sampwidth != 2:
        return data
    samples = np.frombuffer(frames, dtype="<i2").astype(np.float64)
    peak = np.abs(samples).max(initial=0) / 32768
    gain = min(MAX_GAIN, TARGET_PEAK / peak) if peak else 1
    if gain <= 1.05:
        return data
    target = io.BytesIO()
    with wave.open(target, "wb") as writer:
        writer.setparams(params)
        writer.writeframes(np.round(samples * gain).astype("<i2").tobytes())
    return target.getvalue()


def _words(text: str) -> list[str]:
    return WORDS.findall(without_marks(text).lower())


def arrange_text(
    text: str, language: str, decisions: Iterable[dict[str, Any]], french: str, seconds: float
) -> tuple[str, list[str]]:
    """Texte prêt pour l'entraînement, avec les marques de l'équipe ([fr]…), et ce qu'une personne
    doit y regarder."""
    corrected = correct(text, language, decisions, french)
    checks = list(corrected.a_verifier)
    if french and _words(text) == _words(french):
        checks.append("c'est la phrase française")
    if "[inaudible]" in corrected.texte:
        checks.append("un passage est inaudible")  # le texte ne dit pas tout ce qu'on entend
    letters = len(LETTERS.findall(without_marks(corrected.texte)))
    if letters < MIN_LETTERS_PER_SECOND * seconds:
        checks.append("texte court pour la durée de l'audio")
    elif letters > MAX_LETTERS_PER_SECOND * seconds:
        checks.append("texte long pour la durée de l'audio")
    return corrected.texte, checks


def word_changes(before: str, after: str) -> list[tuple[str, str]]:
    """Mots changés d'un texte à l'autre : « irma kang » → « ir ma kaŋ » donne
    [("irma", "ir ma"), ("kang", "kaŋ")]."""
    a, b = _words(before), _words(after)
    changes = []
    for tag, i, i_end, j, j_end in SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if tag != "replace":
            continue
        for index, word in enumerate(a[i:i_end], start=1):
            # Un mot peut être devenu deux ou trois mots : on prend ce qui lui ressemble le plus,
            # en laissant au moins un mot à chacun des suivants.
            room = (j_end - j) - (i_end - i - index)
            if room < 1:
                break
            size = room if index == i_end - i else max(
                range(1, min(room, 3) + 1),
                key=lambda n: SequenceMatcher(None, word, "".join(b[j : j + n])).ratio(),
            )
            new = " ".join(b[j : j + size])
            if new != word:
                changes.append((word, new))
            j += size
    return changes
