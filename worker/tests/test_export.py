"""Tests des exports : fichiers produits, parties, textes et volume arrangés, tableau Excel, fiche
de version, compte rendu à la base. (Les phrases d'exemple sont inventées.)"""

import csv
import io
import json
import zipfile
from pathlib import Path
from typing import Any

import numpy as np
from openpyxl import load_workbook

from murya_worker.arranger import arrange_text, louder, word_changes
from murya_worker.checks import read_wav
from murya_worker.export import build_export, run
from murya_worker.stores import DirStore
from tests.test_checks import make_wav


def audio(voice: str, phrase: str, partition: str, text: str = "Ay ga koy habu.") -> dict[str, Any]:
    return {
        "cle": f"dje/varie/{voice}/dje_{voice}_{phrase}_1.wav", "texte": text, "phrase": phrase,
        "prise": 1, "voix": voice, "sexe": "femme", "age": "26-40", "region": "Niamey",
        "langue_maternelle": "zarma", "duree_ms": 2000, "partition": partition,
    }


def job(audios: list[dict[str, Any]], version: int = 1, previous: dict[str, Any] | None = None) -> dict[str, Any]:
    return {
        "id": 7, "langue": "dje", "type": "varie", "version": version,
        "date": "2026-11-03T10:00:00Z", "precedent": previous, "retraits_depuis": [], "audios": audios,
    }


def stores(tmp_path: Path, audios: list[dict[str, Any]]) -> tuple[DirStore, DirStore]:
    source = DirStore(tmp_path / "audio")
    for item in audios:
        source.put(item["cle"], make_wav(np.zeros(32000)))  # 2 s à 16 kHz
    return source, DirStore(tmp_path / "exports")


def test_construit_les_fichiers_les_parties_et_l_archive(tmp_path: Path) -> None:
    audios = [
        audio("V001", "S0001", "train"),
        audio("V001", "S0002", "train", text="Dayo ga mooru."),
        audio("V002", "S0001", "test"),
    ]
    source, exports = stores(tmp_path, audios)
    published: list[tuple[str, int]] = []

    def publish(folder: Path, repo: str, version: int) -> str:
        assert (folder / "pret" / "train" / "metadata.jsonl").exists()
        published.append((repo, version))
        return f"murya/{repo}@v{version:03d}"

    stats, location, hf_repo = build_export(job(audios), source, exports, tmp_path / "travail", publish)

    assert location == "dje/varie/v001"
    assert hf_repo == "murya/murya-dje-varie@v001"
    assert published == [("murya-dje-varie", 1)]
    assert sorted(exports.list()) == [
        "dje/varie/v001/README.md", "dje/varie/v001/archive.zip",
        "dje/varie/v001/metadata.csv", "dje/varie/v001/metadata.jsonl",
        "dje/varie/v001/phrases.xlsx",
    ]
    assert stats["fichiers"] == [
        "README.md", "metadata.csv", "metadata.jsonl", "phrases.xlsx", "archive.zip",
    ]
    assert stats["audios"] == 3 and stats["voix"] == 2
    assert stats["train"] == {"audios": 2, "heures": 0.0011, "voix": 1}
    assert stats["test"]["voix"] == 1
    assert stats["voix_liste"] == ["V001", "V002"] and stats["voix_examen"] == ["V002"]
    assert stats["differences"] is None

    rows = list(csv.DictReader(exports.get("dje/varie/v001/metadata.csv").decode().splitlines()))
    assert [r["file_name"] for r in rows] == [
        "pret/train/V001_S0001_1.wav", "pret/train/V001_S0002_1.wav", "pret/test/V002_S0001_1.wav",
    ]
    assert rows[1]["texte"] == "Dayo ga mooru." and rows[0]["duree_s"] == "2.0"
    lines = exports.get("dje/varie/v001/metadata.jsonl").decode().splitlines()
    assert json.loads(lines[2])["partition"] == "test"
    assert json.loads(lines[2])["mode"] == "lecture"

    with zipfile.ZipFile(tmp_path / "exports" / "dje/varie/v001/archive.zip") as archive:
        names = set(archive.namelist())
        assert names == {
            "README.md", "phrases.xlsx", "metadata.csv", "metadata.jsonl",
            "pret/train/metadata.jsonl", "pret/test/metadata.jsonl", *(r["file_name"] for r in rows),
        }
        [test_row] = archive.read("pret/test/metadata.jsonl").decode().splitlines()
        assert json.loads(test_row)["file_name"] == "V002_S0001_1.wav"  # chemin relatif à la partie
    readme = exports.get("dje/varie/v001/README.md").decode()
    assert "split: test" in readme and "Première version." in readme


def test_sans_voix_examen_tout_sert_a_apprendre(tmp_path: Path) -> None:
    audios = [audio("V001", "0001", "train")]
    source, exports = stores(tmp_path, audios)
    data = {**job(audios), "nom_langue": "Zarma"}
    build_export(data, source, exports, tmp_path / "travail")
    with zipfile.ZipFile(tmp_path / "exports" / "dje/varie/v001/archive.zip") as archive:
        assert not [name for name in archive.namelist() if name.startswith("pret/test")]
        # Un numéro de phrase reste un texte : « 0001 », jamais 1.
        assert json.loads(archive.read("pret/train/metadata.jsonl"))["id_phrase"] == "0001"
    readme = exports.get("dje/varie/v001/README.md").decode()
    assert "# Murya — Zarma, voix variées, version 001" in readme
    assert "split: train" in readme and "split: test" not in readme
    assert "Pas de partie `test`" in readme


def test_arrange_les_textes_et_garde_ceux_de_l_equipe(tmp_path: Path) -> None:
    audios = [
        {**audio("V001", "0001", "train", "ay ga koy  habou\r\nra"), "francais": "Je vais au marché.",
         "mode": "traduction_orale", "essai": True},
        {**audio("V001", "0002", "train", "kaéro wo ga boori"), "francais": "Cette machine est belle."},
    ]
    source, exports = stores(tmp_path, audios)
    data = job(audios)
    data["mots_decides"] = [{"word": "boori", "chosen_spelling": "bori", "rejected_variants": []}]
    stats, _, _ = build_export(data, source, exports, tmp_path / "travail")

    first = json.loads(exports.get("dje/varie/v001/metadata.jsonl"))
    with zipfile.ZipFile(tmp_path / "exports" / "dje/varie/v001/archive.zip") as archive:
        second = json.loads(archive.read("a_corriger/metadata.jsonl"))
    assert first["texte"] == "Ay ga koy habu ra."
    assert first["texte_equipe"] == "ay ga koy  habou\r\nra"
    assert (first["francais"], first["mode"], first["essai"]) == ("Je vais au marché.", "traduction_orale", "oui")
    assert first["a_verifier"] == ""
    assert second["texte"] == "Kaéro wo ga bori."  # mot décidé par l'équipe
    assert second["a_verifier"] == "mots à vérifier : kaéro"
    assert second["essai"] == "non"
    assert stats["textes"] == {"arranges": 2, "a_verifier": 1} and stats["essais"] == 1
    assert "2 texte(s) sur 2" in exports.get("dje/varie/v001/README.md").decode()


def test_un_texte_melange_est_pret_et_garde_ses_mots_francais(tmp_path: Path) -> None:
    """Le mélange zarma-français est normal : rien n'est remplacé, rien n'est mis de côté."""
    audios = [
        audio("V001", "0001", "train", "ay voisin kaa, fenêtre di do"),
        {**audio("V001", "0002", "train", "voisino téléphone wo kang"), "francais": "Le portable est tombé."},
        audio("V002", "0003", "test", "[fr]tour[/fr] wo no [rire] kang"),
        audio("V002", "0004", "test", "ay kaa [inaudible] ra habu"),
    ]
    source, exports = stores(tmp_path, audios)
    stats, _, _ = build_export(job(audios), source, exports, tmp_path / "travail")
    rows = [json.loads(line) for line in exports.get("dje/varie/v001/metadata.jsonl").decode().splitlines()]
    assert [(r["texte"], r["texte_balises"]) for r in rows] == [
        ("Ay voisin kaa, fenêtre di do", "Ay voisin kaa, fenêtre di do"),
        ("Voisino téléphone wo kaŋ.", "Voisino téléphone wo kaŋ."),
        ("Tour wo no kaŋ", "[fr]Tour[/fr] wo no [rire] kaŋ"),
    ]
    assert rows[2]["texte_equipe"] == "[fr]tour[/fr] wo no [rire] kang"
    assert (stats["pret"]["audios"], stats["a_corriger"]["audios"]) == (3, 1)  # l'inaudible, à part

    book = load_workbook(io.BytesIO(exports.get("dje/varie/v001/phrases.xlsx")))
    line = [row for row in book["Phrases"].iter_rows(values_only=True) if row[0] == "0003"][0]
    assert line[3] == "Tour wo no kaŋ" and line[6] == "[fr]Tour[/fr] wo no [rire] kaŋ"
    words = [row[:2] for row in book["Mots corrigés"].iter_rows(min_row=3, values_only=True)]
    assert words == [("kang", "kaŋ")]


def test_le_dictionnaire_de_l_equipe_est_dans_l_export(tmp_path: Path) -> None:
    audios = [
        audio("V001", "0001", "train", "zankey go kuizino ra, hari kulu si no"),
        audio("V002", "0002", "train", "cuisino ga boori, voisin kaa [fr]Voisin[/fr] do"),
    ]
    source, exports = stores(tmp_path, audios)
    data = job(audios)
    word = lambda spelling, note, *variants: {  # noqa: E731
        "word": spelling, "chosen_spelling": spelling, "rejected_variants": list(variants), "note": note,
    }
    data["mots_decides"] = [
        word("zankey", "En français : enfants · vu à Boukoki"),
        word("cuisino", "Mot français modifié : cuisine", "kwizino", "kuizino"),
        word("voisin", "Mot français"),
        word("hari kulu", None, "harikulu"),
        word("Ousmane", "Nom propre"),
    ]
    build_export(data, source, exports, tmp_path / "travail")
    with zipfile.ZipFile(tmp_path / "exports" / "dje/varie/v001/archive.zip") as archive:
        rows = list(csv.DictReader(archive.read("dictionnaire.csv").decode().splitlines()))
    assert [tuple(row.values()) for row in rows] == [
        ("cuisino", "cuisine", "mot français modifié", "kuizino, kwizino", "2", ""),
        ("hari kulu", "", "mot de la langue", "harikulu", "1", ""),
        ("Ousmane", "", "nom propre", "", "0", ""),
        ("voisin", "voisin", "mot français", "", "2", ""),
        ("zankey", "enfants", "mot de la langue", "", "1", "vu à Boukoki"),
    ]
    readme = exports.get("dje/varie/v001/README.md").decode()
    assert "`dictionnaire.csv` : le dictionnaire de l'équipe, 5 mot(s)" in readme
    book = load_workbook(io.BytesIO(exports.get("dje/varie/v001/phrases.xlsx")))
    lines = list(book["Dictionnaire"].iter_rows(min_row=3, values_only=True))
    assert lines[0] == ("cuisino", "cuisine", "mot français modifié", "kuizino, kwizino", 2, None)

    # La base pas encore à jour ne donne pas la note : le mot y est, sans rien inventer.
    data["mots_decides"] = [{"word": "habu", "chosen_spelling": "habu", "rejected_variants": ["habou"]}]
    build_export({**data, "version": 2}, source, exports, tmp_path / "travail2")
    with zipfile.ZipFile(tmp_path / "exports" / "dje/varie/v002/archive.zip") as archive:
        assert archive.read("dictionnaire.csv").decode().splitlines()[1] == "habu,,,habou,0,"


def test_reponse_libre_exportee_avec_sa_question(tmp_path: Path) -> None:
    audios = [{**audio("V001", "Q0001", "train", "ay koy habou ra"), "mode": "libre",
               "francais": None, "question": "Racontez votre journée."}]
    source, exports = stores(tmp_path, audios)
    build_export(job(audios), source, exports, tmp_path / "travail")
    row = json.loads(exports.get("dje/varie/v001/metadata.jsonl"))
    assert (row["mode"], row["francais"], row["question"]) == ("libre", "", "Racontez votre journée.")
    assert row["texte"] == "Ay koy habu ra"  # pas de français à suivre pour la ponctuation


def test_trie_ce_qui_est_pret_et_ce_qui_est_a_corriger(tmp_path: Path) -> None:
    essai = {"essai": True}
    audios = [
        *({**audio(f"V00{n}", "T0001", "train"), **essai} for n in range(1, 6)),
        {**audio("V006", "T0001", "test"), **essai},  # chaque partie a son compte
        audio("V001", "0001", "train", "Ay ga 3 habu."),
        audio("V006", "0001", "test", "Ay ga koy 12 habu."),
        audio("V001", "0002", "train"),
    ]
    source, exports = stores(tmp_path, audios)
    stats, _, _ = build_export(job(audios), source, exports, tmp_path / "travail")

    assert (stats["audios"], stats["voix"]) == (9, 6)
    assert {name: stats[name]["audios"] for name in ("pret", "a_corriger", "en_double", "train", "test")} == {
        "pret": 5, "a_corriger": 2, "en_double": 2, "train": 4, "test": 1,
    }
    rows = list(csv.DictReader(exports.get("dje/varie/v001/metadata.csv").decode().splitlines()))
    assert len(rows) == 5 and not any(row["a_verifier"] for row in rows)
    with zipfile.ZipFile(tmp_path / "exports" / "dje/varie/v001/archive.zip") as archive:
        wavs = [name for name in archive.namelist() if name.endswith(".wav")]
        fix = [json.loads(line) for line in archive.read("a_corriger/metadata.jsonl").decode().splitlines()]
    assert len(wavs) == 9 and not [name for name in wavs if name.startswith("arrivee")]
    assert [name for name in wavs if not name.startswith("pret/")] == [
        "a_corriger/V001_0001_1.wav", "a_corriger/V006_0001_1.wav",
        "en_double/V004_T0001_1.wav", "en_double/V005_T0001_1.wav",
    ]
    assert fix[0]["a_verifier"] == "chiffres à écrire en lettres : 3"
    assert (fix[1]["file_name"], fix[1]["partition"]) == ("V006_0001_1.wav", "test")
    readme = exports.get("dje/varie/v001/README.md").decode()
    assert "path: pret/train/**" in readme and "| `a_corriger` : un texte à corriger | 2 |" in readme


def test_tout_a_corriger_donne_une_fiche_lisible(tmp_path: Path) -> None:
    audios = [audio("V001", "0001", "train", "Ay ga 3 habu.")]
    source, exports = stores(tmp_path, audios)
    stats, _, _ = build_export(job(audios), source, exports, tmp_path / "travail")
    assert stats["pret"]["audios"] == 0
    # Sans audio prêt, aucune partie annoncée : Hugging Face refuserait une liste vide.
    assert "configs:" not in exports.get("dje/varie/v001/README.md").decode()


def test_signale_un_texte_qui_ne_va_pas_avec_son_audio() -> None:
    def checks(text: str, seconds: float, french: str = "") -> list[str]:
        return arrange_text(text, "dje", [], french, seconds)[1]

    assert checks("Ay ga koy habu.", 3) == []
    assert checks("Ay.", 5) == ["texte court pour la durée de l'audio"]
    assert checks("Ay ga koy habu ra sohõ. " * 4, 2)[-1] == "texte long pour la durée de l'audio"
    assert "c'est la phrase française" in checks("le puits est loin", 2, "Le puits est loin.")


def test_monte_le_volume_sans_toucher_a_l_original(tmp_path: Path) -> None:
    audios = [audio("V001", "0001", "train")]
    source, exports = stores(tmp_path, audios)
    wave = 0.02 * np.sin(np.linspace(0, 440 * 2 * np.pi, 16000))
    quiet = make_wav(wave)
    source.put(audios[0]["cle"], quiet)
    build_export(job(audios), source, exports, tmp_path / "travail")
    assert source.get(audios[0]["cle"]) == quiet
    with zipfile.ZipFile(tmp_path / "exports" / "dje/varie/v001/archive.zip") as archive:
        samples, info = read_wav(archive.read("pret/train/V001_0001_1.wav"))
    assert info == {"frequence": 16000, "canaux": 1, "bits": 16} and len(samples) == 16000
    assert abs(np.abs(samples).max() - 0.02 * 31.6) < 0.01  # +30 dB au plus

    # Déjà assez fort, ou silence complet : rendu tel quel.
    for data in (make_wav(wave * 44), make_wav(np.zeros(1600))):
        assert louder(data) == data
    peak = np.abs(read_wav(louder(make_wav(wave * 10)))[0]).max()
    assert abs(peak - 0.9) < 0.001


def test_retrouve_les_mots_changes() -> None:
    assert word_changes("Irma tchar, kang!", "ir ma car kaŋ") == [
        ("irma", "ir ma"), ("tchar", "car"), ("kang", "kaŋ"),
    ]
    assert word_changes("ay ga koy", "Ay ga koy.") == []
    assert word_changes("han fo no", "hanfo no") == []  # deux mots réunis : pas un mot changé


def test_ecrit_un_tableau_excel_lisible(tmp_path: Path) -> None:
    audios = [
        {**audio("V001", "0001", "train", "ay ga koy habou"), "francais": "Je vais au marché."},
        {**audio("V001", "0002", "train", "habou wo ga beeri."), "francais": "Ce marché est grand."},
        audio("V002", "0003", "train", "=1+1 kaéro"),
    ]
    audios[2]["francais"] = "Une machine."
    source, exports = stores(tmp_path, audios)
    build_export({**job(audios), "nom_langue": "Zarma"}, source, exports, tmp_path / "travail")
    book = load_workbook(io.BytesIO(exports.get("dje/varie/v001/phrases.xlsx")))
    assert book.sheetnames == ["Phrases", "À corriger", "Mots corrigés"]

    phrases = list(book["Phrases"].iter_rows(values_only=True))
    assert phrases[0][:6] == (
        "Phrase", "Voix", "Français", "Zarma", "À corriger", "Écrit par l'équipe",
    )
    assert phrases[1][:6] == (
        "0001", "V001", "Je vais au marché.", "Ay ga koy habu.", None, "ay ga koy habou",
    )
    assert phrases[3][5] == "=1+1 kaéro"  # un texte, jamais une formule
    assert book["Phrases"]["F4"].data_type == "s"

    flagged = list(book["À corriger"].iter_rows(min_row=3, values_only=True))
    assert [row[0] for row in flagged] == ["0003"]
    words = list(book["Mots corrigés"].iter_rows(min_row=3, values_only=True))
    assert words[0] == ("habou", "habu", 2)


def test_la_fiche_dit_ce_qui_a_change_depuis_la_version_precedente(tmp_path: Path) -> None:
    audios = [audio("V001", "S0001", "train"), audio("V003", "S0001", "train")]
    source, exports = stores(tmp_path, audios)
    previous = {"version": 1, "stats": {"voix_liste": ["V001", "V002"], "audios": 5, "heures": 1}}
    data = job(audios, version=2, previous=previous)
    data["retraits_depuis"] = ["V002"]

    stats, _, hf_repo = build_export(data, source, exports, tmp_path / "travail")

    assert hf_repo is None  # Hugging Face non configuré
    assert stats["differences"] == {
        "version": 1, "voix_ajoutees": ["V003"], "voix_absentes": ["V002"], "audios": -3, "heures": -0.9989,
    }
    readme = exports.get("dje/varie/v002/README.md").decode()
    assert "Voix ajoutées : V003" in readme
    assert "-3 audios, −1 h 00 min." in readme
    assert "retirées à leur demande depuis la version précédente** : V002" in readme


class FakeDb:
    def __init__(self, data: dict[str, Any] | None) -> None:
        self.jobs = [{"id": 1, "kind": "exporter", "payload": {"export_id": 7}, "attempts": 1}]
        self.data = data
        self.calls: list[tuple[str, dict[str, Any]]] = []

    def rpc(self, function: str, args: dict[str, Any]) -> Any:
        self.calls.append((function, args))
        if function == "worker_claim_jobs":
            jobs, self.jobs = self.jobs, []
            return jobs
        if function == "worker_export_start":
            return self.data
        return None

    def names(self) -> list[str]:
        return [name for name, _ in self.calls]


def test_rend_compte_a_la_base(tmp_path: Path) -> None:
    audios = [audio("V001", "S0001", "train")]
    source, exports = stores(tmp_path, audios)
    db = FakeDb(job(audios))
    assert run(db, source, exports, None, "essai") == {"exports": 1, "echecs": 0}
    assert db.names() == [
        "worker_claim_jobs", "worker_export_start", "worker_export_done", "worker_job_done", "worker_claim_jobs",
    ]
    done = dict(db.calls)["worker_export_done"]
    assert done["p_location"] == "dje/varie/v001" and done["p_stats"]["voix_liste"] == ["V001"]


def test_un_export_vide_echoue_avec_un_message_clair(tmp_path: Path) -> None:
    source, exports = stores(tmp_path, [])
    db = FakeDb(job([]))
    assert run(db, source, exports, None, "essai") == {"exports": 0, "echecs": 1}
    failed = dict(db.calls)["worker_export_failed"]
    assert failed["p_error"] == "RuntimeError: aucun audio validé à exporter"


def test_une_fiche_trafiquee_ne_met_pas_de_formule_dans_le_tableau(tmp_path: Path) -> None:
    tampered = audio("V001", "S0001", "train") | {
        "region": '=HYPERLINK("https://pirate.example")', "langue_maternelle": "@SUM(1+1)",
    }
    normal = audio("V002", "S0002", "train") | {"region": "autre_pays"}
    source, exports = stores(tmp_path, [tampered, normal])
    build_export(job([tampered, normal]), source, exports, tmp_path / "travail", None)

    rows = list(csv.DictReader(io.StringIO(exports.get("dje/varie/v001/metadata.csv").decode("utf-8-sig"))))
    assert {(r["region"], r["langue_maternelle"]) for r in rows} == {("", ""), ("autre_pays", "zarma")}
