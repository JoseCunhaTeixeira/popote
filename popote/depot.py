"""Accès aux données : réglages, types, ingrédients, recettes, planning, courses.

Les fonctions reçoivent une connexion SQLite ouverte ; la transaction est
validée (ou annulée) par l'appelant. Les erreurs destinées à l'utilisateur
sont des ErreurDonnees, avec un message en français.
"""

import datetime as dt
import os
import random
import re
import sqlite3
import tempfile
from collections import defaultdict

from . import courses, fichiers, planning
from .db import ecrire_meta, inserer_referentiel, lire_meta
from .referentiel import (
    CATEGORIES, CODES_UNITES, FREQUENCES, MODES_SAISON, RAYONS, RAYONS_SAISONNIERS,
    REGLAGES_DEFAUT,
)
from .texte import (
    cle_ingredient, cle_souple, code_unite, lire_quantite, mots_recherche, nom_propre, normaliser,
)

ETATS_AUCHAN = ("", "ajoute", "deja", "introuvable", "erreur")


class ErreurDonnees(Exception):
    """Donnée refusée, avec un message lisible et un statut HTTP indicatif."""

    def __init__(self, message, statut=400):
        super().__init__(message)
        self.message = message
        self.statut = statut


# ---------------------------------------------------------------------------
# Validation
# ---------------------------------------------------------------------------

def _texte(valeur, champ, maxi=20000, requis=False):
    if valeur is None:
        valeur = ""
    if not isinstance(valeur, str):
        raise ErreurDonnees(f"« {champ} » doit être du texte.")
    valeur = valeur.strip()
    if requis and not valeur:
        raise ErreurDonnees(f"« {champ} » est obligatoire.")
    if len(valeur) > maxi:
        raise ErreurDonnees(f"« {champ} » est trop long ({maxi} caractères au plus).")
    return valeur


def _entier(valeur, champ, mini=None, maxi=None, vide_ok=True):
    if valeur is None or (isinstance(valeur, str) and not valeur.strip()):
        if vide_ok:
            return None
        raise ErreurDonnees(f"« {champ} » est obligatoire.")
    if isinstance(valeur, bool):
        raise ErreurDonnees(f"« {champ} » doit être un nombre entier.")
    try:
        if isinstance(valeur, float):
            if not valeur.is_integer():
                raise ValueError
            nombre = int(valeur)
        else:
            nombre = int(str(valeur).strip())
    except ValueError:
        raise ErreurDonnees(f"« {champ} » doit être un nombre entier.") from None
    if (mini is not None and nombre < mini) or (maxi is not None and nombre > maxi):
        raise ErreurDonnees(f"« {champ} » doit être compris entre {mini} et {maxi}.")
    return nombre


def _booleen(valeur, champ):
    if not isinstance(valeur, bool):
        raise ErreurDonnees(f"« {champ} » doit valoir vrai ou faux.")
    return valeur


def _liste_entiers(valeur, champ):
    if valeur is None:
        return []
    if not isinstance(valeur, list):
        raise ErreurDonnees(f"« {champ} » doit être une liste.")
    return [_entier(v, champ, vide_ok=False) for v in valeur]


def lire_date(valeur):
    try:
        return dt.date.fromisoformat(str(valeur))
    except ValueError:
        raise ErreurDonnees(f"Date invalide : « {valeur} » (format attendu : AAAA-MM-JJ).") from None


def debut_semaine(jour, premier_jour=0):
    """Premier jour de la semaine contenant `jour` (0 = la semaine commence le lundi)."""
    return jour - dt.timedelta(days=(jour.weekday() - premier_jour) % 7)


def _cle_semaine(conn, valeur, reg=None):
    reg = reg or reglages(conn)
    return debut_semaine(lire_date(valeur), reg["premier_jour"]).isoformat()


def _mois_texte(mois):
    return ",".join(str(m) for m in sorted(set(mois)))


def _mois_liste(texte):
    return [int(x) for x in texte.split(",") if x.strip()] if texte else []


def _valider_mois(valeur):
    mois = _liste_entiers(valeur, "Mois de saison")
    if any(not 1 <= m <= 12 for m in mois):
        raise ErreurDonnees("Les mois de saison vont de 1 (janvier) à 12 (décembre).")
    return sorted(set(mois))


# ---------------------------------------------------------------------------
# Réglages
# ---------------------------------------------------------------------------

def reglages(conn):
    stockes = lire_meta(conn, "reglages", {}) or {}
    resultat = {cle: (list(v) if isinstance(v, list) else v) for cle, v in REGLAGES_DEFAUT.items()}
    resultat.update({cle: v for cle, v in stockes.items() if cle in resultat})
    ordre = [r for r in resultat["ordre_rayons"] if r in RAYONS]
    resultat["ordre_rayons"] = ordre + [r for r in RAYONS if r not in ordre]
    types_existants = {l[0] for l in conn.execute("SELECT id FROM types")}
    resultat["objectifs"] = [o for o in resultat["objectifs"] if o.get("type_id") in types_existants]
    return resultat


def _valider_objectifs(conn, valeur):
    if not isinstance(valeur, list):
        raise ErreurDonnees("Les objectifs d'équilibre doivent être une liste.")
    existants = {l[0] for l in conn.execute("SELECT id FROM types")}
    resultat, vus = [], set()
    for objectif in valeur:
        if not isinstance(objectif, dict):
            raise ErreurDonnees("Objectif d'équilibre invalide.")
        type_id = _entier(objectif.get("type_id"), "Type de l'objectif", vide_ok=False)
        if type_id not in existants:
            raise ErreurDonnees("Objectif d'équilibre : type de recette inconnu.")
        if type_id in vus:
            raise ErreurDonnees("Un seul objectif par type de recette.")
        mini = _entier(objectif.get("min"), "Au moins", 0, 7)
        maxi = _entier(objectif.get("max"), "Au plus", 0, 7)
        if not mini and maxi is None:
            raise ErreurDonnees("Objectif d'équilibre : indiquez « au moins » ou « au plus ».")
        if mini and maxi is not None and mini > maxi:
            raise ErreurDonnees("Objectif d'équilibre : « au moins » dépasse « au plus ».")
        vus.add(type_id)
        resultat.append({"type_id": type_id, "min": mini or None, "max": maxi})
    return resultat


def _valider_reglage(conn, cle, valeur):
    if cle == "personnes":
        return _entier(valeur, "Personnes", 1, 50, vide_ok=False)
    if cle == "premier_jour":
        return _entier(valeur, "Premier jour de la semaine", 0, 6, vide_ok=False)
    if cle == "saison":
        if valeur not in MODES_SAISON:
            raise ErreurDonnees("Saison : choisissez « strict », « prefere » ou « ignore ».")
        return valeur
    if cle == "objectifs":
        return _valider_objectifs(conn, valeur)
    if cle == "jours":
        jours = _liste_entiers(valeur, "Jours")
        if any(not 0 <= j <= 6 for j in jours):
            raise ErreurDonnees("Les jours vont de 0 (lundi) à 6 (dimanche).")
        return sorted(set(jours))
    if cle == "categories_tirage":
        if not isinstance(valeur, list) or any(c not in CATEGORIES for c in valeur):
            raise ErreurDonnees("Catégorie inconnue dans les catégories du tirage.")
        return [c for c in CATEGORIES if c in valeur]
    if cle == "delai_repetition":
        return _entier(valeur, "Délai avant de reproposer une recette", 0, 52, vide_ok=False)
    if cle in ("varier_types", "placard_vers_auchan"):
        return _booleen(valeur, cle)
    if cle in ("temps_max_semaine", "temps_max_weekend"):
        return _entier(valeur, "Temps maximum", 5, 1440)
    if cle == "ordre_rayons":
        if not isinstance(valeur, list) or sorted(valeur) != sorted(RAYONS):
            raise ErreurDonnees("L'ordre des rayons doit contenir chaque rayon une fois.")
        return list(valeur)
    if cle == "magasin_auchan":
        return _texte(valeur, "Magasin Auchan", 100)
    raise ErreurDonnees(f"Réglage inconnu : « {cle} ».")


def modifier_reglages(conn, modifs):
    if not isinstance(modifs, dict):
        raise ErreurDonnees("Réglages invalides.")
    actuels = reglages(conn)
    for cle, valeur in modifs.items():
        actuels[cle] = _valider_reglage(conn, cle, valeur)
    ecrire_meta(conn, "reglages", actuels)
    return actuels


# ---------------------------------------------------------------------------
# Types de recettes
# ---------------------------------------------------------------------------

def lister_types(conn):
    lignes = conn.execute(
        "SELECT t.id, t.nom, COUNT(rt.recette_id) AS nb_recettes "
        "FROM types t LEFT JOIN recette_types rt ON rt.type_id = t.id GROUP BY t.id"
    )
    return sorted((dict(l) for l in lignes), key=lambda t: normaliser(t["nom"]))


def _type_existant(conn, nom, sauf=None):
    cle = normaliser(nom)
    for ligne in conn.execute("SELECT id, nom FROM types"):
        if normaliser(ligne["nom"]) == cle and ligne["id"] != sauf:
            return ligne
    return None


def creer_type(conn, nom):
    nom = nom_propre(_texte(nom, "Nom du type", 60, requis=True))
    if _type_existant(conn, nom):
        raise ErreurDonnees(f"Le type « {nom} » existe déjà.", 409)
    curseur = conn.execute("INSERT INTO types (nom) VALUES (?)", (nom,))
    return {"id": curseur.lastrowid, "nom": nom, "nb_recettes": 0}


def renommer_type(conn, type_id, nom):
    nom = nom_propre(_texte(nom, "Nom du type", 60, requis=True))
    if not conn.execute("SELECT 1 FROM types WHERE id = ?", (type_id,)).fetchone():
        raise ErreurDonnees("Ce type n'existe pas (ou plus).", 404)
    autre = _type_existant(conn, nom, sauf=type_id)
    if autre:
        raise ErreurDonnees(f"Le type « {autre['nom']} » existe déjà.", 409)
    conn.execute("UPDATE types SET nom = ? WHERE id = ?", (nom, type_id))
    _reecrire_fichiers(conn, _recettes_du_type(conn, type_id))


def _recettes_du_type(conn, type_id):
    return [l[0] for l in conn.execute("SELECT recette_id FROM recette_types WHERE type_id = ?", (type_id,))]


def supprimer_type(conn, type_id):
    concernees = _recettes_du_type(conn, type_id)
    if conn.execute("DELETE FROM types WHERE id = ?", (type_id,)).rowcount == 0:
        raise ErreurDonnees("Ce type n'existe pas (ou plus).", 404)
    _reecrire_fichiers(conn, concernees)


def _resoudre_types(conn, types):
    existants = {l["id"]: l["nom"] for l in conn.execute("SELECT id, nom FROM types")}
    par_nom = {normaliser(nom): tid for tid, nom in existants.items()}
    ids = []
    for t in types:
        if isinstance(t, dict):
            t = t.get("id") or t.get("nom")
        if isinstance(t, bool) or t is None:
            raise ErreurDonnees("Type de recette invalide.")
        if isinstance(t, int):
            if t not in existants:
                raise ErreurDonnees(f"Type de recette inconnu (n° {t}).")
            ids.append(t)
        elif isinstance(t, str) and t.strip():
            cle = normaliser(t)
            if cle not in par_nom:
                curseur = conn.execute("INSERT INTO types (nom) VALUES (?)", (nom_propre(t)[:60],))
                par_nom[cle] = curseur.lastrowid
            ids.append(par_nom[cle])
        else:
            raise ErreurDonnees("Type de recette invalide.")
    return list(dict.fromkeys(ids))


# ---------------------------------------------------------------------------
# Ingrédients
# ---------------------------------------------------------------------------

def _ingredient_dict(ligne):
    cles = ligne.keys()
    return {
        "id": ligne["id"],
        "nom": ligne["nom"],
        "rayon": ligne["rayon"],
        "mois": _mois_liste(ligne["mois"]),
        "placard": bool(ligne["placard"]),
        "recherche": ligne["recherche"],
        "nb_recettes": ligne["nb_recettes"] if "nb_recettes" in cles else 0,
    }


_REQUETE_INGREDIENTS = (
    "SELECT i.*, COUNT(DISTINCT ri.recette_id) AS nb_recettes FROM ingredients i "
    "LEFT JOIN recette_ingredients ri ON ri.ingredient_id = i.id"
)


def lister_ingredients(conn):
    lignes = conn.execute(_REQUETE_INGREDIENTS + " GROUP BY i.id")
    return sorted((_ingredient_dict(l) for l in lignes), key=lambda i: normaliser(i["nom"]))


def ingredient(conn, iid):
    ligne = conn.execute(_REQUETE_INGREDIENTS + " WHERE i.id = ? GROUP BY i.id", (iid,)).fetchone()
    if not ligne:
        raise ErreurDonnees("Cet ingrédient n'existe pas (ou plus).", 404)
    return _ingredient_dict(ligne)


def _valider_ingredient(donnees):
    if not isinstance(donnees, dict):
        raise ErreurDonnees("Ingrédient invalide.")
    rayon = donnees.get("rayon") or "Autres"
    if rayon not in RAYONS:
        raise ErreurDonnees(f"Rayon inconnu : « {rayon} ».")
    return {
        "nom": nom_propre(_texte(donnees.get("nom"), "Nom de l'ingrédient", 120, requis=True)),
        "rayon": rayon,
        "mois": _valider_mois(donnees.get("mois")),
        "placard": _booleen(donnees.get("placard", False), "Toujours à la maison"),
        "recherche": _texte(donnees.get("recherche"), "Recherche Auchan", 120),
    }


def creer_ingredient(conn, donnees):
    v = _valider_ingredient(donnees)
    cle = cle_ingredient(v["nom"])
    existant = conn.execute("SELECT nom FROM ingredients WHERE cle = ?", (cle,)).fetchone()
    if existant:
        raise ErreurDonnees(f"L'ingrédient « {existant['nom']} » existe déjà.", 409)
    curseur = conn.execute(
        "INSERT INTO ingredients (nom, cle, rayon, mois, placard, recherche) VALUES (?, ?, ?, ?, ?, ?)",
        (v["nom"], cle, v["rayon"], _mois_texte(v["mois"]), int(v["placard"]), v["recherche"]),
    )
    return ingredient(conn, curseur.lastrowid)


def modifier_ingredient(conn, iid, donnees):
    actuel = ingredient(conn, iid)
    if not isinstance(donnees, dict):
        raise ErreurDonnees("Ingrédient invalide.")
    fusion = dict(actuel)
    fusion.update({k: donnees[k] for k in ("nom", "rayon", "mois", "placard", "recherche") if k in donnees})
    v = _valider_ingredient(fusion)
    cle = cle_ingredient(v["nom"])
    autre = conn.execute("SELECT nom FROM ingredients WHERE cle = ? AND id != ?", (cle, iid)).fetchone()
    if autre:
        raise ErreurDonnees(
            f"« {autre['nom']} » existe déjà : utilisez « Fusionner » pour réunir les deux.", 409
        )
    conn.execute(
        "UPDATE ingredients SET nom = ?, cle = ?, rayon = ?, mois = ?, placard = ?, recherche = ? WHERE id = ?",
        (v["nom"], cle, v["rayon"], _mois_texte(v["mois"]), int(v["placard"]), v["recherche"], iid),
    )
    if v["nom"] != actuel["nom"]:
        _reecrire_fichiers(conn, _recettes_avec_ingredient(conn, iid))
    return ingredient(conn, iid)


def _recettes_avec_ingredient(conn, iid):
    return [l[0] for l in conn.execute(
        "SELECT DISTINCT recette_id FROM recette_ingredients WHERE ingredient_id = ?", (iid,)
    )]


def supprimer_ingredient(conn, iid):
    ing = ingredient(conn, iid)
    if ing["nb_recettes"]:
        n = ing["nb_recettes"]
        raise ErreurDonnees(
            f"« {ing['nom']} » est utilisé dans {n} recette{'s' if n > 1 else ''} : "
            "fusionnez-le avec un autre ingrédient plutôt.", 409
        )
    conn.execute("DELETE FROM ingredients WHERE id = ?", (iid,))


def fusionner_ingredients(conn, source_id, cible_id):
    if source_id == cible_id:
        raise ErreurDonnees("Choisissez deux ingrédients différents.")
    ingredient(conn, source_id)
    ingredient(conn, cible_id)
    concernees = _recettes_avec_ingredient(conn, source_id)
    conn.execute(
        "UPDATE recette_ingredients SET ingredient_id = ? WHERE ingredient_id = ?", (cible_id, source_id)
    )
    _reecrire_fichiers(conn, concernees)
    conn.execute("DELETE FROM courses_etats WHERE cle = ?", (f"i{source_id}",))
    conn.execute("DELETE FROM ingredients WHERE id = ?", (source_id,))
    return ingredient(conn, cible_id)


class IndexIngredients:
    """Retrouve un ingrédient d'après un nom saisi (pluriel, casse, accents)."""

    def __init__(self, conn):
        self.conn = conn
        self.par_id = {}
        self.par_cle = {}
        self.par_souple = defaultdict(list)
        for ligne in conn.execute("SELECT id, nom, cle, rayon, recherche FROM ingredients"):
            self._ajouter(dict(ligne))

    def _ajouter(self, ing):
        self.par_id[ing["id"]] = ing
        self.par_cle[ing["cle"]] = ing["id"]
        self.par_souple[cle_souple(ing["nom"])].append(ing["id"])

    def trouver(self, nom):
        cle = cle_ingredient(nom)
        if cle in self.par_cle:
            return self.par_cle[cle]
        candidats = self.par_souple.get(cle_souple(nom), [])
        return candidats[0] if len(candidats) == 1 else None

    def trouver_ou_creer(self, nom, rayon=None):
        iid = self.trouver(nom)
        if iid is not None:
            return iid
        nom = nom_propre(nom)
        ing = {"nom": nom, "cle": cle_ingredient(nom), "rayon": rayon if rayon in RAYONS else "Autres", "recherche": ""}
        curseur = self.conn.execute(
            "INSERT INTO ingredients (nom, cle, rayon) VALUES (?, ?, ?)", (ing["nom"], ing["cle"], ing["rayon"])
        )
        ing["id"] = curseur.lastrowid
        self._ajouter(ing)
        return ing["id"]


def produits_de_saison(conn, mois):
    """Fruits et légumes de saison pour un mois, avec ceux qui arrivent et ceux qui partent."""
    resultat = {"mois": mois, "fruits": [], "legumes": [], "toute_annee": []}
    precedent, suivant = (mois - 2) % 12 + 1, mois % 12 + 1
    for ing in lister_ingredients(conn):
        if ing["rayon"] not in RAYONS_SAISONNIERS or mois not in ing["mois"]:
            continue
        if len(ing["mois"]) == 12:
            resultat["toute_annee"].append(ing)
            continue
        ing["arrive"] = precedent not in ing["mois"]
        ing["dernier"] = suivant not in ing["mois"]
        resultat["fruits" if ing["rayon"] == "Fruits" else "legumes"].append(ing)
    return resultat


# ---------------------------------------------------------------------------
# Recettes
# ---------------------------------------------------------------------------

def charger_recettes(conn, ids=None):
    """Recettes complètes (types, ingrédients avec leurs saisons), triées par nom."""
    params = []
    filtre_r = filtre_t = filtre_i = ""
    if ids is not None:
        params = sorted(set(ids))
        if not params:
            return []
        marques = ",".join("?" * len(params))
        filtre_r = f" WHERE id IN ({marques})"
        filtre_t = f" WHERE rt.recette_id IN ({marques})"
        filtre_i = f" WHERE ri.recette_id IN ({marques})"

    recettes = {}
    for ligne in conn.execute("SELECT * FROM recettes" + filtre_r, params):
        recette = dict(ligne)
        recette["types"] = []
        recette["ingredients"] = []
        recettes[recette["id"]] = recette
    if not recettes:
        return []

    for ligne in conn.execute(
        "SELECT rt.recette_id, t.id, t.nom FROM recette_types rt JOIN types t ON t.id = rt.type_id" + filtre_t,
        params,
    ):
        recettes[ligne[0]]["types"].append({"id": ligne[1], "nom": ligne[2]})

    for ligne in conn.execute(
        "SELECT ri.recette_id, ri.ingredient_id, ri.quantite, ri.unite, ri.precision, "
        "i.nom, i.rayon, i.mois, i.placard, i.recherche "
        "FROM recette_ingredients ri JOIN ingredients i ON i.id = ri.ingredient_id"
        + filtre_i + " ORDER BY ri.recette_id, ri.position, ri.id",
        params,
    ):
        recettes[ligne["recette_id"]]["ingredients"].append({
            "ingredient_id": ligne["ingredient_id"],
            "nom": ligne["nom"],
            "rayon": ligne["rayon"],
            "mois": _mois_liste(ligne["mois"]),
            "placard": bool(ligne["placard"]),
            "recherche": ligne["recherche"],
            "quantite": ligne["quantite"],
            "unite": ligne["unite"],
            "precision": ligne["precision"],
        })

    for recette in recettes.values():
        recette["types"].sort(key=lambda t: normaliser(t["nom"]))
        recette["temps_total"] = planning.temps_total(recette)
    return sorted(recettes.values(), key=lambda r: normaliser(r["nom"]))


def recette(conn, rid):
    trouvees = charger_recettes(conn, [rid])
    if not trouvees:
        raise ErreurDonnees("Cette recette n'existe pas (ou plus).", 404)
    resultat = trouvees[0]
    resultat["mois_ideaux"] = planning.mois_ideaux(resultat)
    resultat["historique"] = [
        l["jour"] for l in conn.execute(
            "SELECT jour FROM planning WHERE recette_id = ? AND actif = 1 ORDER BY jour DESC LIMIT 100", (rid,)
        )
    ]
    return resultat


def resume(recette_, mois=None):
    return {
        "id": recette_["id"],
        "nom": recette_["nom"],
        "categorie": recette_["categorie"],
        "description": recette_["description"],
        "types": [t["nom"] for t in recette_["types"]],
        "temps_total": recette_["temps_total"],
        "portions": recette_["portions"],
        "frequence": recette_["frequence"],
        "hors_saison": planning.hors_saison(recette_, mois) if mois else [],
    }


def rechercher_recettes(conn, q="", types=(), categorie="", saison=False, mois=None,
                        produits=(), frequence="", temps_max=None):
    mots = mots_recherche(q)
    types, produits = set(types), set(produits)
    dernieres = dict(conn.execute(
        "SELECT recette_id, MAX(jour) FROM planning WHERE recette_id IS NOT NULL AND actif = 1 "
        "AND jour <= ? GROUP BY recette_id", (dt.date.today().isoformat(),)
    ).fetchall())
    resultats = []
    for r in charger_recettes(conn):
        if categorie and r["categorie"] != categorie:
            continue
        if types and not (planning.ids_types(r) & types):
            continue
        if frequence and r["frequence"] != frequence:
            continue
        if temps_max and r["temps_total"] and r["temps_total"] > temps_max:
            continue
        if saison and mois and not planning.est_de_saison(r, mois):
            continue
        communs = len(planning.ids_ingredients(r) & produits) if produits else 0
        if produits and not communs:
            continue
        if mots:
            texte = normaliser(" ".join(
                [r["nom"], r["description"], r["categorie"]]
                + [t["nom"] for t in r["types"]]
                + [i["nom"] for i in r["ingredients"]]
            ))
            if not all(m in texte for m in mots):
                continue
        item = resume(r, mois)
        item["nb_produits"] = communs
        item["derniere"] = dernieres.get(r["id"])
        resultats.append(item)
    if produits:
        resultats.sort(key=lambda r: -r["nb_produits"])
    return resultats


def _valider_recette(donnees, souple=False):
    if not isinstance(donnees, dict):
        raise ErreurDonnees("Recette invalide.")
    v = {
        "nom": nom_propre(_texte(donnees.get("nom"), "Nom de la recette", 200, requis=True)),
        "categorie": donnees.get("categorie") or "Plat principal",
        "description": _texte(donnees.get("description"), "Description", 2000),
        "portions": _entier(donnees.get("portions", 4), "Nombre de personnes", 1, 100, vide_ok=False),
        "temps_preparation": _entier(donnees.get("temps_preparation"), "Préparation", 0, 10000),
        "temps_cuisson": _entier(donnees.get("temps_cuisson"), "Cuisson", 0, 10000),
        "etapes": _texte(donnees.get("etapes"), "Étapes", 50000),
        "notes": _texte(donnees.get("notes"), "Notes", 20000),
        "source": _texte(donnees.get("source"), "Source", 1000),
        "frequence": donnees.get("frequence") or "normal",
    }
    if v["categorie"] not in CATEGORIES:
        if not souple:
            raise ErreurDonnees(
                f"Catégorie inconnue : « {v['categorie']} ». Possibles : {', '.join(CATEGORIES)}."
            )
        v["categorie"] = "Autre"
    if v["frequence"] not in FREQUENCES:
        raise ErreurDonnees(
            f"Fréquence inconnue : « {v['frequence']} ». Possibles : {', '.join(FREQUENCES)}."
        )

    types = donnees.get("types") or []
    if not isinstance(types, list):
        raise ErreurDonnees("Les types doivent être une liste.")
    v["types"] = types

    lignes = donnees.get("ingredients") or []
    if not isinstance(lignes, list):
        raise ErreurDonnees("Les ingrédients doivent être une liste.")
    v["ingredients"] = []
    for n, ligne in enumerate(lignes, 1):
        if not isinstance(ligne, dict):
            raise ErreurDonnees(f"Ingrédient n° {n} invalide.")
        nom = _texte(ligne.get("nom"), f"Ingrédient n° {n}", 120)
        quantite_saisie = ligne.get("quantite")
        if not nom:
            if quantite_saisie not in (None, ""):
                raise ErreurDonnees(f"Ligne {n} : indiquez le nom de l'ingrédient.")
            continue
        try:
            quantite = lire_quantite(quantite_saisie)
        except ValueError:
            raise ErreurDonnees(
                f"Ligne {n} ({nom}) : quantité illisible « {quantite_saisie} ». Exemples : 200, 1,5, 1/2."
            ) from None
        unite = ligne.get("unite") or ""
        precision = _texte(ligne.get("precision"), "Précision", 200)
        if unite not in CODES_UNITES:
            reconnue = code_unite(str(unite))
            if reconnue:
                unite, facteur = reconnue
                if quantite is not None:
                    quantite *= facteur
            elif souple:
                precision = ", ".join(p for p in (str(unite), precision) if p)
                unite = ""
            else:
                possibles = ", ".join(c for c in CODES_UNITES if c)
                raise ErreurDonnees(
                    f"Ligne {n} ({nom}) : unité inconnue « {unite} ». "
                    f"Possibles : {possibles} (ou rien pour un nombre de pièces)."
                )
        rayon = ligne.get("rayon")
        v["ingredients"].append({
            "nom": nom_propre(nom),
            "quantite": quantite,
            "unite": unite,
            "precision": precision,
            "rayon": rayon if rayon in RAYONS else None,
        })
    return v


_CHAMPS_RECETTE = (
    "nom", "categorie", "description", "portions", "temps_preparation",
    "temps_cuisson", "etapes", "notes", "source", "frequence",
)


def enregistrer_recette(conn, donnees, recette_id=None, souple=False, ecrire=True):
    """Crée (recette_id=None) ou remplace une recette. Les ingrédients inconnus
    sont créés. Le fichier de la recette est (ré)écrit sauf si `ecrire` est faux."""
    v = _valider_recette(donnees, souple)
    valeurs = [v[c] for c in _CHAMPS_RECETTE]
    if recette_id is None:
        curseur = conn.execute(
            f"INSERT INTO recettes ({', '.join(_CHAMPS_RECETTE)}) "
            f"VALUES ({', '.join('?' * len(_CHAMPS_RECETTE))})",
            valeurs,
        )
        recette_id = curseur.lastrowid
    else:
        if not conn.execute("SELECT 1 FROM recettes WHERE id = ?", (recette_id,)).fetchone():
            raise ErreurDonnees("Cette recette n'existe pas (ou plus).", 404)
        conn.execute(
            f"UPDATE recettes SET {', '.join(c + ' = ?' for c in _CHAMPS_RECETTE)}, "
            "modifie_le = datetime('now') WHERE id = ?",
            valeurs + [recette_id],
        )
        conn.execute("DELETE FROM recette_types WHERE recette_id = ?", (recette_id,))
        conn.execute("DELETE FROM recette_ingredients WHERE recette_id = ?", (recette_id,))

    for type_id in _resoudre_types(conn, v["types"]):
        conn.execute("INSERT INTO recette_types (recette_id, type_id) VALUES (?, ?)", (recette_id, type_id))
    index = IndexIngredients(conn)
    for position, ligne in enumerate(v["ingredients"]):
        iid = index.trouver_ou_creer(ligne["nom"], ligne["rayon"])
        conn.execute(
            "INSERT INTO recette_ingredients (recette_id, ingredient_id, quantite, unite, precision, position) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (recette_id, iid, ligne["quantite"], ligne["unite"], ligne["precision"], position),
        )
    if ecrire:
        _ecrire_fichier(conn, recette_id)
    return recette_id


def supprimer_recette(conn, rid):
    _jeter_fichier(conn, rid)
    if conn.execute("DELETE FROM recettes WHERE id = ?", (rid,)).rowcount == 0:
        raise ErreurDonnees("Cette recette n'existe pas (ou plus).", 404)


def dupliquer_recette(conn, rid):
    r = recette(conn, rid)
    copie = {c: r[c] for c in _CHAMPS_RECETTE}
    copie["nom"] = f"{r['nom']} (copie)"
    copie["types"] = [t["id"] for t in r["types"]]
    copie["ingredients"] = [
        {"nom": i["nom"], "quantite": i["quantite"], "unite": i["unite"], "precision": i["precision"]}
        for i in r["ingredients"]
    ]
    return enregistrer_recette(conn, copie)


def changer_frequence(conn, rid, frequence):
    if frequence not in FREQUENCES:
        raise ErreurDonnees(f"Fréquence inconnue : « {frequence} ».")
    if conn.execute("UPDATE recettes SET frequence = ? WHERE id = ?", (frequence, rid)).rowcount == 0:
        raise ErreurDonnees("Cette recette n'existe pas (ou plus).", 404)
    _ecrire_fichier(conn, rid)


def analyser_ingredients(conn, texte):
    """Lit une liste collée et rapproche chaque ligne d'un ingrédient connu."""
    from .texte import analyser_texte, nombre_fr

    index = IndexIngredients(conn)
    lignes = []
    for ligne in analyser_texte(_texte(texte, "Liste d'ingrédients", 20000)):
        iid = index.trouver(ligne["nom"])
        connu = index.par_id.get(iid) if iid is not None else None
        lignes.append({
            "quantite": nombre_fr(ligne["quantite"], 3) if ligne["quantite"] is not None else "",
            "unite": ligne["unite"],
            "nom": connu["nom"] if connu else ligne["nom"],
            "precision": ligne["precision"],
            "connu": connu is not None,
            "rayon": connu["rayon"] if connu else None,
        })
    return lignes


# ---------------------------------------------------------------------------
# Fichiers de recettes (data/recettes/*.json)
# ---------------------------------------------------------------------------

def _ecrire_fichier(conn, rid):
    """Prépare l'écriture du fichier de la recette (faite après validation)."""
    if not fichiers.actif():
        return
    ligne = conn.execute("SELECT fichier, empreinte FROM recettes WHERE id = ?", (rid,)).fetchone()
    if ligne is None:
        return
    r = recette(conn, rid)
    contenu = fichiers.serialiser(fichiers.vers_fichier(r))
    ancien = ligne["fichier"]
    nom_fichier = ancien
    if not ancien or not ancien.startswith(fichiers.slug(r["nom"])):
        utilises = {l[0] for l in conn.execute("SELECT fichier FROM recettes WHERE fichier IS NOT NULL AND id != ?", (rid,))}
        nom_fichier = fichiers.nom_libre(r["nom"], utilises)
    nouvelle = fichiers.empreinte(contenu)
    conn.execute("UPDATE recettes SET fichier = ?, empreinte = ? WHERE id = ?", (nom_fichier, nouvelle, rid))
    connue = ligne["empreinte"]
    fichiers.differer(conn, lambda: fichiers.ecrire(nom_fichier, contenu, connue, ancien))


def _reecrire_fichiers(conn, ids):
    for rid in set(ids):
        _ecrire_fichier(conn, rid)


def _jeter_fichier(conn, rid):
    ligne = conn.execute("SELECT fichier FROM recettes WHERE id = ?", (rid,)).fetchone()
    if ligne and ligne["fichier"] and fichiers.actif():
        nom_fichier = ligne["fichier"]
        fichiers.differer(conn, lambda: fichiers.jeter(nom_fichier))


def synchroniser_fichiers(conn):
    """Importe les fichiers nouveaux ou modifiés de data/recettes/, et écrit le
    fichier des recettes qui n'en ont pas (ou plus)."""
    bilan = {"date": dt.datetime.now().isoformat(timespec="seconds"),
             "ajoutees": [], "modifiees": [], "ecrites": [], "erreurs": []}
    if not fichiers.actif():
        return bilan
    par_fichier = {l["fichier"]: l for l in conn.execute(
        "SELECT id, nom, fichier, empreinte FROM recettes WHERE fichier IS NOT NULL")}
    contenus = fichiers.lister()
    presents = {nom_fichier for nom_fichier, _ in contenus}
    for nom_fichier, contenu in contenus:
        empreinte = fichiers.empreinte(contenu)
        lien = par_fichier.get(nom_fichier)
        if lien and lien["empreinte"] == empreinte:
            continue
        try:
            donnees = fichiers.lire(contenu)
            rid = lien["id"] if lien else None
            if rid is None:
                homonyme = next((l for l in conn.execute("SELECT id, nom, fichier FROM recettes")
                                 if normaliser(l["nom"]) == normaliser(str(donnees.get("nom") or ""))), None)
                if homonyme and homonyme["fichier"] in presents:
                    raise ErreurDonnees(
                        f"la recette « {homonyme['nom']} » existe déjà dans {homonyme['fichier']}."
                    )
                rid = homonyme["id"] if homonyme else None
            rid_final = enregistrer_recette(conn, donnees, recette_id=rid, ecrire=False)
            conn.execute("UPDATE recettes SET fichier = ?, empreinte = ? WHERE id = ?",
                         (nom_fichier, empreinte, rid_final))
            bilan["modifiees" if rid else "ajoutees"].append(nom_fichier)
        except (fichiers.FichierInvalide, ErreurDonnees) as erreur:
            message = erreur.message if isinstance(erreur, ErreurDonnees) else str(erreur)
            bilan["erreurs"].append({"fichier": nom_fichier, "message": message})
    for l in conn.execute("SELECT id, fichier FROM recettes").fetchall():
        if not l["fichier"] or l["fichier"] not in presents:
            _ecrire_fichier(conn, l["id"])
            bilan["ecrites"].append(l["id"])
    ecrire_meta(conn, "synchro_fichiers", bilan)
    return bilan


# ---------------------------------------------------------------------------
# Planning
# ---------------------------------------------------------------------------

def _noms_types(conn):
    return {l["id"]: l["nom"] for l in conn.execute("SELECT id, nom FROM types")}


def _verrou(conn, debut):
    """Personnes par défaut figées au verrouillage de la semaine, ou None si elle est ouverte."""
    ligne = conn.execute(
        "SELECT personnes FROM semaines_verrouillees WHERE semaine = ?", (debut.isoformat(),)
    ).fetchone()
    return ligne["personnes"] if ligne else None


def _verifier_ouverte(conn, jour, reg):
    if _verrou(conn, debut_semaine(jour, reg["premier_jour"])) is not None:
        raise ErreurDonnees("Cette semaine est verrouillée : déverrouillez-la pour la modifier.", 409)


def semaine(conn, jour, reg=None):
    """Les 7 jours de la semaine contenant `jour`, avec leurs recettes complètes."""
    reg = reg or reglages(conn)
    debut = debut_semaine(jour, reg["premier_jour"])
    # Verrouillée, la semaine garde le nombre de personnes par défaut de ce moment-là :
    # changer le réglage ensuite ne touche pas à des courses déjà faites.
    defaut = _verrou(conn, debut) or reg["personnes"]
    dates = [debut + dt.timedelta(days=i) for i in range(7)]
    lignes = {
        l["jour"]: l for l in conn.execute(
            "SELECT * FROM planning WHERE jour BETWEEN ? AND ?", (dates[0].isoformat(), dates[-1].isoformat())
        )
    }
    ids = {l["recette_id"] for l in lignes.values() if l["recette_id"]}
    recettes = {r["id"]: r for r in charger_recettes(conn, ids)} if ids else {}
    jours = []
    for d in dates:
        ligne = lignes.get(d.isoformat())
        personnes = ligne["personnes"] if ligne else None
        recette_ = recettes.get(ligne["recette_id"]) if ligne and ligne["recette_id"] else None
        jours.append({
            "date": d,
            "actif": bool(ligne["actif"]) if ligne else d.weekday() in reg["jours"],
            "fixe": bool(ligne["fixe"]) if ligne and recette_ else False,
            "personnes": personnes,
            "personnes_effectives": personnes or defaut,
            "recette": recette_,
        })
    return jours


def frise(conn, jour, nb_semaines):
    """Résumé de semaines consécutives (à partir de celle de `jour`) pour la frise du planning :
    repas prévus, repas avec une recette, semaine verrouillée."""
    reg = reglages(conn)
    debut = debut_semaine(jour, reg["premier_jour"])
    fin = debut + dt.timedelta(weeks=nb_semaines)
    lignes = {l["jour"]: l for l in conn.execute(
        "SELECT jour, recette_id, actif FROM planning WHERE jour >= ? AND jour < ?",
        (debut.isoformat(), fin.isoformat()),
    )}
    verrous = {l[0] for l in conn.execute(
        "SELECT semaine FROM semaines_verrouillees WHERE semaine >= ? AND semaine < ?",
        (debut.isoformat(), fin.isoformat()),
    )}
    resultat = []
    for n in range(nb_semaines):
        premier = debut + dt.timedelta(weeks=n)
        repas = choisis = 0
        for i in range(7):
            d = premier + dt.timedelta(days=i)
            ligne = lignes.get(d.isoformat())
            actif = bool(ligne["actif"]) if ligne else d.weekday() in reg["jours"]
            if actif:
                repas += 1
                choisis += bool(ligne and ligne["recette_id"])
        resultat.append({
            "semaine": premier.isoformat(),
            "fin": (premier + dt.timedelta(days=6)).isoformat(),
            "repas": repas,
            "choisis": choisis,
            "verrouillee": premier.isoformat() in verrous,
        })
    return resultat


def semaine_json(conn, jours, reg):
    recettes_semaine = [j["recette"] for j in jours if j["actif"] and j["recette"]]
    return {
        "semaine": jours[0]["date"].isoformat(),
        "fin": jours[-1]["date"].isoformat(),
        "personnes_defaut": reg["personnes"],
        "verrouillee": _verrou(conn, jours[0]["date"]) is not None,
        "jours": [
            {
                "date": j["date"].isoformat(),
                "actif": j["actif"],
                "fixe": j["fixe"],
                "personnes": j["personnes"],
                "personnes_effectives": j["personnes_effectives"],
                "recette": resume(j["recette"], j["date"].month) if j["recette"] else None,
            }
            for j in jours
        ],
        "equilibre": planning.equilibre(recettes_semaine, reg["objectifs"], _noms_types(conn)),
    }


def modifier_jour(conn, jour, modifs, reg=None):
    """Change la recette, le nombre de personnes, le repas prévu ou l'épingle d'un jour."""
    jour = lire_date(jour)
    if not isinstance(modifs, dict):
        raise ErreurDonnees("Modification invalide.")
    reg = reg or reglages(conn)
    _verifier_ouverte(conn, jour, reg)
    ligne = conn.execute("SELECT * FROM planning WHERE jour = ?", (jour.isoformat(),)).fetchone()
    valeurs = {
        "recette_id": ligne["recette_id"] if ligne else None,
        "nom_recette": ligne["nom_recette"] if ligne else "",
        "personnes": ligne["personnes"] if ligne else None,
        "actif": ligne["actif"] if ligne else int(jour.weekday() in reg["jours"]),
        "fixe": ligne["fixe"] if ligne else 0,
    }
    if "recette_id" in modifs:
        rid = modifs["recette_id"]
        if rid is None:
            valeurs["nom_recette"] = ""
            valeurs["fixe"] = 0
        else:
            rid = _entier(rid, "Recette", vide_ok=False)
            trouvee = conn.execute("SELECT nom FROM recettes WHERE id = ?", (rid,)).fetchone()
            if not trouvee:
                raise ErreurDonnees("Cette recette n'existe pas (ou plus).", 404)
            valeurs["nom_recette"] = trouvee["nom"]
            valeurs["actif"] = 1
        valeurs["recette_id"] = rid
    if "personnes" in modifs:
        valeurs["personnes"] = _entier(modifs["personnes"], "Personnes", 1, 50)
    if "actif" in modifs:
        valeurs["actif"] = int(_booleen(modifs["actif"], "Repas prévu"))
    if "fixe" in modifs:
        valeurs["fixe"] = int(_booleen(modifs["fixe"], "Épinglé"))
    conn.execute(
        "INSERT INTO planning (jour, recette_id, nom_recette, personnes, actif, fixe) "
        "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(jour) DO UPDATE SET "
        "recette_id = excluded.recette_id, nom_recette = excluded.nom_recette, "
        "personnes = excluded.personnes, actif = excluded.actif, fixe = excluded.fixe",
        (jour.isoformat(), valeurs["recette_id"], valeurs["nom_recette"], valeurs["personnes"],
         valeurs["actif"], valeurs["fixe"]),
    )


def echanger_jours(conn, jour, avec):
    """Échange le contenu de deux jours de la même semaine : c'est ainsi qu'un plat
    change de jour. Le plat, son épingle et le nombre de personnes passent à l'autre
    jour ; seule la date reste. Vers un jour sans plat, le plat s'y déplace et son
    ancien jour devient vide (avec le nombre de personnes du jour vide)."""
    reg = reglages(conn)
    jour, avec = lire_date(jour), lire_date(avec)
    debut = debut_semaine(jour, reg["premier_jour"])
    if debut_semaine(avec, reg["premier_jour"]) != debut:
        raise ErreurDonnees("Les deux jours doivent être dans la même semaine.")
    _verifier_ouverte(conn, debut, reg)
    jours = {j["date"]: j for j in semaine(conn, debut, reg)}
    if not (jours[jour]["actif"] and jours[avec]["actif"]):
        raise ErreurDonnees("Aucun repas n'est prévu ce jour-là.")
    for source, cible in ((jour, avec), (avec, jour)):
        plat = jours[source]["recette"]
        contenu = {"recette_id": plat["id"], "fixe": jours[source]["fixe"]} if plat else {"recette_id": None}
        modifier_jour(conn, cible.isoformat(), {**contenu, "personnes": jours[source]["personnes"]}, reg)
    return semaine_json(conn, semaine(conn, debut, reg), reg)


def ecarts_recents(conn, debut, nb_semaines):
    """{recette_id: jours} entre la semaine et le repas le plus proche, avant ou après,
    dans la limite de `nb_semaines`. Sert à éviter de reproposer un plat récent."""
    if nb_semaines <= 0:
        return {}
    fin = debut + dt.timedelta(days=7)
    fenetre = dt.timedelta(weeks=nb_semaines)
    ecarts = {}
    for l in conn.execute(
        "SELECT jour, recette_id FROM planning WHERE recette_id IS NOT NULL AND actif = 1 "
        "AND ((jour >= ? AND jour < ?) OR (jour >= ? AND jour < ?))",
        ((debut - fenetre).isoformat(), debut.isoformat(), fin.isoformat(), (fin + fenetre).isoformat()),
    ):
        jour = dt.date.fromisoformat(l["jour"])
        ecart = (debut - jour).days if jour < debut else (jour - fin).days + 1
        rid = l["recette_id"]
        ecarts[rid] = min(ecarts.get(rid, ecart), ecart)
    return ecarts


def _valider_filtres(filtres):
    if filtres is None:
        filtres = {}
    if not isinstance(filtres, dict):
        raise ErreurDonnees("Filtres invalides.")
    saison = filtres.get("saison")
    if saison is not None and saison not in MODES_SAISON:
        raise ErreurDonnees(f"Filtre de saison inconnu : « {saison} ».")
    return {
        "types": _liste_entiers(filtres.get("types"), "Types"),
        "produits": _liste_entiers(filtres.get("produits"), "Produits"),
        "saison": saison,
    }


def tirer_semaine(conn, jour, filtres=None, mode="completer", jour_cible=None, rng=None):
    if mode not in ("completer", "tout", "jour"):
        raise ErreurDonnees(f"Mode de tirage inconnu : « {mode} ».")
    reg = reglages(conn)
    debut = debut_semaine(jour, reg["premier_jour"])
    _verifier_ouverte(conn, debut, reg)
    jours = semaine(conn, debut, reg)
    if mode == "jour":
        jour_cible = lire_date(jour_cible)
        cible = next((j for j in jours if j["date"] == jour_cible), None)
        if cible is None:
            raise ErreurDonnees("Ce jour n'est pas dans la semaine affichée.")
        if not cible["actif"]:
            raise ErreurDonnees("Aucun repas n'est prévu ce jour-là.")
    noms_ingredients = {l["id"]: l["nom"] for l in conn.execute("SELECT id, nom FROM ingredients")}
    choix, avertissements = planning.tirer(
        jours, charger_recettes(conn), _valider_filtres(filtres), reg,
        # Au moins une semaine : une recette n'est jamais tirée deux semaines de suite.
        recences=ecarts_recents(conn, debut, max(1, reg["delai_repetition"])),
        mode=mode, jour_cible=jour_cible, noms_ingredients=noms_ingredients,
        noms_types=_noms_types(conn), rng=rng or random,
    )
    for date, choisie in choix.items():
        if choisie is None and mode == "jour":
            continue
        modifier_jour(conn, date.isoformat(), {"recette_id": choisie["id"] if choisie else None, "fixe": False}, reg)
    resultat = semaine_json(conn, semaine(conn, debut, reg), reg)
    resultat["avertissements"] = avertissements
    resultat["tires"] = sorted(d.isoformat() for d, r in choix.items() if r is not None)
    return resultat


def vider_semaine(conn, jour):
    """Retire toutes les recettes de la semaine ; les jours sans repas et les personnes ne changent pas."""
    reg = reglages(conn)
    debut = debut_semaine(jour, reg["premier_jour"])
    _verifier_ouverte(conn, debut, reg)
    lignes = conn.execute(
        "SELECT jour FROM planning WHERE jour BETWEEN ? AND ? AND (recette_id IS NOT NULL OR nom_recette != '')",
        (debut.isoformat(), (debut + dt.timedelta(days=6)).isoformat()),
    ).fetchall()
    for ligne in lignes:
        modifier_jour(conn, ligne["jour"], {"recette_id": None}, reg)
    resultat = semaine_json(conn, semaine(conn, debut, reg), reg)
    resultat["vides"] = len(lignes)
    return resultat


def verrouiller_semaine(conn, jour, verrouillee):
    """Verrouille la semaine (courses faites : plus de tirage ni de modification) ou la rouvre."""
    verrouillee = _booleen(verrouillee, "Verrouillée")
    reg = reglages(conn)
    debut = debut_semaine(jour, reg["premier_jour"])
    if verrouillee:
        conn.execute(
            "INSERT INTO semaines_verrouillees (semaine, personnes) VALUES (?, ?) ON CONFLICT(semaine) DO NOTHING",
            (debut.isoformat(), reg["personnes"]),
        )
    else:
        conn.execute("DELETE FROM semaines_verrouillees WHERE semaine = ?", (debut.isoformat(),))
    return semaine_json(conn, semaine(conn, debut, reg), reg)


def copier_semaine(conn, source, cible):
    """Reprend les recettes d'une semaine passée dans une autre semaine (épinglées)."""
    reg = reglages(conn)
    debut_source = debut_semaine(lire_date(source), reg["premier_jour"])
    debut_cible = debut_semaine(lire_date(cible), reg["premier_jour"])
    if debut_source == debut_cible:
        raise ErreurDonnees("Choisissez une autre semaine que celle à reprendre.")
    _verifier_ouverte(conn, debut_cible, reg)
    lignes = {
        l["jour"]: l for l in conn.execute(
            "SELECT * FROM planning WHERE jour BETWEEN ? AND ?",
            (debut_source.isoformat(), (debut_source + dt.timedelta(days=6)).isoformat()),
        )
    }
    copies = 0
    for i in range(7):
        ligne = lignes.get((debut_source + dt.timedelta(days=i)).isoformat())
        if not ligne or not ligne["recette_id"] or not ligne["actif"]:
            continue
        modifier_jour(
            conn, (debut_cible + dt.timedelta(days=i)).isoformat(),
            {"recette_id": ligne["recette_id"], "personnes": ligne["personnes"], "fixe": True}, reg,
        )
        copies += 1
    if not copies:
        raise ErreurDonnees("Cette semaine ne contient aucune recette à reprendre.")
    resultat = semaine_json(conn, semaine(conn, debut_cible, reg), reg)
    resultat["copies"] = copies
    return resultat


def historique(conn, limite=52):
    """Les semaines passées (et à venir) avec leurs repas, et les plats les plus servis."""
    reg = reglages(conn)
    verrous = dict(conn.execute("SELECT semaine, personnes FROM semaines_verrouillees").fetchall())
    semaines = defaultdict(list)
    for l in conn.execute(
        "SELECT p.jour, p.personnes, p.recette_id, p.nom_recette, r.nom AS nom_actuel "
        "FROM planning p LEFT JOIN recettes r ON r.id = p.recette_id "
        "WHERE p.actif = 1 AND (p.recette_id IS NOT NULL OR p.nom_recette != '') ORDER BY p.jour"
    ):
        debut = debut_semaine(dt.date.fromisoformat(l["jour"]), reg["premier_jour"])
        semaines[debut].append({
            "date": l["jour"],
            "recette_id": l["recette_id"],
            "nom": l["nom_actuel"] or l["nom_recette"],
            "supprimee": l["recette_id"] is None,
            "personnes": l["personnes"] or verrous.get(debut.isoformat()) or reg["personnes"],
        })
    debuts = sorted(semaines, reverse=True)
    aujourdhui = dt.date.today().isoformat()
    plus_servies = [
        dict(l) for l in conn.execute(
            "SELECT p.recette_id AS id, r.nom, COUNT(*) AS fois, MAX(p.jour) AS derniere "
            "FROM planning p JOIN recettes r ON r.id = p.recette_id "
            "WHERE p.actif = 1 AND p.jour <= ? GROUP BY p.recette_id "
            "ORDER BY fois DESC, derniere DESC LIMIT 10",
            (aujourdhui,),
        )
    ]
    return {
        "semaines": [
            {
                "semaine": d.isoformat(),
                "fin": (d + dt.timedelta(days=6)).isoformat(),
                "repas": semaines[d],
            }
            for d in debuts[:limite]
        ],
        "total_semaines": len(debuts),
        "plus_servies": plus_servies,
    }


# ---------------------------------------------------------------------------
# Liste de courses
# ---------------------------------------------------------------------------

def liste_courses(conn, jour):
    reg = reglages(conn)
    debut = debut_semaine(jour, reg["premier_jour"])
    cle_semaine = debut.isoformat()
    lignes, repas = [], []
    for jour in semaine(conn, debut, reg):
        r = jour["recette"]
        if not jour["actif"] or r is None:
            continue
        facteur = jour["personnes_effectives"] / r["portions"]
        repas.append({
            "date": jour["date"].isoformat(), "recette_id": r["id"],
            "nom": r["nom"], "personnes": jour["personnes_effectives"],
        })
        for ing in r["ingredients"]:
            lignes.append(dict(ing, facteur=facteur, recette=r["nom"]))

    articles = courses.agreger(lignes, reg["ordre_rayons"])
    mois = (debut + dt.timedelta(days=3)).month
    for article in articles:
        saisons = article.pop("mois")
        article["hors_saison"] = bool(saisons) and mois not in saisons
    index = IndexIngredients(conn)
    for ligne in conn.execute("SELECT * FROM courses_extras WHERE semaine = ? ORDER BY id", (cle_semaine,)):
        iid = index.trouver(ligne["libelle"])
        connu = index.par_id.get(iid) if iid is not None else None
        articles.append({
            "cle": f"x{ligne['id']}", "id": ligne["id"], "nom": ligne["libelle"],
            "rayon": ligne["rayon"], "quantite": "", "recettes": [], "placard": False,
            "recherche": (connu["recherche"] if connu and connu["recherche"] else ligne["libelle"]),
            "extra": True, "hors_saison": False,
        })

    etats = {
        l["cle"]: l for l in conn.execute("SELECT * FROM courses_etats WHERE semaine = ?", (cle_semaine,))
    }
    for article in articles:
        article.setdefault("extra", False)
        etat = etats.get(article["cle"])
        valide = etat is not None and etat["signature"] == article["quantite"]
        article["coche"] = bool(etat["coche"]) if valide else False
        article["auchan"] = etat["auchan"] if valide else ""
        article["auchan_produit"] = etat["auchan_produit"] if valide else ""

    rang = {nom: i for i, nom in enumerate(reg["ordre_rayons"])}
    groupes = defaultdict(list)
    placard = []
    for article in articles:
        (placard if article["placard"] else groupes[article["rayon"]]).append(article)
    rayons = [
        {"nom": nom, "articles": sorted(contenu, key=lambda a: normaliser(a["nom"]))}
        for nom, contenu in sorted(groupes.items(), key=lambda kv: rang.get(kv[0], len(rang)))
    ]
    a_acheter = [a for a in articles if not a["placard"]]
    return {
        "semaine": cle_semaine,
        "repas": repas,
        "rayons": rayons,
        "placard": sorted(placard, key=lambda a: normaliser(a["nom"])),
        "resume": {
            "articles": len(a_acheter),
            "coches": sum(a["coche"] for a in a_acheter),
            "introuvables": sum(a["auchan"] == "introuvable" for a in articles),
        },
        "magasin_auchan": reg["magasin_auchan"],
        "placard_vers_auchan": reg["placard_vers_auchan"],
    }


_CLE_ARTICLE = re.compile(r"^[ix]\d+$")


def modifier_etat(conn, semaine_, cle, signature="", coche=None, auchan=None, auchan_produit=None):
    cle_semaine = _cle_semaine(conn, semaine_)
    cle = _texte(cle, "Article", 20, requis=True)
    if not _CLE_ARTICLE.match(cle):
        raise ErreurDonnees("Article inconnu.")
    signature = _texte(signature, "Quantité", 300)
    ligne = conn.execute(
        "SELECT * FROM courses_etats WHERE semaine = ? AND cle = ?", (cle_semaine, cle)
    ).fetchone()
    etat = {"coche": 0, "auchan": "", "auchan_produit": ""}
    if ligne and ligne["signature"] == signature:
        etat = {"coche": ligne["coche"], "auchan": ligne["auchan"], "auchan_produit": ligne["auchan_produit"]}
    if coche is not None:
        etat["coche"] = int(_booleen(coche, "Coché"))
    if auchan is not None:
        if auchan not in ETATS_AUCHAN:
            raise ErreurDonnees(f"Statut Auchan inconnu : « {auchan} ».")
        etat["auchan"] = auchan
    if auchan_produit is not None:
        etat["auchan_produit"] = _texte(auchan_produit, "Produit Auchan", 300)
    conn.execute(
        "INSERT INTO courses_etats (semaine, cle, signature, coche, auchan, auchan_produit) "
        "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(semaine, cle) DO UPDATE SET "
        "signature = excluded.signature, coche = excluded.coche, "
        "auchan = excluded.auchan, auchan_produit = excluded.auchan_produit",
        (cle_semaine, cle, signature, etat["coche"], etat["auchan"], etat["auchan_produit"]),
    )


def enregistrer_resultats_auchan(conn, semaine_, resultats):
    """Résultats renvoyés par le script Auchan : ajoutés = cochés, introuvables signalés."""
    if not isinstance(resultats, list):
        raise ErreurDonnees("Résultats Auchan invalides.")
    bilan = {statut: 0 for statut in ETATS_AUCHAN if statut}
    for r in resultats:
        if not isinstance(r, dict):
            raise ErreurDonnees("Résultats Auchan invalides.")
        statut = r.get("statut")
        if statut not in bilan:
            raise ErreurDonnees(f"Statut Auchan inconnu : « {statut} ».")
        modifier_etat(
            conn, semaine_, r.get("cle"), r.get("signature") or "",
            coche=statut in ("ajoute", "deja"), auchan=statut, auchan_produit=r.get("produit") or "",
        )
        bilan[statut] += 1
    return bilan


def reinitialiser_courses(conn, semaine_, quoi):
    cle_semaine = _cle_semaine(conn, semaine_)
    if quoi == "coches":
        conn.execute("UPDATE courses_etats SET coche = 0 WHERE semaine = ?", (cle_semaine,))
    elif quoi == "auchan":
        conn.execute("UPDATE courses_etats SET auchan = '', auchan_produit = '' WHERE semaine = ?", (cle_semaine,))
    elif quoi == "tout":
        conn.execute("DELETE FROM courses_etats WHERE semaine = ?", (cle_semaine,))
    else:
        raise ErreurDonnees("Réinitialisation inconnue.")


def ajouter_extra(conn, semaine_, libelle, rayon=None):
    cle_semaine = _cle_semaine(conn, semaine_)
    libelle = nom_propre(_texte(libelle, "Article", 120, requis=True))
    if rayon is not None and rayon not in RAYONS:
        raise ErreurDonnees(f"Rayon inconnu : « {rayon} ».")
    if rayon is None:
        index = IndexIngredients(conn)
        iid = index.trouver(libelle)
        rayon = index.par_id[iid]["rayon"] if iid is not None else "Autres"
    curseur = conn.execute(
        "INSERT INTO courses_extras (semaine, libelle, rayon) VALUES (?, ?, ?)", (cle_semaine, libelle, rayon)
    )
    return {"id": curseur.lastrowid, "libelle": libelle, "rayon": rayon}


def supprimer_extra(conn, extra_id):
    if conn.execute("DELETE FROM courses_extras WHERE id = ?", (extra_id,)).rowcount == 0:
        raise ErreurDonnees("Cet article n'existe pas (ou plus).", 404)
    conn.execute("DELETE FROM courses_etats WHERE cle = ?", (f"x{extra_id}",))


# ---------------------------------------------------------------------------
# Sauvegarde : export, import, copie de la base
# ---------------------------------------------------------------------------

def exporter(conn):
    recettes = [
        {
            **{c: r[c] for c in _CHAMPS_RECETTE},
            "types": [t["nom"] for t in r["types"]],
            "ingredients": [
                {"nom": i["nom"], "quantite": i["quantite"], "unite": i["unite"], "precision": i["precision"]}
                for i in r["ingredients"]
            ],
        }
        for r in charger_recettes(conn)
    ]
    planning_ = [
        {"jour": l["jour"], "recette": l["nom"], "personnes": l["personnes"], "actif": bool(l["actif"])}
        for l in conn.execute(
            "SELECT p.jour, p.personnes, p.actif, r.nom FROM planning p "
            "LEFT JOIN recettes r ON r.id = p.recette_id ORDER BY p.jour"
        )
    ]
    return {
        "application": "Popote",
        "format": 1,
        "exporte_le": dt.datetime.now().isoformat(timespec="seconds"),
        "reglages": reglages(conn),
        "types": [t["nom"] for t in lister_types(conn)],
        "ingredients": [
            {k: i[k] for k in ("nom", "rayon", "mois", "placard", "recherche")} for i in lister_ingredients(conn)
        ],
        "recettes": recettes,
        "planning": planning_,
    }


def importer(conn, donnees, mode="ajouter"):
    """Importe un fichier exporté (ou une simple liste de recettes).

    « ajouter » : ajoute ce qui manque, sans toucher à l'existant (les recettes
    dont le nom existe déjà sont ignorées). « remplacer » : vide tout d'abord.
    """
    if not isinstance(donnees, dict):
        raise ErreurDonnees("Fichier invalide : un objet JSON est attendu.")
    if mode not in ("ajouter", "remplacer"):
        raise ErreurDonnees(f"Mode d'import inconnu : « {mode} ».")
    recettes = donnees.get("recettes") or []
    if not isinstance(recettes, list):
        raise ErreurDonnees("Fichier invalide : « recettes » doit être une liste.")

    bilan = {"types": 0, "ingredients": 0, "recettes": 0, "recettes_ignorees": 0, "planning": 0}
    if mode == "remplacer":
        for (rid,) in conn.execute("SELECT id FROM recettes").fetchall():
            _jeter_fichier(conn, rid)
        for table in ("courses_etats", "courses_extras", "semaines_verrouillees", "planning",
                      "recette_ingredients", "recette_types", "recettes", "types", "ingredients"):
            conn.execute(f"DELETE FROM {table}")
        if not donnees.get("ingredients"):
            inserer_referentiel(conn)
        if isinstance(donnees.get("reglages"), dict):
            for cle, valeur in donnees["reglages"].items():
                try:
                    modifier_reglages(conn, {cle: valeur})
                except ErreurDonnees:
                    pass

    for nom in donnees.get("types") or []:
        if isinstance(nom, str) and nom.strip() and not _type_existant(conn, nom):
            creer_type(conn, nom)
            bilan["types"] += 1

    index = IndexIngredients(conn)
    for ing in donnees.get("ingredients") or []:
        try:
            v = _valider_ingredient(ing)
        except ErreurDonnees:
            continue
        if index.trouver(v["nom"]) is not None:
            continue
        curseur = conn.execute(
            "INSERT INTO ingredients (nom, cle, rayon, mois, placard, recherche) VALUES (?, ?, ?, ?, ?, ?)",
            (v["nom"], cle_ingredient(v["nom"]), v["rayon"], _mois_texte(v["mois"]), int(v["placard"]), v["recherche"]),
        )
        index._ajouter({"id": curseur.lastrowid, "nom": v["nom"], "cle": cle_ingredient(v["nom"]),
                        "rayon": v["rayon"], "recherche": v["recherche"]})
        bilan["ingredients"] += 1

    existantes = {normaliser(l["nom"]) for l in conn.execute("SELECT nom FROM recettes")}
    for n, r in enumerate(recettes, 1):
        if not isinstance(r, dict):
            raise ErreurDonnees(f"Recette n° {n} invalide.")
        cle = normaliser(r.get("nom") or "")
        if cle in existantes:
            bilan["recettes_ignorees"] += 1
            continue
        try:
            enregistrer_recette(conn, r, souple=True)
        except ErreurDonnees as erreur:
            raise ErreurDonnees(f"Recette n° {n} (« {r.get('nom')} ») : {erreur.message}") from None
        existantes.add(cle)
        bilan["recettes"] += 1

    ids_recettes = {normaliser(l["nom"]): l["id"] for l in conn.execute("SELECT id, nom FROM recettes")}
    for p in donnees.get("planning") or []:
        if not isinstance(p, dict):
            continue
        try:
            jour = lire_date(p.get("jour"))
        except ErreurDonnees:
            continue
        if conn.execute("SELECT 1 FROM planning WHERE jour = ?", (jour.isoformat(),)).fetchone():
            continue
        personnes = p.get("personnes")
        if not (isinstance(personnes, int) and not isinstance(personnes, bool) and 1 <= personnes <= 50):
            personnes = None
        conn.execute(
            "INSERT INTO planning (jour, recette_id, personnes, actif) VALUES (?, ?, ?, ?)",
            (jour.isoformat(), ids_recettes.get(normaliser(p.get("recette") or "")),
             personnes, int(p.get("actif", True) is not False)),
        )
        bilan["planning"] += 1
    return bilan


def copie_sqlite(conn):
    """Copie cohérente de la base, en un seul fichier (sans journal WAL)."""
    with tempfile.TemporaryDirectory() as dossier:
        chemin = os.path.join(dossier, "popote.db")
        destination = sqlite3.connect(chemin)
        try:
            conn.backup(destination)
            destination.execute("PRAGMA journal_mode = DELETE")
        finally:
            destination.close()
        with open(chemin, "rb") as fichier:
            return fichier.read()
