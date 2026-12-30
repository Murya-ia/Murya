"""Aide à l'écriture : une IA libre propose un premier texte pour chaque audio à transcrire.

L'équipe l'écoute, le corrige et l'enregistre : la proposition n'est jamais un texte validé.

Le modèle est « Omnilingual ASR » de Meta (licence Apache 2.0), en version légère. Il tourne sur la
machine de GitHub Actions, gratuite pour un dépôt public : aucune voix ne part chez une autre
entreprise. En zarma, il se trompe sur environ une lettre sur quatre (mesuré sur le corpus public
facebook/omnilingual-asr-corpus, avec des phrases de 4 à 8 secondes).

Les journaux de GitHub Actions sont publics : ne jamais y écrire un texte proposé.

Lancement :  python -m murya_worker.brouillon --verifier     (y a-t-il du travail ?)
             python -m murya_worker.brouillon --modele DOSSIER
"""

from __future__ import annotations

import argparse
import io
import os
import time
import unicodedata
import wave
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable, Protocol

# Le reste s'importe au moment de servir : « --verifier » marche sans rien installer.
if TYPE_CHECKING:
    import numpy as np

REPO = "csukuangfj2/sherpa-onnx-omnilingual-asr-1600-languages-1B-ctc-v2-int8-2026-02-05"
#: Version exacte du modèle : un fichier changé chez eux ne change rien chez nous.
REVISION = "5243e02858d1428b8fbeeb5f7f1cc6fccf4d9433"
MODEL = "omnilingual-ctc-1b-v2"
RATE = 16_000
#: Au-delà de quelques secondes, ce modèle se perd : un audio long est coupé pendant un silence.
MAX_SECONDS, CUT_FROM, CUT_TO = 10, 4, 8


class Rpc(Protocol):
    def rpc(self, function: str, args: dict[str, Any]) -> Any: ...


class Files(Protocol):
    def get(self, key: str) -> bytes: ...


def read_wav(data: bytes) -> np.ndarray:
    import numpy as np

    from .arranger import louder
    from .blancs import trim_blanks

    with wave.open(io.BytesIO(louder(trim_blanks(data)))) as reader:
        if (reader.getframerate(), reader.getnchannels(), reader.getsampwidth()) != (RATE, 1, 2):
            raise ValueError("format audio inattendu")
        frames = reader.readframes(reader.getnframes())
    return np.frombuffer(frames, dtype="<i2").astype(np.float32) / 32768


def pieces(samples: np.ndarray) -> list[np.ndarray]:
    """L'audio entier s'il est court ; sinon des morceaux coupés à l'instant le plus calme."""
    if len(samples) <= MAX_SECONDS * RATE:
        return [samples]
    step, out, start = RATE // 10, [], 0
    while len(samples) - start > CUT_TO * RATE:
        window = samples[start + CUT_FROM * RATE : start + CUT_TO * RATE]
        loudness = (window[: len(window) // step * step].reshape(-1, step) ** 2).mean(axis=1)
        end = start + CUT_FROM * RATE + int(loudness.argmin()) * step + step // 2
        out.append(samples[start:end])
        start = end
    if len(samples) - start > RATE // 2:
        out.append(samples[start:])
    return out


def usable(text: str) -> str:
    """Le texte proposé, ou rien s'il n'est pas écrit avec notre alphabet (arabe, tifinagh…)."""
    text = " ".join(text.split())
    letters = [c for c in text if c.isalpha()]
    latin = sum("LATIN" in unicodedata.name(c, "") for c in letters)
    return text if letters and latin >= 0.9 * len(letters) else ""


def run(db: Rpc, files: Files, listen: Callable[[Any], str], max_seconds: float) -> dict[str, int]:
    """Propose un texte pour chaque audio en attente. `listen` : un son -> ce qui y est dit."""
    deadline = time.monotonic() + max_seconds
    stats = {"proposes": 0, "vides": 0, "echecs": 0}
    failed: set[str] = set()
    while time.monotonic() < deadline:
        # Un audio en échec reste à faire : il sera retenté au prochain passage.
        todo = [r for r in db.rpc("worker_drafts_todo", {"p_limit": 50 + len(failed)}) if r["id"] not in failed]
        if not todo:
            break
        for recording in todo:
            if time.monotonic() >= deadline:
                break
            try:
                samples = read_wav(files.get(recording["cle"]))
                text = usable(" ".join(listen(piece) for piece in pieces(samples)))
                db.rpc(
                    "worker_save_draft",
                    {"p_recording_id": recording["id"], "p_text": text, "p_model": MODEL},
                )
                stats["proposes" if text else "vides"] += 1
            except Exception as error:  # noqa: BLE001 — un audio raté ne doit pas arrêter les autres
                print(f"Audio {recording['id']} : {type(error).__name__}")  # jamais le texte
                failed.add(recording["id"])
                stats["echecs"] += 1
    return stats


def load_model(folder: Path) -> Callable[[Any], str]:
    """Le modèle, téléchargé une fois puis gardé en cache par le workflow."""
    import sherpa_onnx
    from huggingface_hub import snapshot_download

    if not (folder / "tokens.txt").exists() or not (folder / "model.int8.onnx").exists():
        snapshot_download(
            REPO, revision=REVISION, allow_patterns=["model.int8.onnx", "tokens.txt"], local_dir=folder
        )
    recognizer = sherpa_onnx.OfflineRecognizer.from_omnilingual_asr_ctc(
        model=str(folder / "model.int8.onnx"),
        tokens=str(folder / "tokens.txt"),
        num_threads=os.cpu_count() or 2,
    )

    def listen(samples: Any) -> str:
        stream = recognizer.create_stream()
        stream.accept_waveform(RATE, samples)
        recognizer.decode_stream(stream)
        return stream.result.text

    return listen


def main() -> None:
    from .services import Storage, Supabase, env

    parser = argparse.ArgumentParser(description="Propose un premier texte pour les audios à transcrire.")
    parser.add_argument("--verifier", action="store_true", help="dit seulement s'il y a du travail")
    parser.add_argument("--modele", type=Path, default=Path("modele"), help="dossier du modèle")
    parser.add_argument("--max-minutes", type=float, default=40)
    args = parser.parse_args()

    db = Supabase(env("SUPABASE_URL"), env("SUPABASE_SECRET_KEY"))
    if args.verifier:
        waiting = bool(db.rpc("worker_drafts_todo", {"p_limit": 1}))
        print("Des audios attendent une proposition." if waiting else "Rien à écrire.")
        if output := os.environ.get("GITHUB_OUTPUT"):
            with open(output, "a", encoding="utf-8") as file:
                file.write(f"a_faire={str(waiting).lower()}\n")
        return
    files = Storage(
        env("R2_ACCOUNT_ID"), env("R2_BUCKET_AUDIO"), env("R2_ACCESS_KEY_ID"), env("R2_SECRET_ACCESS_KEY")
    )
    stats = run(db, files, load_model(args.modele), args.max_minutes * 60)
    print(
        f"Textes proposés : {stats['proposes']}, sans proposition : {stats['vides']}, "
        f"échecs : {stats['echecs']}."
    )


if __name__ == "__main__":
    main()
