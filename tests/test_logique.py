"""Tests des fonctions pures : texte, liste de courses, tirage au sort."""

import datetime as dt
import random
import unittest

from popote import courses, planning
from popote.texte import analyser_ligne, cle_ingredient, cle_souple, lire_quantite, nombre_fr


class TestTexte(unittest.TestCase):
    def test_quantites(self):
        self.assertEqual(lire_quantite("1,5"), 1.5)
        self.assertEqual(lire_quantite("1/2"), 0.5)
        self.assertEqual(lire_quantite("1 1/2"), 1.5)
        self.assertEqual(lire_quantite("½"), 0.5)
        self.assertEqual(lire_quantite("2-3"), 3)
        self.assertEqual(lire_quantite("2 à 3"), 3)
        self.assertIsNone(lire_quantite(""))
        self.assertIsNone(lire_quantite(None))
        with self.assertRaises(ValueError):
            lire_quantite("beaucoup")
        with self.assertRaises(ValueError):
            lire_quantite(-1)

    def test_nombres(self):
        self.assertEqual(nombre_fr(1.5), "1,5")
        self.assertEqual(nombre_fr(2.0), "2")
        self.assertEqual(nombre_fr(0.25), "0,25")

    def test_cle_ingredient(self):
        self.assertEqual(cle_ingredient("Tomates"), cle_ingredient("tomate"))
        self.assertEqual(cle_ingredient("Œufs"), cle_ingredient("oeuf"))
        self.assertEqual(cle_ingredient("Choux-fleurs"), cle_ingredient("chou-fleur"))
        self.assertNotEqual(cle_ingredient("pâte"), cle_ingredient("pâté"))
        self.assertEqual(cle_souple("creme fraiche"), cle_souple("Crème fraîche"))

    def test_analyser_ligne(self):
        cas = {
            "200 g de farine": (200, "g", "Farine", ""),
            "200g farine": (200, "g", "Farine", ""),
            "2 gousses d'ail, hachées": (2, "gousse", "Ail", "hachées"),
            "1 c. à soupe d'huile d'olive": (1, "c. à soupe", "Huile d'olive", ""),
            "3 cuillères à café de sucre": (3, "c. à café", "Sucre", ""),
            "1 1/2 l de lait": (1.5, "l", "Lait", ""),
            "2 dl de crème": (20, "cl", "Crème", ""),
            "Une pincée de sel": (1, "pincée", "Sel", ""),
            "1 gros oignon": (1, "", "Oignon", "gros"),
            "1 kg de pommes de terre (type Charlotte)": (1, "kg", "Pommes de terre", "type Charlotte"),
        }
        for ligne, attendu in cas.items():
            with self.subTest(ligne=ligne):
                (resultat,) = analyser_ligne(ligne)
                self.assertEqual(
                    (resultat["quantite"], resultat["unite"], resultat["nom"], resultat["precision"]), attendu
                )
        noms = [r["nom"] for r in analyser_ligne("Sel, poivre")]
        self.assertEqual(noms, ["Sel", "Poivre"])
        self.assertEqual(analyser_ligne("Pour la pâte :"), [])


def ligne(iid, nom, quantite, unite, facteur=1.0, recette="R", rayon="Légumes"):
    return {"ingredient_id": iid, "nom": nom, "rayon": rayon, "placard": False, "recherche": "",
            "quantite": quantite, "unite": unite, "facteur": facteur, "recette": recette, "mois": []}


class TestCourses(unittest.TestCase):
    def test_masses_et_volumes_additionnes(self):
        articles = courses.agreger([
            ligne(1, "Farine", 250, "g"), ligne(1, "Farine", 1, "kg", recette="S"),
            ligne(2, "Lait", 50, "cl"), ligne(2, "Lait", 1, "l", recette="S"),
        ], ["Légumes"])
        par_nom = {a["nom"]: a for a in articles}
        self.assertEqual(par_nom["Farine"]["quantite"], "1,25 kg")
        self.assertEqual(par_nom["Lait"]["quantite"], "1,5 l")
        self.assertEqual(par_nom["Farine"]["recettes"], ["R", "S"])

    def test_unites_differentes_et_arrondis(self):
        (tomate,) = courses.agreger([
            ligne(1, "Tomate", 400, "g", facteur=0.5), ligne(1, "Tomate", 3, "", facteur=0.5),
        ], [])
        # 1,5 tomate s'achète 2 tomates ; 200 g restent 200 g.
        self.assertEqual(tomate["quantite"], "200 g + 2")
        (huile,) = courses.agreger([ligne(1, "Huile", 1, "c. à soupe", facteur=0.75)], [])
        self.assertEqual(huile["quantite"], "1 c. à soupe")
        (ail,) = courses.agreger([ligne(1, "Ail", 3, "gousse")], [])
        self.assertEqual(ail["quantite"], "3 gousses")

    def test_sans_quantite(self):
        (sel,) = courses.agreger([ligne(1, "Sel", None, "")], [])
        self.assertEqual(sel["quantite"], "")

    def test_tri_par_rayon(self):
        articles = courses.agreger([
            ligne(1, "Beurre", 10, "g", rayon="Crèmerie & œufs"), ligne(2, "Poireau", 1, "", rayon="Légumes"),
        ], ["Légumes", "Crèmerie & œufs"])
        self.assertEqual([a["nom"] for a in articles], ["Poireau", "Beurre"])


def recette(rid, types=(), mois=None, frequence="normal", categorie="Plat principal", produits=()):
    ingredients = [{"ingredient_id": 1000 + rid, "nom": f"ing{rid}", "mois": list(mois or []),
                    "quantite": 1, "unite": ""}]
    ingredients += [{"ingredient_id": p, "nom": f"produit{p}", "mois": [], "quantite": 1, "unite": ""} for p in produits]
    return {"id": rid, "nom": f"Recette {rid}", "categorie": categorie, "frequence": frequence,
            "temps_preparation": 10, "temps_cuisson": 10,
            "types": [{"id": t, "nom": f"type{t}"} for t in types], "ingredients": ingredients}


def semaine(lundi=dt.date(2026, 11, 30), recettes=None, fixes=()):
    recettes = recettes or {}
    return [{"date": lundi + dt.timedelta(days=i), "actif": True, "fixe": i in fixes,
             "recette": recettes.get(i)} for i in range(7)]


REGLAGES = {"categories_tirage": ["Plat principal"], "saison": "prefere", "objectifs": [],
            "delai_repetition": 3, "varier_types": True}


class TestTirage(unittest.TestCase):
    def test_pas_de_doublon(self):
        recettes = [recette(i) for i in range(10)]
        for graine in range(50):
            choix, _ = planning.tirer(semaine(), recettes, {}, REGLAGES, rng=random.Random(graine))
            ids = [r["id"] for r in choix.values()]
            self.assertEqual(len(ids), len(set(ids)))

    def test_repetition_signalee_si_pas_assez(self):
        choix, avertissements = planning.tirer(semaine(), [recette(1), recette(2)], {}, REGLAGES, rng=random.Random(1))
        self.assertEqual(len(choix), 7)
        self.assertTrue(any("plusieurs fois" in a for a in avertissements))

    def test_bloquees_et_categories(self):
        recettes = [recette(1, frequence="jamais"), recette(2, categorie="Dessert"), recette(3)]
        choix, _ = planning.tirer(semaine(), recettes, {}, REGLAGES, rng=random.Random(1))
        self.assertEqual({r["id"] for r in choix.values()}, {3})

    def test_saison_prefere_et_strict(self):
        hiver, ete = recette(1, mois=[11, 12, 1]), recette(2, mois=[6, 7, 8])
        autres = [recette(i, mois=[6, 7]) for i in range(3, 10)]
        choix, _ = planning.tirer(semaine(), [hiver, ete] + autres, {}, REGLAGES, rng=random.Random(3))
        self.assertIn(hiver["id"], [r["id"] for r in choix.values()])
        strict = dict(REGLAGES, saison="strict")
        choix, avertissements = planning.tirer(semaine(), [hiver, ete], {}, strict, rng=random.Random(3))
        self.assertTrue(all(r is None or r["id"] == hiver["id"] for r in choix.values()))
        self.assertTrue(any("restent vides" in a or "plusieurs fois" in a for a in avertissements))

    def test_epinglee_gardee_par_tout_relancer(self):
        recettes = [recette(i) for i in range(10)]
        jours = semaine(recettes={1: recettes[0]}, fixes={1})
        choix, _ = planning.tirer(jours, recettes, {}, REGLAGES, mode="tout", rng=random.Random(2))
        self.assertNotIn(jours[1]["date"], choix)
        self.assertNotIn(recettes[0]["id"], [r["id"] for r in choix.values()])

    def test_un_seul_jour(self):
        recettes = [recette(i) for i in range(5)]
        jours = semaine(recettes={i: recettes[i] for i in range(5)})
        cible = jours[2]["date"]
        choix, _ = planning.tirer(jours, recettes, {}, REGLAGES, mode="jour", jour_cible=cible, rng=random.Random(4))
        self.assertEqual(list(choix), [cible])
        self.assertNotEqual(choix[cible]["id"], recettes[2]["id"])

    def test_objectifs_min_et_max(self):
        poisson = [recette(i, types=[1]) for i in range(1, 4)]
        viande = [recette(i, types=[2]) for i in range(10, 20)]
        objectifs = [{"type_id": 1, "min": 2, "max": None}, {"type_id": 2, "min": None, "max": 3}]
        reglages = dict(REGLAGES, objectifs=objectifs)
        for graine in range(30):
            choix, _ = planning.tirer(semaine(), poisson + viande + [recette(30), recette(31)], {}, reglages,
                                      rng=random.Random(graine))
            types = [t["id"] for r in choix.values() for t in r["types"]]
            self.assertGreaterEqual(types.count(1), 2)
            self.assertLessEqual(types.count(2), 3)

    def test_produits_a_cuisiner(self):
        recettes = [recette(i) for i in range(20)] + [recette(50, produits=[7])]
        for graine in range(20):
            choix, _ = planning.tirer(semaine(), recettes, {"produits": [7]}, REGLAGES, rng=random.Random(graine))
            self.assertIn(50, [r["id"] for r in choix.values()])

    def test_recence(self):
        self.assertEqual(planning.facteur_recence(None, 21), 1.0)
        self.assertEqual(planning.facteur_recence(30, 21), 1.0)
        self.assertLess(planning.facteur_recence(3, 21), 0.05)
        self.assertLess(planning.facteur_recence(7, 21), planning.facteur_recence(14, 21))
        recente, autre = recette(1), recette(2)
        compte = sum(
            planning.choisir([recente, autre], [], recences={1: 2}, delai_jours=21, rng=random.Random(g))[0]["id"] == 1
            for g in range(400)
        )
        self.assertLess(compte, 30)

    def test_mois_ideaux(self):
        r = recette(1, mois=[9, 10, 11, 12])
        r["ingredients"].append({"ingredient_id": 9, "nom": "x", "mois": [10, 11, 12, 1], "quantite": 1, "unite": ""})
        self.assertEqual(planning.mois_ideaux(r), [10, 11, 12])
        self.assertIsNone(planning.mois_ideaux(recette(2)))


if __name__ == "__main__":
    unittest.main()
