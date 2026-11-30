"""Base SQLite : schéma, connexion, initialisation."""

import json
import os
import sqlite3
import sys

from . import fichiers, referentiel
from .texte import cle_ingredient

VERSION_SCHEMA = 2

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (
    cle    TEXT PRIMARY KEY,
    valeur TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS types (
    id  INTEGER PRIMARY KEY,
    nom TEXT NOT NULL UNIQUE COLLATE NOCASE
);

CREATE TABLE IF NOT EXISTS ingredients (
    id        INTEGER PRIMARY KEY,
    nom       TEXT NOT NULL,
    cle       TEXT NOT NULL UNIQUE,
    rayon     TEXT NOT NULL DEFAULT 'Autres',
    mois      TEXT NOT NULL DEFAULT '',      -- « 9,10,11 » ; vide = pas de saison suivie
    placard   INTEGER NOT NULL DEFAULT 0,    -- toujours à la maison (sel, huile…)
    recherche TEXT NOT NULL DEFAULT ''       -- terme de recherche Auchan (vide = nom)
);

CREATE TABLE IF NOT EXISTS recettes (
    id                INTEGER PRIMARY KEY,
    nom               TEXT NOT NULL,
    categorie         TEXT NOT NULL DEFAULT 'Plat principal',
    description       TEXT NOT NULL DEFAULT '',
    portions          INTEGER NOT NULL DEFAULT 4 CHECK (portions > 0),
    temps_preparation INTEGER,
    temps_cuisson     INTEGER,
    etapes            TEXT NOT NULL DEFAULT '',
    notes             TEXT NOT NULL DEFAULT '',
    source            TEXT NOT NULL DEFAULT '',
    frequence         TEXT NOT NULL DEFAULT 'normal',
    fichier           TEXT UNIQUE,                 -- nom du fichier dans data/recettes/
    empreinte         TEXT NOT NULL DEFAULT '',    -- empreinte du fichier à la dernière synchronisation
    cree_le           TEXT NOT NULL DEFAULT (datetime('now')),
    modifie_le        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS recette_types (
    recette_id INTEGER NOT NULL REFERENCES recettes(id) ON DELETE CASCADE,
    type_id    INTEGER NOT NULL REFERENCES types(id) ON DELETE CASCADE,
    PRIMARY KEY (recette_id, type_id)
);

CREATE TABLE IF NOT EXISTS recette_ingredients (
    id            INTEGER PRIMARY KEY,
    recette_id    INTEGER NOT NULL REFERENCES recettes(id) ON DELETE CASCADE,
    ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
    quantite      REAL,                      -- NULL = selon le goût
    unite         TEXT NOT NULL DEFAULT '',
    precision     TEXT NOT NULL DEFAULT '',
    position      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ri_recette ON recette_ingredients(recette_id);
CREATE INDEX IF NOT EXISTS idx_ri_ingredient ON recette_ingredients(ingredient_id);

CREATE TABLE IF NOT EXISTS planning (
    jour        TEXT PRIMARY KEY,            -- AAAA-MM-JJ
    recette_id  INTEGER REFERENCES recettes(id) ON DELETE SET NULL,
    nom_recette TEXT NOT NULL DEFAULT '',    -- conservé pour l'historique si la recette est supprimée
    personnes   INTEGER,                     -- NULL = nombre par défaut
    actif       INTEGER NOT NULL DEFAULT 1,  -- 0 = pas de repas ce jour-là
    fixe        INTEGER NOT NULL DEFAULT 0   -- 1 = choisi à la main, gardé par « Tout relancer »
);
CREATE INDEX IF NOT EXISTS idx_planning_recette ON planning(recette_id);

-- Semaines verrouillées (courses faites) : ni tirage ni modification.
CREATE TABLE IF NOT EXISTS semaines_verrouillees (
    semaine   TEXT PRIMARY KEY,              -- premier jour de la semaine, AAAA-MM-JJ
    personnes INTEGER NOT NULL               -- personnes par défaut au moment du verrouillage
);

CREATE TABLE IF NOT EXISTS courses_extras (
    id      INTEGER PRIMARY KEY,
    semaine TEXT NOT NULL,                   -- lundi, AAAA-MM-JJ
    libelle TEXT NOT NULL,
    rayon   TEXT NOT NULL DEFAULT 'Autres'
);
CREATE INDEX IF NOT EXISTS idx_extras_semaine ON courses_extras(semaine);

CREATE TABLE IF NOT EXISTS courses_etats (
    semaine        TEXT NOT NULL,
    cle            TEXT NOT NULL,            -- « i12 » (ingrédient) ou « x5 » (article ajouté)
    signature      TEXT NOT NULL DEFAULT '', -- quantité au moment du cochage
    coche          INTEGER NOT NULL DEFAULT 0,
    auchan         TEXT NOT NULL DEFAULT '', -- '', ajoute, deja, introuvable, erreur
    auchan_produit TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (semaine, cle)
);
"""


class Connexion(sqlite3.Connection):
    """Connexion qui exécute certaines tâches (écriture des fichiers de
    recettes) seulement une fois la transaction validée."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.apres_validation = []

    def valider(self):
        self.commit()
        taches, self.apres_validation = self.apres_validation, []
        for tache in taches:
            try:
                tache()
            except OSError as erreur:
                print(f"Fichier de recette non écrit : {erreur}", file=sys.stderr)

    def annuler(self):
        self.rollback()
        self.apres_validation = []


def connecter(chemin):
    conn = sqlite3.connect(chemin, timeout=10, factory=Connexion)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA synchronous = NORMAL")
    return conn


def lire_meta(conn, cle, defaut=None):
    ligne = conn.execute("SELECT valeur FROM meta WHERE cle = ?", (cle,)).fetchone()
    return json.loads(ligne["valeur"]) if ligne else defaut


def ecrire_meta(conn, cle, valeur):
    conn.execute(
        "INSERT INTO meta (cle, valeur) VALUES (?, ?) "
        "ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur",
        (cle, json.dumps(valeur, ensure_ascii=False)),
    )


def objectifs_initiaux(conn):
    ids = {l["nom"]: l["id"] for l in conn.execute("SELECT id, nom FROM types")}
    return [
        {"type_id": ids[nom], "min": mini, "max": maxi}
        for nom, mini, maxi in referentiel.OBJECTIFS_INITIAUX
        if nom in ids
    ]


def inserer_referentiel(conn):
    for nom in referentiel.TYPES_INITIAUX:
        conn.execute("INSERT OR IGNORE INTO types (nom) VALUES (?)", (nom,))
    for ing in referentiel.ingredients_initiaux():
        conn.execute(
            "INSERT OR IGNORE INTO ingredients (nom, cle, rayon, mois, placard, recherche) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                ing["nom"], cle_ingredient(ing["nom"]), ing["rayon"],
                ",".join(str(m) for m in ing["mois"]), int(ing["placard"]), ing["recherche"],
            ),
        )


def initialiser(chemin, dossier_recettes=None):
    """Crée la base si besoin et lit les fichiers de recettes.

    Au tout premier lancement, ajoute le référentiel (types, fruits et légumes
    de saison, ingrédients courants, équilibre de la semaine). À chaque
    lancement, les fichiers de `dossier_recettes` nouveaux ou modifiés sont
    importés. Renvoie le bilan de cette synchronisation."""
    dossier = os.path.dirname(os.path.abspath(chemin))
    os.makedirs(dossier, exist_ok=True)
    fichiers.configurer(dossier_recettes)
    conn = connecter(chemin)
    try:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.executescript(SCHEMA)
        version = lire_meta(conn, "version_schema")
        if version is None:
            inserer_referentiel(conn)
            reglages = dict(lire_meta(conn, "reglages", {}) or {})
            reglages["objectifs"] = objectifs_initiaux(conn)
            ecrire_meta(conn, "reglages", reglages)
        elif version > VERSION_SCHEMA:
            raise RuntimeError(
                f"La base {chemin} vient d'une version plus récente de Popote "
                f"(schéma {version}). Mettez l'application à jour."
            )
        elif version < 2:
            # Schéma 2 : plus de recettes « d'exemple » (la table des semaines
            # verrouillées est créée par SCHEMA).
            try:
                conn.execute("ALTER TABLE recettes DROP COLUMN exemple")
            except sqlite3.OperationalError:
                pass  # SQLite antérieur à 3.35 : la colonne reste, inutilisée.
        ecrire_meta(conn, "version_schema", VERSION_SCHEMA)
        conn.valider()
        from .depot import synchroniser_fichiers  # import tardif : depot dépend de db
        bilan = synchroniser_fichiers(conn)
        conn.valider()
        return bilan
    finally:
        conn.close()
