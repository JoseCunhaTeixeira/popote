"""Tests avec une vraie base SQLite et un vrai dossier de recettes (temporaires)."""

import datetime as dt
import json
import shutil
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from popote import db, depot, fichiers
from popote.serveur import Gestionnaire, Serveur

EXEMPLE = {
    "nom": "Velouté de poireaux",
    "types": ["Soupe", "Végétarien"],
    "portions": 4,
    "ingredients": ["3 poireaux", "2 pommes de terre", "20 cl de crème fraîche", "Sel, poivre"],
    "etapes": ["Cuire.", "Mixer."],
}


class Base(unittest.TestCase):
    def setUp(self):
        self.dossier = Path(tempfile.mkdtemp(prefix="popote-test-"))
        self.recettes = self.dossier / "recettes"
        self.recettes.mkdir()
        (self.recettes / "veloute.json").write_text(json.dumps(EXEMPLE, ensure_ascii=False), encoding="utf-8")
        self.chemin = str(self.dossier / "popote.db")
        self.bilan = db.initialiser(self.chemin, str(self.recettes))
        self.conn = db.connecter(self.chemin)

    def tearDown(self):
        self.conn.close()
        fichiers.configurer(None)
        shutil.rmtree(self.dossier, ignore_errors=True)

    def id_recette(self, nom):
        return self.conn.execute("SELECT id FROM recettes WHERE nom = ?", (nom,)).fetchone()[0]


class TestFichiers(Base):
    def test_import_au_demarrage(self):
        self.assertEqual(self.bilan["ajoutees"], ["veloute.json"])
        r = depot.recette(self.conn, self.id_recette("Velouté de poireaux"))
        noms = [i["nom"] for i in r["ingredients"]]
        self.assertEqual(noms, ["Poireau", "Pomme de terre", "Crème fraîche", "Sel", "Poivre"])
        self.assertEqual(r["ingredients"][0]["rayon"], "Légumes")
        self.assertEqual(r["ingredients"][2]["quantite"], 20)

    def test_fichier_modifie_puis_invalide(self):
        chemin = self.recettes / "veloute.json"
        donnees = dict(EXEMPLE, portions=6)
        chemin.write_text(json.dumps(donnees), encoding="utf-8")
        bilan = depot.synchroniser_fichiers(self.conn)
        self.conn.valider()
        self.assertEqual(bilan["modifiees"], ["veloute.json"])
        self.assertEqual(depot.recette(self.conn, self.id_recette("Velouté de poireaux"))["portions"], 6)
        (self.recettes / "casse.json").write_text('{"nom": "X", "categorie": "Plat"', encoding="utf-8")
        bilan = depot.synchroniser_fichiers(self.conn)
        self.assertEqual([e["fichier"] for e in bilan["erreurs"]], ["casse.json"])

    def test_modification_dans_l_application_et_suppression(self):
        rid = self.id_recette("Velouté de poireaux")
        r = depot.recette(self.conn, rid)
        donnees = {
            "nom": "Velouté de poireaux et pommes de terre", "categorie": r["categorie"], "portions": 4,
            "types": [t["id"] for t in r["types"]], "etapes": r["etapes"],
            "ingredients": [{"nom": i["nom"], "quantite": i["quantite"], "unite": i["unite"]} for i in r["ingredients"]],
        }
        depot.enregistrer_recette(self.conn, donnees, recette_id=rid)
        self.conn.valider()
        nouveau = self.recettes / "veloute-de-poireaux-et-pommes-de-terre.json"
        self.assertTrue(nouveau.exists())
        self.assertFalse((self.recettes / "veloute.json").exists())
        self.assertEqual(json.loads(nouveau.read_text(encoding="utf-8"))["nom"], donnees["nom"])

        depot.supprimer_recette(self.conn, rid)
        self.conn.valider()
        self.assertFalse(nouveau.exists())
        self.assertEqual(len(list((self.recettes / "corbeille").iterdir())), 1)
        bilan = depot.synchroniser_fichiers(self.conn)
        self.assertEqual(bilan["ajoutees"], [])

    def test_annulation_n_ecrit_rien(self):
        depot.enregistrer_recette(self.conn, {"nom": "Brouillon"})
        self.conn.annuler()
        self.assertFalse((self.recettes / "brouillon.json").exists())


class TestPlanningEtCourses(Base):
    def test_semaine_courses_et_historique(self):
        rid = self.id_recette("Velouté de poireaux")
        lundi = dt.date(2026, 11, 30)
        depot.modifier_jour(self.conn, lundi.isoformat(), {"recette_id": rid, "personnes": 2, "fixe": True})
        liste = depot.liste_courses(self.conn, lundi)
        articles = {a["nom"]: a for r in liste["rayons"] for a in r["articles"]}
        self.assertEqual(articles["Poireau"]["quantite"], "2")  # 3 × 2/4 = 1,5 → 2
        self.assertEqual(articles["Crème fraîche"]["quantite"], "10 cl")
        placard = [a["nom"] for a in liste["placard"]]
        self.assertEqual(placard, ["Poivre", "Sel"])

        depot.modifier_etat(self.conn, lundi.isoformat(), articles["Poireau"]["cle"], "2", coche=True)
        liste = depot.liste_courses(self.conn, lundi)
        self.assertTrue(next(a for r in liste["rayons"] for a in r["articles"] if a["nom"] == "Poireau")["coche"])
        # La quantité change (4 personnes) : la case se décoche.
        depot.modifier_jour(self.conn, lundi.isoformat(), {"personnes": 4})
        liste = depot.liste_courses(self.conn, lundi)
        self.assertFalse(next(a for r in liste["rayons"] for a in r["articles"] if a["nom"] == "Poireau")["coche"])

        historique = depot.historique(self.conn)
        self.assertEqual(historique["semaines"][0]["repas"][0]["nom"], "Velouté de poireaux")

    def test_premier_jour_de_la_semaine(self):
        depot.modifier_reglages(self.conn, {"premier_jour": 5})
        jours = depot.semaine(self.conn, dt.date(2026, 12, 2))
        self.assertEqual(jours[0]["date"], dt.date(2026, 11, 28))  # un samedi
        self.assertEqual(jours[0]["date"].weekday(), 5)

    def test_validation(self):
        with self.assertRaises(depot.ErreurDonnees):
            depot.enregistrer_recette(self.conn, {"nom": "X", "ingredients": [{"nom": "Farine", "quantite": "beaucoup"}]})
        with self.assertRaises(depot.ErreurDonnees):
            depot.modifier_reglages(self.conn, {"personnes": 0})
        with self.assertRaises(depot.ErreurDonnees):
            depot.modifier_reglages(self.conn, {"objectifs": [{"type_id": 1}]})


class TestServeur(Base):
    def setUp(self):
        super().setUp()
        Gestionnaire.chemin_db = self.chemin
        Gestionnaire.journal = False
        self.serveur = Serveur(("127.0.0.1", 0), Gestionnaire)
        self.url = f"http://127.0.0.1:{self.serveur.server_address[1]}"
        threading.Thread(target=self.serveur.serve_forever, daemon=True).start()

    def tearDown(self):
        self.serveur.shutdown()
        self.serveur.server_close()
        super().tearDown()

    def appel(self, methode, chemin, corps=None, entetes=None):
        donnees = None if corps is None else json.dumps(corps).encode("utf-8")
        requete = urllib.request.Request(self.url + chemin, data=donnees, method=methode,
                                         headers={"Content-Type": "application/json", **(entetes or {})})
        try:
            with urllib.request.urlopen(requete, timeout=5) as reponse:
                contenu = reponse.read()
                return reponse.status, json.loads(contenu) if contenu and reponse.headers.get_content_type() == "application/json" else contenu
        except urllib.error.HTTPError as erreur:
            with erreur:
                return erreur.code, json.loads(erreur.read() or b"{}")

    def test_api(self):
        self.assertEqual(self.appel("GET", "/api/sante")[0], 200)
        statut, meta = self.appel("GET", "/api/meta")
        self.assertEqual(statut, 200)
        self.assertIn("Fruits", meta["rayons"])
        statut, cree = self.appel("POST", "/api/recettes", {"nom": "Omelette", "ingredients": [{"nom": "Œuf", "quantite": "3"}]})
        self.assertEqual(statut, 201)
        self.assertTrue((self.recettes / "omelette.json").exists())
        statut, erreur = self.appel("POST", "/api/recettes", {"nom": ""})
        self.assertEqual(statut, 400)
        self.assertIn("obligatoire", erreur["erreur"])
        statut, tirage = self.appel("POST", "/api/planning/tirage", {"semaine": "2026-11-30", "mode": "completer"})
        self.assertEqual(statut, 200)
        self.assertEqual(len(tirage["jours"]), 7)

    def test_protections(self):
        statut, _ = self.appel("POST", "/api/types", {"nom": "Test"}, {"Sec-Fetch-Site": "cross-site"})
        self.assertEqual(statut, 403)
        statut, _ = self.appel("POST", "/api/types", {"nom": "Test"}, {"Content-Type": "text/plain"})
        self.assertEqual(statut, 415)
        statut, _ = self.appel("GET", "/../popote.db")
        self.assertEqual(statut, 404)
        statut, _ = self.appel("GET", "/%2e%2e/%2e%2e/etc/passwd")
        self.assertEqual(statut, 404)

    def test_fichiers_statiques(self):
        with urllib.request.urlopen(self.url + "/", timeout=5) as reponse:
            self.assertEqual(reponse.headers.get_content_type(), "text/html")
            self.assertIn("default-src 'self'", reponse.headers["Content-Security-Policy"])
            etag = reponse.headers["ETag"]
        requete = urllib.request.Request(self.url + "/", headers={"If-None-Match": etag})
        with self.assertRaises(urllib.error.HTTPError) as contexte:
            urllib.request.urlopen(requete, timeout=5)
        self.assertEqual(contexte.exception.code, 304)
        contexte.exception.close()


if __name__ == "__main__":
    unittest.main()
