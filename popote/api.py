"""Routes de l'API JSON (/api/…)."""

import datetime as dt

from . import __version__, depot, fichiers
from .db import lire_meta
from .http_outils import ErreurHttp, Reponse, Routeur
from .referentiel import CATEGORIES, FREQUENCES, MOIS, UNITES

routeur = Routeur()
route = routeur.route


def _jour(valeur):
    """Date demandée (aujourd'hui par défaut) ; la semaine est calculée par depot."""
    return depot.lire_date(valeur) if valeur else dt.date.today()


def _cree(donnees):
    return Reponse.json(donnees, 201)


# --- Général ---------------------------------------------------------------

@route("GET", "/api/sante")
def sante(req, conn):
    conn.execute("SELECT 1")
    return {"ok": True, "version": __version__}


@route("GET", "/api/meta")
def meta(req, conn):
    reg = depot.reglages(conn)
    (total,) = conn.execute("SELECT COUNT(*) FROM recettes").fetchone()
    return {
        "version": __version__,
        "rayons": reg["ordre_rayons"],
        "categories": CATEGORIES,
        "unites": [{"code": c, "singulier": s, "pluriel": p} for c, s, p in UNITES],
        "frequences": list(FREQUENCES),
        "mois": MOIS,
        "types": depot.lister_types(conn),
        "reglages": reg,
        "nb_recettes": total,
    }


@route("GET", "/api/reglages")
def lire_reglages(req, conn):
    return depot.reglages(conn)


@route("PUT", "/api/reglages")
def modifier_reglages(req, conn):
    return depot.modifier_reglages(conn, req.objet())


# --- Types de recettes -------------------------------------------------------

@route("GET", "/api/types")
def lister_types(req, conn):
    return depot.lister_types(conn)


@route("POST", "/api/types")
def creer_type(req, conn):
    return _cree(depot.creer_type(conn, req.objet().get("nom")))


@route("PUT", "/api/types/{id}")
def renommer_type(req, conn, id):
    depot.renommer_type(conn, id, req.objet().get("nom"))
    return depot.lister_types(conn)


@route("DELETE", "/api/types/{id}")
def supprimer_type(req, conn, id):
    depot.supprimer_type(conn, id)


# --- Ingrédients et saisons --------------------------------------------------

@route("GET", "/api/ingredients")
def lister_ingredients(req, conn):
    return depot.lister_ingredients(conn)


@route("POST", "/api/ingredients")
def creer_ingredient(req, conn):
    return _cree(depot.creer_ingredient(conn, req.objet()))


@route("PUT", "/api/ingredients/{id}")
def modifier_ingredient(req, conn, id):
    return depot.modifier_ingredient(conn, id, req.objet())


@route("DELETE", "/api/ingredients/{id}")
def supprimer_ingredient(req, conn, id):
    depot.supprimer_ingredient(conn, id)


@route("POST", "/api/ingredients/{id}/fusionner")
def fusionner_ingredient(req, conn, id):
    cible = req.objet().get("cible_id")
    if not isinstance(cible, int) or isinstance(cible, bool):
        raise ErreurHttp(400, "Indiquez l'ingrédient à conserver.")
    return depot.fusionner_ingredients(conn, id, cible)


@route("GET", "/api/saison")
def saison(req, conn):
    mois = req.arg_entier("mois", dt.date.today().month)
    if not 1 <= mois <= 12:
        raise ErreurHttp(400, "Le mois va de 1 à 12.")
    return depot.produits_de_saison(conn, mois)


@route("POST", "/api/analyse-ingredients")
def analyser_ingredients(req, conn):
    return {"lignes": depot.analyser_ingredients(conn, req.objet().get("texte"))}


# --- Recettes ---------------------------------------------------------------

@route("GET", "/api/recettes")
def rechercher_recettes(req, conn):
    mois = req.arg_entier("mois")
    if mois is not None and not 1 <= mois <= 12:
        raise ErreurHttp(400, "Le mois va de 1 à 12.")
    return depot.rechercher_recettes(
        conn,
        q=req.arg("q", ""),
        types=req.arg_entiers("types"),
        categorie=req.arg("categorie", ""),
        saison=req.arg_booleen("saison"),
        mois=mois,
        produits=req.arg_entiers("produits"),
        frequence=req.arg("frequence", ""),
        temps_max=req.arg_entier("temps_max"),
    )


@route("GET", "/api/recettes/{id}")
def lire_recette(req, conn, id):
    return depot.recette(conn, id)


@route("POST", "/api/recettes")
def creer_recette(req, conn):
    rid = depot.enregistrer_recette(conn, req.objet())
    return _cree(depot.recette(conn, rid))


@route("PUT", "/api/recettes/{id}")
def modifier_recette(req, conn, id):
    depot.enregistrer_recette(conn, req.objet(), recette_id=id)
    return depot.recette(conn, id)


@route("DELETE", "/api/recettes/{id}")
def supprimer_recette(req, conn, id):
    depot.supprimer_recette(conn, id)


@route("POST", "/api/recettes/{id}/dupliquer")
def dupliquer_recette(req, conn, id):
    return _cree(depot.recette(conn, depot.dupliquer_recette(conn, id)))


@route("PUT", "/api/recettes/{id}/frequence")
def changer_frequence(req, conn, id):
    depot.changer_frequence(conn, id, req.objet().get("frequence"))
    return {"id": id, "frequence": req.objet().get("frequence")}


# --- Planning ---------------------------------------------------------------

@route("GET", "/api/planning")
def lire_planning(req, conn):
    reg = depot.reglages(conn)
    return depot.semaine_json(conn, depot.semaine(conn, _jour(req.arg("semaine")), reg), reg)


@route("GET", "/api/planning/frise")
def frise(req, conn):
    nb = req.arg_entier("semaines", 13)
    return depot.frise(conn, _jour(req.arg("debut")), max(1, min(nb, 260)))


@route("PUT", "/api/planning/{jour}")
def modifier_jour(req, conn, jour):
    depot.modifier_jour(conn, jour, req.objet())
    reg = depot.reglages(conn)
    return depot.semaine_json(conn, depot.semaine(conn, _jour(jour), reg), reg)


@route("POST", "/api/planning/echanger")
def echanger_jours(req, conn):
    corps = req.objet()
    return depot.echanger_jours(conn, corps.get("jour"), corps.get("avec"))


@route("POST", "/api/planning/tirage")
def tirage(req, conn):
    corps = req.objet()
    return depot.tirer_semaine(
        conn,
        _jour(corps.get("semaine")),
        filtres=corps.get("filtres"),
        mode=corps.get("mode", "completer"),
        jour_cible=corps.get("jour"),
    )


@route("POST", "/api/planning/copier")
def copier_semaine(req, conn):
    corps = req.objet()
    return depot.copier_semaine(conn, corps.get("source"), corps.get("cible"))


@route("POST", "/api/planning/vider")
def vider_semaine(req, conn):
    return depot.vider_semaine(conn, depot.lire_date(req.objet().get("semaine")))


@route("POST", "/api/planning/verrou")
def verrouiller_semaine(req, conn):
    corps = req.objet()
    return depot.verrouiller_semaine(conn, depot.lire_date(corps.get("semaine")), corps.get("verrouillee"))


@route("GET", "/api/historique")
def historique(req, conn):
    limite = req.arg_entier("limite", 52)
    return depot.historique(conn, max(1, min(limite, 520)))


# --- Courses ----------------------------------------------------------------

@route("GET", "/api/courses")
def lire_courses(req, conn):
    return depot.liste_courses(conn, _jour(req.arg("semaine")))


@route("PUT", "/api/courses/etat")
def modifier_etat(req, conn):
    corps = req.objet()
    depot.modifier_etat(
        conn, corps.get("semaine"), corps.get("cle"), corps.get("signature") or "",
        coche=corps.get("coche"), auchan=corps.get("auchan"),
    )
    return {"ok": True}


@route("POST", "/api/courses/auchan")
def resultats_auchan(req, conn):
    corps = req.objet()
    return depot.enregistrer_resultats_auchan(conn, corps.get("semaine"), corps.get("resultats"))


@route("POST", "/api/courses/reinitialiser")
def reinitialiser_courses(req, conn):
    corps = req.objet()
    depot.reinitialiser_courses(conn, corps.get("semaine"), corps.get("quoi"))
    return {"ok": True}


@route("POST", "/api/courses/extras")
def ajouter_extra(req, conn):
    corps = req.objet()
    return _cree(depot.ajouter_extra(conn, corps.get("semaine"), corps.get("libelle"), corps.get("rayon")))


@route("DELETE", "/api/courses/extras/{id}")
def supprimer_extra(req, conn, id):
    depot.supprimer_extra(conn, id)


# --- Données ----------------------------------------------------------------

def _piece_jointe(nom):
    return {"Content-Disposition": f'attachment; filename="{nom}"', "Cache-Control": "no-store"}


@route("GET", "/api/export")
def exporter(req, conn):
    nom = f"popote-{dt.date.today().isoformat()}.json"
    return Reponse.json(depot.exporter(conn), entetes=_piece_jointe(nom))


@route("GET", "/api/sauvegarde.sqlite")
def sauvegarde(req, conn):
    nom = f"popote-{dt.date.today().isoformat()}.db"
    return Reponse(depot.copie_sqlite(conn), 200, "application/vnd.sqlite3", _piece_jointe(nom))


@route("POST", "/api/import")
def importer(req, conn):
    corps = req.objet()
    return depot.importer(conn, corps.get("donnees"), corps.get("mode", "ajouter"))


@route("GET", "/api/fichiers")
def etat_fichiers(req, conn):
    return {
        "dossier": str(fichiers.DOSSIER) if fichiers.actif() else None,
        "synchro": lire_meta(conn, "synchro_fichiers"),
    }


@route("POST", "/api/fichiers/synchroniser")
def synchroniser_fichiers(req, conn):
    return depot.synchroniser_fichiers(conn)
