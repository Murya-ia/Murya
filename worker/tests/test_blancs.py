"""Tests de la coupe des blancs. Les exemples sont les mêmes que ceux de l'app des voix."""

import json
from pathlib import Path

import numpy as np
import pytest

from murya_worker.blancs import kept_frames, trim_blanks
from murya_worker.checks import read_wav
from tests.test_checks import make_wav, speech

CASES = json.loads(
    (Path(__file__).parents[2] / "packages/commun/src/audio/blancs.cas.json").read_text(encoding="utf-8")
)


@pytest.mark.parametrize("case", CASES, ids=[case["cas"] for case in CASES])
def test_exemples_communs_avec_l_app(case: dict) -> None:
    levels = np.repeat([db for _, db in case["trames"]], [n for n, _ in case["trames"]]).astype(float)
    assert list(kept_frames(levels)) == case["garde"]


def test_garde_une_seconde_de_chaque_cote_sans_toucher_a_la_voix() -> None:
    data = make_wav(speech(4.5, 2, 5))
    whole, info = read_wav(data)
    kept, kept_info = read_wav(trim_blanks(data))
    assert kept_info == info and abs(kept.size / 16000 - 4) < 0.05
    start = 16000 * 7 // 2
    assert np.array_equal(kept, whole[start : start + kept.size])


@pytest.mark.parametrize("samples", [speech(0.6, 2, 0.5), np.zeros(16000), np.zeros(0)])
def test_rien_a_couper_rendu_tel_quel(samples: np.ndarray) -> None:
    data = make_wav(samples)
    assert trim_blanks(data) == data
