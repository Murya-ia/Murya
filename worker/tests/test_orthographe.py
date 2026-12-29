"""Règles d'écriture : mêmes exemples que packages/commun/src/orthography.test.ts."""

import json
import re

import pytest

from murya_worker.orthographe import RULES_FILE, correct, load_rules

CASES = json.loads(RULES_FILE.with_name("orthographe.cas.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("case", CASES, ids=[f"{c['cas']} : {c['texte'].strip()}" for c in CASES])
def test_exemples_communs_avec_l_espace_equipe(case):
    result = correct(case["texte"], case["langue"], case.get("decisions", ()), case.get("francais"))
    assert result.texte == case["attendu"]
    assert result.a_verifier == case.get("a_verifier", [])
    if "francais_reconnus" in case:
        assert result.francais == case["francais_reconnus"]
    # Corriger deux fois ne change plus rien.
    again = correct(case["attendu"], case["langue"], case.get("decisions", ()), case.get("francais"))
    assert again.texte == case["attendu"]


def test_dit_quelles_regles_ont_servi():
    assert correct("Ay ga koy.").regles == []
    assert correct("Tchino kang.").regles == ["c", "ŋ"]
    decisions = [{"chosen_spelling": "lokkol", "rejected_variants": ["lekkol"]}]
    assert correct("lekkol", "dje", decisions).regles == ["mots décidés par l'équipe"]
    assert correct("Lokkol", "dje", decisions).regles == []


def test_chaque_regle_a_un_exemple_qu_elle_corrige():
    for rules in load_rules()["langues"].values():
        for rule in rules["regles"]:
            assert rule["on_ecrit"] in correct_words(rule["exemple"], rules), rule["exemple"]


def correct_words(example: str, rules: dict) -> list[str]:
    language = next(code for code, r in load_rules()["langues"].items() if r is rules)
    return correct(re.sub("^", "a ", example), language).regles
