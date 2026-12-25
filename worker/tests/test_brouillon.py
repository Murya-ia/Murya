"""Tests de l'aide à l'écriture, sans le modèle (il pèse 1 Go) : une fausse oreille le remplace."""

from typing import Any

import numpy as np

from murya_worker.brouillon import MODEL, RATE, pieces, read_wav, run, usable
from tests.test_checks import make_wav, speech


class FakeDb:
    """Comme la base : un audio qui a sa proposition n'est plus à faire."""

    def __init__(self, ids: list[str]) -> None:
        self.ids = ids
        self.drafts: dict[str, str] = {}

    def rpc(self, function: str, args: dict[str, Any]) -> Any:
        if function == "worker_drafts_todo":
            todo = [i for i in self.ids if i not in self.drafts]
            return [{"id": i, "cle": f"{i}.wav"} for i in todo[: args["p_limit"]]]
        assert function == "worker_save_draft" and args["p_model"] == MODEL
        self.drafts[args["p_recording_id"]] = args["p_text"]
        return None


class FakeFiles:
    def __init__(self, files: dict[str, bytes]) -> None:
        self.files = files

    def get(self, key: str) -> bytes:
        return self.files[key]


def test_propose_un_texte_sans_s_arreter_a_un_audio_rate(capsys):
    db = FakeDb(["a", "absent", "b"])
    sound = make_wav(speech(0.5, 2, 0.5))
    stats = run(db, FakeFiles({"a.wav": sound, "b.wav": sound}), lambda s: " ay ga  koy habu ", 60)
    assert stats == {"proposes": 2, "vides": 0, "echecs": 1}
    assert db.drafts == {"a": "ay ga koy habu", "b": "ay ga koy habu"}
    # Les journaux sont publics : ce qui est dit n'y apparaît jamais.
    assert "koy" not in capsys.readouterr().out


def test_un_texte_dans_un_autre_alphabet_n_est_pas_propose():
    assert usable("ay ga ŋwa hãy kaŋ") == "ay ga ŋwa hãy kaŋ"
    assert usable("ⴰⵢ ⴳⴰ ⴽⵓⵢ") == "" and usable("السلام عليكم") == "" and usable("…") == ""


def test_un_audio_long_est_coupe_pendant_les_silences():
    short = read_wav(make_wav(speech(0.5, 8, 0.5)))
    assert len(pieces(short)) == 1
    # Trois phrases de 5 s séparées par une seconde de silence.
    long = np.concatenate([speech(0.5, 5, 0.5) for _ in range(3)]).astype(np.float32)
    cut = pieces(long)
    assert len(cut) == 3 and sum(map(len, cut)) == len(long)
    for end in np.cumsum([len(p) for p in cut])[:-1]:
        assert np.abs(long[end - RATE // 50 : end + RATE // 50]).max() < 0.01
