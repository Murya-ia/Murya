"""Exports (spec §5.9) : construit une version du jeu de données demandée par un admin, prête
pour entraîner l'IA.

Pour chaque tâche « exporter » :
  1. la base donne la liste des audios validés (texte corrigé s'il y a lieu), avec la partie
     de chaque voix (`train`, ou `test` pour les voix examen) ;
  2. les audios sont copiés depuis R2, volume monté, blancs trop longs coupés (voir blancs.py), et
     leurs textes remis selon les règles d'écriture (voir arranger.py). Ils sont alors triés : `pret/` (à donner tel quel au programme
     d'entraînement, une partie par sous-dossier), `a_corriger/` (un texte à revoir) et
     `en_double/` (phrase d'essai déjà dite par assez de voix) ;
  3. on écrit `metadata.csv`, `metadata.jsonl`, le tableau Excel de l'équipe (`phrases.xlsx`), son
     dictionnaire (`dictionnaire.csv`, dans l'archive) et la fiche de version `README.md` ;
  4. on range dans le bucket des exports ces fichiers et une archive .zip du tout ;
  5. si Hugging Face est configuré, on pousse le dossier sur un dépôt PRIVÉ, avec une
     étiquette par version (v001, v002…) ;
  6. la base note la version comme prête et fige la partie de chaque voix exportée.

Les identités ne sont jamais dans la base vue par le worker : une voix n'est connue que par
son numéro (V012). Lancement :  python -m murya_worker.export
"""

from __future__ import annotations

import csv
import io
import json
import re
import shutil
import socket
import tempfile
import time
import wave
import zipfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Callable, Protocol

from . import dictionnaire
from .arranger import arrange_text, louder
from .blancs import trim_blanks
from .orthographe import without_marks
from .stores import Store
from .tableau import write_table

#: Colonnes des métadonnées, et ce qu'elles contiennent (expliqué dans la fiche de version).
COLUMNS = {
    "file_name": "le fichier audio, avec son dossier",
    "texte": "ce qui est dit, écrit selon les règles, sans marques : c'est le texte à apprendre",
    "texte_balises": "le même texte avec les marques de l'équipe : `[fr]…[/fr]` autour d'un mot "
                     "français, `[bruit]`, `[rire]`",
    "francais": "la phrase française (vide pour une réponse libre)",
    "question": "la question posée, pour une réponse libre",
    "id_phrase": "numéro de la phrase",
    "voix": "numéro de la voix",
    "sexe": "sexe de la personne",
    "tranche_age": "sa tranche d'âge",
    "region": "sa région",
    "langue_maternelle": "sa langue maternelle",
    "duree_s": "durée en secondes",
    "partition": "`train` (apprendre) ou `test` (noter)",
    "mode": "`traduction_orale` (le français dit dans la langue), `libre` (réponse à une question, "
            "avec ses propres mots), `lecture`, ou `repetition` (phrase écoutée puis répétée)",
    "essai": "`oui` pour les phrases d'essai, les mêmes pour toutes les voix",
    "a_verifier": "ce qu'une personne doit corriger (toujours vide dans `pret/`)",
    "texte_equipe": "le texte tel que l'équipe l'a écrit",
}
PARTITIONS = ("train", "test")
#: Dossiers de l'export : ce qui sert à entraîner, et ce qui est mis de côté.
READY, TO_FIX, REPEATED = "pret", "a_corriger", "en_double"
#: Phrases d'essai, les mêmes pour toutes les voix : au-delà, elles prendraient trop de place dans
#: l'entraînement (les autres phrases ont `target_reads` = 3 voix).
MAX_TEST_READS = 3
FILES = ("README.md", "metadata.csv", "metadata.jsonl", "phrases.xlsx")
DOWNLOAD_THREADS = 16


#: Région et langue maternelle : un code de la liste de l'app. Autre chose (« =LIEN(…) ») vient d'un
#: envoi trafiqué, et deviendrait une formule dans metadata.csv ouvert avec Excel.
CODE = re.compile(r"[^\W\d_][\w -]*")


class Rpc(Protocol):
    def rpc(self, function: str, args: dict[str, Any]) -> Any: ...


# Envoi vers Hugging Face : (dossier, nom du dépôt, version) -> adresse du dépôt.
Publisher = Callable[[Path, str, int], str]


def file_name(audio: dict[str, Any]) -> str:
    return f"{audio['voix']}_{audio['phrase']}_{audio['prise']}.wav"


def code(value: str | None) -> str:
    return value if value and CODE.fullmatch(value) else ""


def wav_seconds(data: bytes) -> float:
    with wave.open(io.BytesIO(data)) as reader:
        return reader.getnframes() / reader.getframerate()


def hours(seconds: float) -> float:
    return round(seconds / 3600, 4)


def duration(hours_: float) -> str:
    """Durée lisible : « 12 h 05 min », « 7 min », « 40 s »."""
    seconds = round(hours_ * 3600)
    if seconds < 60:
        return f"{seconds} s"
    h, m = divmod(round(seconds / 60), 60)
    return f"{h} h {m:02d} min" if h else f"{m} min"


def folder(row: dict[str, Any]) -> str:
    """Le dossier d'un audio, d'après son chemin : `pret`, `a_corriger` ou `en_double`."""
    return row["file_name"].split("/", 1)[0]


def sort_rows(rows: list[dict[str, Any]]) -> None:
    """Trie les audios : complète `file_name` avec leur dossier. Rien n'est supprimé."""
    test_reads: Counter[tuple[str, str]] = Counter()
    for row in rows:
        place = f"{READY}/{row['partition']}"
        if row["a_verifier"]:
            place = TO_FIX
        elif row["essai"] == "oui":
            phrase = (row["partition"], row["id_phrase"])
            test_reads[phrase] += 1
            if test_reads[phrase] > MAX_TEST_READS:
                place = REPEATED
        row["file_name"] = f"{place}/{row['file_name']}"


def download_audios(job: dict[str, Any], store: Store, root: Path) -> list[dict[str, Any]]:
    """Copie chaque audio, arrangé, dans son dossier et renvoie les lignes de métadonnées."""
    audios, decisions = job["audios"], job.get("mots_decides") or []

    def one(audio: dict[str, Any]) -> dict[str, Any]:
        data = trim_blanks(store.get(audio["cle"]))
        name = file_name(audio)
        (incoming / name).write_bytes(louder(data))
        seconds = wav_seconds(data)
        french = audio.get("francais") or ""
        text, checks = arrange_text(audio["texte"], job["langue"], decisions, french, seconds)
        return {
            "file_name": name,
            "texte": without_marks(text),
            "texte_balises": text,
            "francais": french,
            "question": audio.get("question") or "",
            "id_phrase": audio["phrase"],
            "voix": audio["voix"],
            "sexe": audio.get("sexe") or "",
            "tranche_age": audio.get("age") or "",
            "region": code(audio.get("region")),
            "langue_maternelle": code(audio.get("langue_maternelle")),
            "duree_s": round(seconds, 3),
            "partition": audio["partition"],
            "mode": audio.get("mode") or "lecture",
            "essai": "oui" if audio.get("essai") else "non",
            "a_verifier": " ; ".join(checks),
            "texte_equipe": audio["texte"],
        }

    incoming = root / "arrivee"  # le dossier dépend du texte : on trie quand tout est là
    incoming.mkdir(parents=True)
    with ThreadPoolExecutor(DOWNLOAD_THREADS) as pool:
        rows = list(pool.map(one, audios))
    sort_rows(rows)
    # Pas de dossier vide : une partie sans audio ferait échouer la lecture par Hugging Face.
    for row in rows:
        target = root / row["file_name"]
        target.parent.mkdir(parents=True, exist_ok=True)
        (incoming / target.name).rename(target)
    incoming.rmdir()
    return rows


def write_metadata(rows: list[dict[str, Any]], root: Path) -> None:
    """À la racine, metadata.csv et .jsonl : les audios prêts, avec leur chemin complet. Dans
    chaque dossier d'audios, un metadata.jsonl aux chemins relatifs : c'est ce que lit Hugging Face
    (format « audiofolder »). En JSON, un texte reste un texte : en CSV, la phrase « 0001 » y
    deviendrait le nombre 1."""

    def write_jsonl(path: Path, items: list[dict[str, Any]]) -> None:
        with path.open("w", encoding="utf-8", newline="\n") as file:
            for item in items:
                file.write(json.dumps(item, ensure_ascii=False) + "\n")

    ready = [row for row in rows if folder(row) == READY]
    with (root / "metadata.csv").open("w", encoding="utf-8", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(COLUMNS))
        writer.writeheader()
        writer.writerows(ready)
    write_jsonl(root / "metadata.jsonl", ready)

    by_folder: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        place, name = row["file_name"].rsplit("/", 1)
        by_folder.setdefault(place, []).append({**row, "file_name": name})
    for place, items in by_folder.items():
        write_jsonl(root / place / "metadata.jsonl", items)


def compute_stats(rows: list[dict[str, Any]]) -> dict[str, Any]:
    def part(items: list[dict[str, Any]]) -> dict[str, Any]:
        return {
            "audios": len(items),
            "heures": hours(sum(r["duree_s"] for r in items)),
            "voix": len({r["voix"] for r in items}),
        }

    voices = {r["voix"]: r for r in rows}  # une ligne par voix, pour la répartition
    folders = {name: [r for r in rows if folder(r) == name] for name in (READY, TO_FIX, REPEATED)}
    return {
        **part(rows),
        **{name: part(items) for name, items in folders.items()},
        # Les parties ne comptent que les audios prêts : c'est ce que l'IA recevra.
        **{name: part([r for r in folders[READY] if r["partition"] == name]) for name in PARTITIONS},
        "repartition": {
            key: dict(sorted(Counter(v[key] or "non précisé" for v in voices.values()).items()))
            for key in ("sexe", "tranche_age", "region")
        },
        "voix_liste": sorted(voices),
        "voix_examen": sorted({r["voix"] for r in rows if r["partition"] == "test"}),
        "essais": sum(r["essai"] == "oui" for r in rows),
        "textes": {
            "arranges": sum(r["texte_balises"] != r["texte_equipe"] for r in rows),
            "a_verifier": sum(bool(r["a_verifier"]) for r in rows),
        },
    }


def differences(stats: dict[str, Any], previous: dict[str, Any] | None) -> dict[str, Any] | None:
    if not previous:
        return None
    before = previous.get("stats") or {}
    old, new = set(before.get("voix_liste", [])), set(stats["voix_liste"])
    return {
        "version": previous["version"],
        "voix_ajoutees": sorted(new - old),
        "voix_absentes": sorted(old - new),
        "audios": stats["audios"] - before.get("audios", 0),
        "heures": round(stats["heures"] - before.get("heures", 0), 4),
    }


def readme(job: dict[str, Any], stats: dict[str, Any], diff: dict[str, Any] | None,
           words: int = 0) -> str:
    """Fiche de version (spec §5.9). L'en-tête YAML indique à Hugging Face les parties."""
    language, kind, version = language_name(job), job["type"], job["version"]
    names = {"varie": "voix variées", "principale": "voix principale"}
    title = f"{language}, {names.get(kind, kind)}, version {version:03d}"
    parts = [name for name in PARTITIONS if stats[name]["audios"]]
    roles = {"train": "pour apprendre", "test": "pour noter l'IA"}
    asides = {TO_FIX: "un texte à corriger", REPEATED: "phrases d'essai déjà dites par assez de voix"}

    def table(heading: str, counts: dict[str, int]) -> list[str]:
        lines = [f"| {heading} | Voix |", "| --- | ---: |"]
        lines += [f"| {key} | {value} |" for key, value in counts.items()]
        return lines + [""]

    def figures(label: str, part: dict[str, Any]) -> str:
        return f"| {label} | {part['audios']} | {duration(part['heures'])} | {part['voix']} |"

    lines = [
        "---",
        f"pretty_name: Murya {title}",
        *(["configs:", "  - config_name: default", "    data_files:"] if parts else []),
        *(line for name in parts
          for line in (f"      - split: {name}", f"        path: {READY}/{name}/**")),
        "---",
        "",
        f"# Murya — {title}",
        "",
        f"Export du {job['date'][:10]}. Audios WAV"
        f"{' 16 kHz' if kind == 'varie' else ''} mono, écoutés et validés par l'équipe Murya.",
        "",
        "**Le dossier `pret/` se donne tel quel au programme d'entraînement, sans rien modifier.** "
        "Ce qui demande encore un regard est à part, dans `a_corriger/`.",
        "",
        "## En chiffres",
        "",
        "| Dossier | Audios | Durée | Voix |",
        "| --- | ---: | ---: | ---: |",
        *(figures(f"`{READY}/{name}` : {roles[name]}", stats[name]) for name in parts),
        *(figures(f"`{name}` : {asides[name]}", stats[name]) for name in asides if stats[name]["audios"]),
        figures("Total", stats),
        "",
    ]
    if "test" in parts:
        lines += [
            "Partie `test` : tous les audios des voix « examen », qui n'apparaissent jamais dans "
            "`train`. Une voix garde sa partie d'une version à l'autre. Une même phrase française "
            "peut être dite par une voix de `train` et par une voix de `test`.",
        ]
    else:
        lines += [
            "Pas de partie `test` dans cette version : aucune voix « examen » n'est choisie (Murya "
            "en propose à partir de 10 voix). D'ici là, tous les audios prêts servent à apprendre.",
        ]
    texts = stats["textes"]
    lines += [
        "",
        "## Ce que l'export a arrangé",
        "",
        "Les enregistrements et les textes gardés par Murya, eux, ne changent pas.",
        "",
        f"- **Écriture** : {texts['arranges']} texte(s) sur {stats['audios']} remis selon les "
        "règles de la langue et les mots décidés par l'équipe. Le texte tel que l'équipe l'a "
        "écrit reste dans `texte_equipe`.",
        "- **Mots français** : gardés tels que la personne les a dits (« voisin », « porte »). Ce "
        "n'est pas une faute. `texte_balises` montre ceux que l'équipe a marqués `[fr]`.",
        "- **Volume** : monté quand la voix était enregistrée trop bas.",
        "- **Blancs** : une seconde gardée, au plus, avant et après la voix. Le bruit du doigt sur "
        "le bouton est retiré.",
        "",
        "## Ce qui est mis de côté",
        "",
        f"- **À corriger** : {stats[TO_FIX]['audios']} audio(s) dans `{TO_FIX}/`. La raison est "
        "dans `a_verifier` : mot inconnu, chiffre, texte trop court ou trop long pour l'audio… "
        "Corrigez leur texte dans l'espace équipe (Écoute → Textes validés, ou Phrases → Mots "
        f"décidés) : ils seront dans `{READY}/` à l'export suivant.",
        f"- **En double** : {stats[REPEATED]['audios']} audio(s) dans `{REPEATED}/`. Toutes les "
        f"premières voix ont dit les mêmes phrases d'essai : `{READY}/` en garde {MAX_TEST_READS} "
        "de chaque. Il n'y a rien à corriger.",
        "",
        "## Pour entraîner",
        "",
        "En Python, avec la bibliothèque `datasets` :",
        "",
        "```python",
        f'load_dataset("<dépôt Hugging Face>", revision="v{version:03d}")  # ou bien, avec l\'archive :',
        f'load_dataset("audiofolder", data_dir="<dossier de l\'archive>/{READY}")',
        "```",
        "",
        "## Répartition des voix",
        "",
        *table("Sexe", stats["repartition"]["sexe"]),
        *table("Tranche d'âge", stats["repartition"]["tranche_age"]),
        *table("Région", stats["repartition"]["region"]),
        "## Différences avec la version précédente",
        "",
    ]
    if diff is None:
        lines.append("Première version.")
    else:
        lines += [
            f"Par rapport à la version {diff['version']:03d} : {diff['audios']:+d} audios, "
            f"{'+' if diff['heures'] >= 0 else '−'}{duration(abs(diff['heures']))}.",
            "",
            f"- Voix ajoutées : {', '.join(diff['voix_ajoutees']) or 'aucune'}",
            f"- Voix absentes de cette version : {', '.join(diff['voix_absentes']) or 'aucune'}",
        ]
    withdrawn = job.get("retraits_depuis") or []
    if withdrawn:
        lines += [
            "",
            "**Voix retirées à leur demande depuis la version précédente** : "
            f"{', '.join(withdrawn)}. Supprimez leurs fichiers de toutes vos copies des versions "
            "précédentes.",
        ]
    lines += [
        "",
        "## Fichiers",
        "",
        "- `phrases.xlsx` : le tableau à lire (toutes les phrases, celles à corriger, les mots "
        "corrigés).",
        f"- `{READY}/` : les audios prêts, avec leurs textes (`metadata.jsonl` dans chaque dossier).",
        *([f"- `{dictionnaire.FILE}` : le dictionnaire de l'équipe, {words} mot(s) avec leur "
           "équivalent français (voir plus bas)."] if words else []),
        "- `metadata.csv`, `metadata.jsonl` : les mêmes textes, une ligne par audio prêt :",
        "",
        "| Colonne | Contenu |",
        "| --- | --- |",
        *(f"| `{name}` | {meaning} |" for name, meaning in COLUMNS.items()),
        "",
        *([
            f"Colonnes de `{dictionnaire.FILE}` (aussi dans `phrases.xlsx`, feuille Dictionnaire) :",
            "",
            "| Colonne | Contenu |",
            "| --- | --- |",
            *(f"| `{name}` | {meaning} |" for name, meaning in dictionnaire.COLUMNS.items()),
            "",
        ] if words else []),
        "Aucune identité (nom, contact) ne figure dans cet export : une voix n'est connue que "
        "par son numéro.",
        "",
    ]
    return "\n".join(lines)


def language_name(job: dict[str, Any]) -> str:
    return job.get("nom_langue") or job["langue"]


def make_zip(root: Path, target: Path) -> None:
    # Pas de compression : les WAV ne se compressent presque pas, et c'est bien plus rapide.
    with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_STORED, allowZip64=True) as archive:
        for path in sorted(root.rglob("*")):
            if path.is_file():
                archive.write(path, path.relative_to(root).as_posix())


def build_export(
    job: dict[str, Any],
    audio: Store,
    exports: Store,
    workdir: Path,
    publish: Publisher | None = None,
) -> tuple[dict[str, Any], str, str | None]:
    """Construit un export. Renvoie (chiffres, dossier dans le bucket, dépôt Hugging Face)."""
    if not job["audios"]:
        raise RuntimeError("aucun audio validé à exporter")
    name = f"murya-{job['langue']}-{job['type']}-v{job['version']:03d}"
    root = workdir / name
    rows = download_audios(job, audio, root)
    write_metadata(rows, root)
    words = dictionnaire.dictionary(job.get("mots_decides") or [], (row["texte"] for row in rows))
    if words:
        dictionnaire.write_dictionary(words, root / dictionnaire.FILE)
    write_table(rows, root / "phrases.xlsx", language_name(job), words)
    stats = compute_stats(rows)
    stats["differences"] = differences(stats, job.get("precedent"))
    (root / "README.md").write_text(
        readme(job, stats, stats["differences"], len(words)), encoding="utf-8"
    )

    archive = workdir / f"{name}.zip"
    make_zip(root, archive)
    stats["archive_octets"] = archive.stat().st_size
    stats["fichiers"] = [*FILES, "archive.zip"]
    location = f"{job['langue']}/{job['type']}/v{job['version']:03d}"
    for file in FILES:
        exports.put_file(f"{location}/{file}", root / file)
    exports.put_file(f"{location}/archive.zip", archive)

    hf_repo = publish(root, f"murya-{job['langue']}-{job['type']}", job["version"]) if publish else None
    return stats, location, hf_repo


def hugging_face_publisher(token: str, owner: str, suffix: str = "") -> Publisher:
    """`suffix` sépare les dépôts d'essai (ex. « -essai ») de ceux de la production."""

    def publish(folder: Path, repo_name: str, version: int) -> str:
        from huggingface_hub import HfApi  # importé ici : les tests n'en ont pas besoin

        api = HfApi(token=token)
        repo_id = f"{owner}/{repo_name}{suffix}"
        api.create_repo(repo_id, repo_type="dataset", private=True, exist_ok=True)
        api.upload_folder(
            repo_id=repo_id,
            repo_type="dataset",
            folder_path=folder,
            commit_message=f"Version v{version:03d}",
            # Les audios d'une voix retirée ne doivent pas rester dans la dernière version.
            # (`train/` et `test/` : leur place dans les tout premiers exports.)
            delete_patterns=[
                *(f"{name}/**" for name in (READY, TO_FIX, REPEATED, *PARTITIONS)), "metadata.*",
                dictionnaire.FILE,
            ],
        )
        api.create_tag(repo_id, repo_type="dataset", tag=f"v{version:03d}", exist_ok=True)
        return f"{repo_id}@v{version:03d}"

    return publish


def run(db: Rpc, audio: Store, exports: Store, publish: Publisher | None, worker_id: str) -> dict[str, int]:
    """Traite les exports en attente, un par un."""
    stats = {"exports": 0, "echecs": 0}
    while True:
        jobs = db.rpc("worker_claim_jobs", {
            "p_worker": worker_id, "p_kinds": ["exporter"], "p_limit": 1, "p_lock_minutes": 180,
        })
        if not jobs:
            return stats
        job = jobs[0]
        export_id = job["payload"]["export_id"]
        workdir = Path(tempfile.mkdtemp(prefix="murya-export-"))
        try:
            data = db.rpc("worker_export_start", {"p_export_id": export_id})
            if data is not None:
                result, location, hf_repo = build_export(data, audio, exports, workdir, publish)
                db.rpc("worker_export_done", {
                    "p_export_id": export_id, "p_stats": result, "p_location": location,
                    "p_hf_repo": hf_repo,
                })
            db.rpc("worker_job_done", {"p_job_id": job["id"]})
            stats["exports"] += 1
        except Exception as error:  # noqa: BLE001 — l'échec est noté, l'admin relance
            message = f"{type(error).__name__}: {error}"
            db.rpc("worker_export_failed", {"p_export_id": export_id, "p_error": message})
            db.rpc("worker_job_failed", {"p_job_id": job["id"], "p_error": message})
            stats["echecs"] += 1
        finally:
            shutil.rmtree(workdir, ignore_errors=True)


def main() -> None:
    import os

    from .services import Supabase, env
    from .stores import S3Store

    db = Supabase(env("SUPABASE_URL"), env("SUPABASE_SECRET_KEY"))
    account = env("R2_ACCOUNT_ID")
    audio = S3Store.r2(account, env("R2_BUCKET_AUDIO"), env("R2_ACCESS_KEY_ID"), env("R2_SECRET_ACCESS_KEY"))
    exports = S3Store.r2(
        account, env("EXPORT_R2_BUCKET"), env("EXPORT_R2_ACCESS_KEY_ID"), env("EXPORT_R2_SECRET_ACCESS_KEY")
    )
    token, owner = os.environ.get("HF_TOKEN", "").strip(), os.environ.get("HF_OWNER", "").strip()
    suffix = os.environ.get("HF_REPO_SUFFIX", "").strip()
    publish = hugging_face_publisher(token, owner, suffix) if token and owner else None
    if publish is None:
        print("Hugging Face non configuré (HF_TOKEN, HF_OWNER) : export rangé dans R2 seulement.")
    worker_id = f"{socket.gethostname()}-{int(time.time())}"
    stats = run(db, audio, exports, publish, worker_id)
    print(f"Exports : {stats['exports']} construit(s), {stats['echecs']} échec(s).")


if __name__ == "__main__":
    main()
