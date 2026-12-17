"""Tests avec une vraie base SQLite et un vrai dossier de recettes (temporaires)."""

import datetime as dt
import json
import random
import shutil
import sqlite3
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

    def test_verrou_et_vider(self):
        rid = self.id_recette("Velouté de poireaux")
        lundi = dt.date(2026, 11, 30)
        depot.modifier_reglages(self.conn, {"personnes": 4})
        depot.modifier_jour(self.conn, "2026-12-01", {"recette_id": rid, "fixe": True})
        depot.modifier_jour(self.conn, "2026-12-03", {"personnes": 6})
        depot.modifier_jour(self.conn, "2026-12-05", {"actif": False})
        self.assertTrue(depot.verrouiller_semaine(self.conn, lundi, True)["verrouillee"])

        # Verrouillée : ni modification, ni tirage, ni vidage, ni reprise d'une autre semaine.
        for action in (
            lambda: depot.modifier_jour(self.conn, "2026-12-02", {"recette_id": rid}),
            lambda: depot.tirer_semaine(self.conn, lundi),
            lambda: depot.vider_semaine(self.conn, lundi),
            lambda: depot.copier_semaine(self.conn, "2026-11-23", "2026-11-30"),
            lambda: depot.echanger_jours(self.conn, "2026-12-01", "2026-12-02"),
        ):
            with self.assertRaises(depot.ErreurDonnees) as contexte:
                action()
            self.assertEqual(contexte.exception.statut, 409)
        # Les personnes par défaut sont figées : changer le réglage ne touche pas aux courses faites.
        depot.modifier_reglages(self.conn, {"personnes": 2})
        self.assertEqual(depot.semaine(self.conn, lundi)[1]["personnes_effectives"], 4)
        self.assertEqual(depot.semaine(self.conn, lundi + dt.timedelta(days=7))[1]["personnes_effectives"], 2)

        etat = depot.verrouiller_semaine(self.conn, lundi, False)
        self.assertFalse(etat["verrouillee"])
        self.assertEqual(etat["jours"][1]["personnes_effectives"], 2)
        etat = depot.vider_semaine(self.conn, lundi)
        self.assertEqual(etat["vides"], 1)
        self.assertTrue(all(j["recette"] is None for j in etat["jours"]))
        self.assertEqual(etat["jours"][3]["personnes"], 6)  # le nombre de personnes reste
        self.assertFalse(etat["jours"][5]["actif"])         # les jours sans repas aussi
        self.assertEqual(depot.historique(self.conn)["semaines"], [])

    def test_echanger_deux_jours(self):
        # Tout le contenu du jour change de jour : le plat, son épingle et le nombre de personnes.
        veloute = self.id_recette("Velouté de poireaux")
        omelette = depot.enregistrer_recette(self.conn, {"nom": "Omelette", "ingredients": [{"nom": "Œuf", "quantite": 3}]})
        depot.modifier_jour(self.conn, "2026-12-01", {"recette_id": veloute, "fixe": True, "personnes": 6})
        depot.modifier_jour(self.conn, "2026-12-02", {"recette_id": omelette})
        etat = depot.echanger_jours(self.conn, "2026-12-01", "2026-12-02")
        mardi, mercredi = etat["jours"][1], etat["jours"][2]
        self.assertEqual((mardi["recette"]["id"], mardi["fixe"], mardi["personnes"]), (omelette, False, None))
        self.assertEqual((mercredi["recette"]["id"], mercredi["fixe"], mercredi["personnes"]), (veloute, True, 6))

    def test_deplacer_un_plat_vers_un_jour_vide(self):
        # Le jour vide prend la place du plat, avec son propre nombre de personnes.
        veloute = self.id_recette("Velouté de poireaux")
        depot.modifier_jour(self.conn, "2026-12-01", {"recette_id": veloute, "fixe": True, "personnes": 6})
        depot.modifier_jour(self.conn, "2026-12-03", {"personnes": 3})
        etat = depot.echanger_jours(self.conn, "2026-12-01", "2026-12-03")
        mardi, jeudi = etat["jours"][1], etat["jours"][3]
        self.assertEqual((mardi["recette"], mardi["personnes"]), (None, 3))
        self.assertEqual((jeudi["recette"]["id"], jeudi["fixe"], jeudi["personnes"]), (veloute, True, 6))
        # L'historique ne garde pas le plat à son ancien jour.
        repas = depot.historique(self.conn)["semaines"][0]["repas"]
        self.assertEqual([(r["date"], r["personnes"]) for r in repas], [("2026-12-03", 6)])

    def test_echange_refuse(self):
        veloute = self.id_recette("Velouté de poireaux")
        depot.modifier_jour(self.conn, "2026-12-01", {"recette_id": veloute})
        depot.modifier_jour(self.conn, "2026-12-02", {"actif": False})
        # Pas de repas d'un côté ou de l'autre ; un jour de la semaine d'après.
        for jour, avec in (("2026-12-01", "2026-12-02"), ("2026-12-02", "2026-12-01"), ("2026-12-01", "2026-12-08")):
            with self.assertRaises(depot.ErreurDonnees):
                depot.echanger_jours(self.conn, jour, avec)
        self.assertEqual(depot.semaine(self.conn, dt.date(2026, 12, 1))[1]["recette"]["id"], veloute)

    def test_frise(self):
        rid = self.id_recette("Velouté de poireaux")
        depot.modifier_reglages(self.conn, {"jours": [0, 1, 2, 3, 4]})  # 5 repas par semaine
        depot.modifier_jour(self.conn, "2026-12-01", {"recette_id": rid})
        depot.modifier_jour(self.conn, "2026-12-05", {"actif": True})  # un samedi en plus
        depot.verrouiller_semaine(self.conn, dt.date(2026, 11, 30), True)
        frise = depot.frise(self.conn, dt.date(2026, 11, 25), 3)  # depuis la semaine du 23 novembre
        self.assertEqual([s["semaine"] for s in frise], ["2026-11-23", "2026-11-30", "2026-12-07"])
        self.assertEqual((frise[1]["repas"], frise[1]["choisis"], frise[1]["verrouillee"]), (6, 1, True))
        self.assertEqual((frise[2]["repas"], frise[2]["choisis"], frise[2]["verrouillee"]), (5, 0, False))

    def test_jamais_deux_semaines_de_suite(self):
        # Même sans délai pour les plats récents : seul le lundi est prévu, et le velouté
        # était au menu le dimanche d'avant.
        depot.modifier_reglages(self.conn, {"delai_repetition": 0, "jours": [0]})
        veloute = self.id_recette("Velouté de poireaux")
        omelette = depot.enregistrer_recette(self.conn, {"nom": "Omelette", "ingredients": [{"nom": "Œuf", "quantite": 3}]})
        depot.modifier_jour(self.conn, "2026-11-29", {"recette_id": veloute})
        for graine in range(20):
            resultat = depot.tirer_semaine(self.conn, dt.date(2026, 11, 30), mode="tout", rng=random.Random(graine))
            self.assertEqual(resultat["jours"][0]["recette"]["id"], omelette)

    @unittest.skipIf(sqlite3.sqlite_version_info < (3, 35, 0), "DROP COLUMN demande SQLite 3.35")
    def test_migration_retire_la_colonne_exemple(self):
        self.conn.execute("ALTER TABLE recettes ADD COLUMN exemple INTEGER NOT NULL DEFAULT 0")
        db.ecrire_meta(self.conn, "version_schema", 1)
        self.conn.valider()
        db.initialiser(self.chemin, str(self.recettes))
        colonnes = [ligne[1] for ligne in self.conn.execute("PRAGMA table_info(recettes)")]
        self.assertNotIn("exemple", colonnes)
        self.assertEqual(db.lire_meta(self.conn, "version_schema"), db.VERSION_SCHEMA)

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

        statut, verrou = self.appel("POST", "/api/planning/verrou", {"semaine": "2026-11-30", "verrouillee": True})
        self.assertEqual((statut, verrou["verrouillee"]), (200, True))
        statut, erreur = self.appel("POST", "/api/planning/vider", {"semaine": "2026-11-30"})
        self.assertEqual(statut, 409)
        self.assertIn("verrouillée", erreur["erreur"])
        self.appel("POST", "/api/planning/verrou", {"semaine": "2026-11-30", "verrouillee": False})
        statut, videe = self.appel("POST", "/api/planning/vider", {"semaine": "2026-11-30"})
        self.assertEqual(statut, 200)
        self.assertTrue(all(j["recette"] is None for j in videe["jours"]))
        statut, _ = self.appel("POST", "/api/planning/vider", {})
        self.assertEqual(statut, 400)
        self.appel("PUT", "/api/planning/2026-11-30", {"recette_id": cree["id"]})
        statut, echange = self.appel("POST", "/api/planning/echanger", {"jour": "2026-11-30", "avec": "2026-12-01"})
        self.assertEqual(statut, 200)
        self.assertEqual([j["recette"] and j["recette"]["id"] for j in echange["jours"][:2]], [None, cree["id"]])
        statut, frise = self.appel("GET", "/api/planning/frise?debut=2026-11-30&semaines=2")
        self.assertEqual((statut, [s["semaine"] for s in frise]), (200, ["2026-11-30", "2026-12-07"]))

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
