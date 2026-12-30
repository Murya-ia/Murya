"""Les blancs avant et après la voix : on en garde une seconde de chaque côté, sans le choc du doigt
sur le bouton. Dans le doute, on garde. Les pauses entre les mots ne sont jamais touchées.

L'app des voix le fait déjà avant l'envoi. Ici, pour l'export et l'aide à l'écriture, on le refait
sur les audios reçus avant (ou d'un téléphone pas encore à jour) ; l'original ne change pas.

Même calcul, expliqué pas à pas, dans packages/commun/src/audio/blancs.ts. Les deux programmes sont
vérifiés sur la même liste d'exemples (blancs.cas.json).
"""

from __future__ import annotations

import io
import wave
from typing import Callable

import numpy as np

FRAME_MS = 20
# Durées, en trames de 20 ms.
MARGIN, MIN_VOICE, MIN_MARGIN, CALM_EDGE, MAX_SHIFT, MAX_LOST = 50, 5, 5, 12, 25, 10
# Niveaux, en dB.
ABOVE_NOISE, MIN_DBFS, BELOW_LOUD, MIN_CONTRAST = 10, -65, 28, 15


def _percentile(values: np.ndarray, p: float) -> float:
    return float(np.sort(values)[min(values.size - 1, int(p * values.size))])


def _voice(levels: np.ndarray, threshold: float) -> tuple[int, int] | None:
    """Début de la première syllabe et fin de la dernière."""
    runs: list[list[int]] = []
    for i in np.flatnonzero(levels >= threshold).tolist():
        if runs and i - runs[-1][1] <= 1:  # une seule trame calme n'arrête pas un son
            runs[-1][1] = i + 1
        else:
            runs.append([i, i + 1])
    syllables = [run for run in runs if run[1] - run[0] >= MIN_VOICE]
    return (syllables[0][0], syllables[-1][1]) if syllables else None


def _nearest(at: int, is_good: Callable[[int], bool]) -> int:
    for shift in range(MAX_SHIFT + 1):
        for place in (at - shift, at + shift):
            if is_good(place):
                return place
    return at


def kept_frames(levels: np.ndarray) -> tuple[int, int]:
    """Trames à garder, de la première à la dernière exclue, d'après le niveau de chacune."""
    count = levels.size
    if count == 0:
        return 0, 0
    noise = _percentile(levels, 0.1)
    audible = max(noise + ABOVE_NOISE, MIN_DBFS)
    sounds = levels[levels >= audible]
    if sounds.size == 0:
        return 0, count
    loud = _percentile(sounds, 0.75)
    if loud - noise < MIN_CONTRAST:
        return 0, count
    voice = _voice(levels, max(audible, loud - BELOW_LOUD))
    if voice is None:
        return 0, count
    first, last = voice
    # Trop de sons, même faibles, dans ce qu'on allait retirer : peut-être des mots. On les garde.
    widest = _voice(levels, audible) or voice
    if (levels[: max(0, first - MARGIN)] >= audible).sum() > MAX_LOST:
        first = widest[0]
    if (levels[last + MARGIN :] >= audible).sum() > MAX_LOST:
        last = widest[1]
    while first > 0 and levels[first - 1] >= audible:
        first -= 1
    while last < count and levels[last] >= audible:
        last += 1

    def calm(start: int, end: int) -> bool:
        return not (levels[start:end] >= audible).any()

    return (
        _nearest(
            max(0, first - MARGIN),
            lambda at: 0 <= at <= first - MIN_MARGIN and calm(at, min(first, at + CALM_EDGE)),
        ),
        _nearest(
            min(count, last + MARGIN),
            lambda at: last + MIN_MARGIN <= at <= count and calm(max(last, at - CALM_EDGE), at),
        ),
    )


def trim_blanks(data: bytes) -> bytes:
    """Le même WAV, sans ses blancs trop longs. Rien à couper : rendu tel quel."""
    with wave.open(io.BytesIO(data)) as reader:
        params = reader.getparams()
        pcm = reader.readframes(params.nframes)
    if params.sampwidth != 2 or params.nchannels != 1:
        return data
    samples = np.frombuffer(pcm, dtype="<i2").astype(np.float64) / 32768
    frame = max(1, round(params.framerate * FRAME_MS / 1000))
    count = samples.size // frame
    power = np.mean(samples[: count * frame].reshape(count, frame) ** 2, axis=1)
    start, end = kept_frames(10 * np.log10(np.maximum(power, 1e-10)))  # -100 dB au plus bas
    if (start, end) == (0, count):
        return data
    target = io.BytesIO()
    with wave.open(target, "wb") as writer:
        writer.setparams(params)
        writer.writeframes(pcm[start * frame * 2 : None if end == count else end * frame * 2])
    return target.getvalue()
