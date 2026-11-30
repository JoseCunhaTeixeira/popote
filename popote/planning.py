"""Tirage au sort des recettes de la semaine.

Fonctions pures : elles reçoivent des recettes déjà chargées (dicts produits
par depot.charger_recettes) et ne touchent pas à la base.

Pour chaque jour à remplir (dans un ordre aléatoire) :

Filtres stricts
    catégories du tirage, types choisis, temps maximum, recettes bloquées
    (fréquence « jamais ») et, en mode saison « strict », recettes hors saison.

Préférences (appliquées seulement s'il reste au moins une recette)
    1. pas deux fois la même recette dans la semaine ;
    2. jamais deux semaines de suite : une recette prévue la semaine d'avant
       ou la semaine d'après est écartée ;
    3. fruits et légumes « à cuisiner » : chaque produit choisi doit
       apparaître au moins une fois dans la semaine ;
    4. équilibre « au plus » : un type qui a atteint son maximum est évité ;
    5. équilibre « au moins » : quand il ne reste plus assez de jours pour
       l'atteindre, seules les recettes du type manquant restent.

Tirage pondéré
    fréquence (souvent ×3, rarement ×0,3) × saison « de préférence » (une
    recette hors saison a quatre fois moins de chances) × récence (un plat
    servi il y a peu devient improbable, puis redevient normal au bout du
    délai) × variété (plus un plat ressemble à ceux déjà prévus dans la
    semaine, moins il a de chances) × bonus pour les types qui manquent
    encore à l'équilibre.

La variété compare les plats deux à deux, par la part de types qu'ils ont en
commun (indice de Jaccard) : une recette n'est ni désavantagée parce qu'elle a
beaucoup de types, ni favorisée parce qu'elle en a peu.
"""

import random
from collections import Counter

from .referentiel import FREQUENCES, MODES_SAISON

PENALITE_TYPE = 0.35        # chances d'un plat de mêmes types qu'un plat déjà prévu dans la semaine
BONUS_OBJECTIF = 1.5
RECENCE_MIN = 0.03
FACTEUR_HORS_SAISON = 0.25  # saison « de préférence »
JOURS_VOISINS = 7           # un repas à 7 jours ou moins de la semaine est dans celle d'avant ou d'après


def temps_total(recette):
    total = (recette.get("temps_preparation") or 0) + (recette.get("temps_cuisson") or 0)
    return total or None


def hors_saison(recette, mois):
    """Noms des ingrédients de la recette qui ne sont pas de saison ce mois-ci."""
    return [
        ing["nom"] for ing in recette["ingredients"]
        if ing["mois"] and mois not in ing["mois"]
    ]


def est_de_saison(recette, mois):
    return not hors_saison(recette, mois)


def mois_ideaux(recette):
    """Mois où tous les fruits et légumes de la recette sont de saison,
    ou None si la recette n'en contient aucun avec une saison."""
    mois = None
    for ing in recette["ingredients"]:
        if ing["mois"]:
            mois = set(ing["mois"]) if mois is None else mois & set(ing["mois"])
    return sorted(mois) if mois is not None else None


def ids_types(recette):
    return {t["id"] for t in recette["types"]}


def ids_ingredients(recette):
    return {ing["ingredient_id"] for ing in recette["ingredients"]}


def ressemblance(types_a, types_b):
    """Part des types en commun (indice de Jaccard) : 1 pour deux plats de mêmes types, 0 sans type commun."""
    tous = types_a | types_b
    return len(types_a & types_b) / len(tous) if tous else 0.0


def facteur_recence(ecart, delai_jours):
    """1 pour un plat pas servi depuis longtemps, presque 0 pour un plat d'hier."""
    if ecart is None or delai_jours <= 0 or ecart >= delai_jours:
        return 1.0
    return max(RECENCE_MIN, (ecart / delai_jours) ** 2)


def mode_saison(filtres, reglages):
    mode = filtres.get("saison") or reglages.get("saison") or "prefere"
    return mode if mode in MODES_SAISON else "prefere"


def candidats(recettes, jour, filtres, reglages):
    """Recettes possibles pour une date donnée (filtres stricts)."""
    categories = set(reglages.get("categories_tirage") or [])
    types = set(filtres.get("types") or [])
    strict = mode_saison(filtres, reglages) == "strict"
    week_end = jour.weekday() >= 5
    temps_max = reglages.get("temps_max_weekend" if week_end else "temps_max_semaine")

    resultat = []
    for recette in recettes:
        if FREQUENCES.get(recette["frequence"], 1.0) <= 0:
            continue
        if categories and recette["categorie"] not in categories:
            continue
        if types and not (ids_types(recette) & types):
            continue
        if strict and not est_de_saison(recette, jour.month):
            continue
        duree = temps_total(recette)
        if temps_max and duree and duree > temps_max:
            continue
        resultat.append(recette)
    return resultat


def _preferer(pool, condition):
    retenues = [r for r in pool if condition(r)]
    return retenues or pool


def _manques(objectifs, comptes):
    return {
        o["type_id"]: o["min"] - comptes[o["type_id"]]
        for o in objectifs
        if o.get("min") and comptes[o["type_id"]] < o["min"]
    }


def choisir(possibles, deja, jour=None, produits=frozenset(), recences=None, delai_jours=0,
            objectifs=(), restants=1, saison="prefere", varier=True, voisines=frozenset(), rng=random):
    """Choisit une recette parmi `possibles` pour `jour`.

    `deja` : recettes déjà prévues dans la semaine.
    `recences` : {recette_id: jours d'écart avec le repas le plus proche hors de la semaine}.
    `voisines` : recettes prévues la semaine d'avant ou d'après, écartées s'il en reste d'autres.
    `restants` : nombre de jours encore à remplir, celui-ci compris.
    Renvoie (recette, repetee) ; recette vaut None s'il n'y a aucun candidat.
    """
    if not possibles:
        return None, False

    deja_ids = {r["id"] for r in deja}
    pool = [r for r in possibles if r["id"] not in deja_ids]
    repetee = not pool
    if repetee:
        pool = list(possibles)
    if voisines:
        pool = _preferer(pool, lambda r: r["id"] not in voisines)

    if produits:
        couverts = set()
        for r in deja:
            couverts |= ids_ingredients(r)
        manquants = set(produits) - couverts
        if manquants:
            scores = {r["id"]: len(ids_ingredients(r) & manquants) for r in pool}
            meilleur = max(scores.values())
            if meilleur:
                pool = [r for r in pool if scores[r["id"]] == meilleur]

    comptes = Counter(t for r in deja for t in ids_types(r))
    plafonds = {
        o["type_id"] for o in objectifs
        if o.get("max") is not None and comptes[o["type_id"]] >= o["max"]
    }
    if plafonds:
        pool = _preferer(pool, lambda r: not (ids_types(r) & plafonds))

    manques = _manques(objectifs, comptes)
    if manques and sum(manques.values()) >= restants:
        pool = _preferer(pool, lambda r: bool(ids_types(r) & set(manques)))

    recences = recences or {}
    # Les types qui manquent encore à l'équilibre ne rendent pas deux plats « semblables ».
    a_atteindre = set(manques)
    types_deja = [ids_types(r) - a_atteindre for r in deja]
    poids = []
    for r in pool:
        types_r = ids_types(r)
        p = FREQUENCES.get(r["frequence"], 1.0)
        if saison == "prefere" and jour is not None and not est_de_saison(r, jour.month):
            p *= FACTEUR_HORS_SAISON
        p *= facteur_recence(recences.get(r["id"]), delai_jours)
        if varier:
            p *= PENALITE_TYPE ** sum(ressemblance(types_r - a_atteindre, t) for t in types_deja)
        p *= 1 + BONUS_OBJECTIF * len(types_r & a_atteindre)
        poids.append(p)
    return rng.choices(pool, weights=poids, k=1)[0], repetee


def equilibre(recettes_semaine, objectifs, noms_types):
    """Où en est la semaine par rapport aux objectifs d'équilibre."""
    comptes = Counter(t for r in recettes_semaine for t in ids_types(r))
    resultat = []
    for o in objectifs:
        if o["type_id"] not in noms_types:
            continue
        n = comptes[o["type_id"]]
        resultat.append({
            "type_id": o["type_id"],
            "type": noms_types[o["type_id"]],
            "min": o.get("min"),
            "max": o.get("max"),
            "compte": n,
            "ok": (not o.get("min") or n >= o["min"]) and (o.get("max") is None or n <= o["max"]),
        })
    return resultat


def tirer(jours, recettes, filtres, reglages, recences=None, mode="completer",
          jour_cible=None, noms_ingredients=None, noms_types=None, rng=random):
    """Tire au sort les recettes d'une semaine.

    `jours` : liste de dicts {date, actif, fixe, recette (dict|None)}.
    `mode` : « completer » (jours vides seulement), « tout » (tous les jours
    sauf ceux choisis à la main) ou « jour » (seulement `jour_cible`, avec
    une autre recette qu'avant).
    Renvoie (choix, avertissements) où `choix` associe chaque date tirée à
    la recette choisie (ou None si aucune ne convient).
    """
    actifs = [j for j in jours if j["actif"]]
    if mode == "jour":
        cibles = [j for j in actifs if j["date"] == jour_cible]
    elif mode == "tout":
        cibles = [j for j in actifs if not j.get("fixe")]
    else:
        cibles = [j for j in actifs if j["recette"] is None]
    dates_cibles = {j["date"] for j in cibles}

    deja = [j["recette"] for j in actifs if j["recette"] is not None and j["date"] not in dates_cibles]
    produits = set(filtres.get("produits") or [])
    saison = mode_saison(filtres, reglages)
    objectifs = reglages.get("objectifs") or []
    delai_jours = 7 * (reglages.get("delai_repetition") or 0)
    varier = reglages.get("varier_types", True)
    recences = recences or {}
    voisines = {rid for rid, ecart in recences.items() if ecart <= JOURS_VOISINS}

    ordre = sorted(cibles, key=lambda j: j["date"])
    rng.shuffle(ordre)
    choix, vides, repetees, consecutives = {}, [], [], []
    for rang, jour in enumerate(ordre):
        possibles = candidats(recettes, jour["date"], filtres, reglages)
        if mode == "jour" and jour["recette"] is not None:
            possibles = [r for r in possibles if r["id"] != jour["recette"]["id"]] or possibles
        recette, repetee = choisir(
            possibles, deja, jour=jour["date"], produits=produits, recences=recences,
            delai_jours=delai_jours, objectifs=objectifs,
            restants=99 if mode == "jour" else len(ordre) - rang,
            saison=saison, varier=varier, voisines=voisines, rng=rng,
        )
        choix[jour["date"]] = recette
        if recette is None:
            vides.append(jour["date"])
            continue
        deja.append(recette)
        if repetee and recette["nom"] not in repetees:
            repetees.append(recette["nom"])
        if recette["id"] in voisines and recette["nom"] not in consecutives:
            consecutives.append(recette["nom"])

    avertissements = []
    if vides:
        n = len(vides)
        debut = "1 jour reste vide" if n == 1 else f"{n} jours restent vides"
        avertissements.append(
            f"{debut} : aucune recette ne correspond aux filtres. "
            "Élargissez les types, assouplissez la saison ou ajoutez des recettes."
        )
    if repetees:
        avertissements.append(
            "Pas assez de recettes différentes : "
            + ", ".join(f"« {nom} »" for nom in repetees)
            + (" revient" if len(repetees) == 1 else " reviennent")
            + " plusieurs fois dans la semaine."
        )
    if consecutives:
        avertissements.append(
            "Pas assez d'autres recettes qui conviennent : "
            + ", ".join(f"« {nom} »" for nom in consecutives)
            + (" revient" if len(consecutives) == 1 else " reviennent")
            + " deux semaines de suite."
        )
    if produits:
        utilises = set()
        for r in deja:
            utilises |= ids_ingredients(r)
        manquants = produits - utilises
        if manquants:
            noms = dict(noms_ingredients or {})
            for r in recettes:
                for ing in r["ingredients"]:
                    noms.setdefault(ing["ingredient_id"], ing["nom"])
            libelles = sorted(noms.get(i, f"produit n° {i}") for i in manquants)
            avertissements.append("Aucune recette retenue n'utilise : " + ", ".join(libelles) + ".")
    if mode != "jour" and objectifs:
        for etat in equilibre(deja, objectifs, noms_types or {}):
            if etat["min"] and etat["compte"] < etat["min"]:
                avertissements.append(
                    f"Équilibre : {etat['type']} {etat['compte']} fois au lieu d'au moins "
                    f"{etat['min']} (pas assez de recettes de ce type qui conviennent)."
                )
            elif etat["max"] is not None and etat["compte"] > etat["max"]:
                avertissements.append(
                    f"Équilibre : {etat['type']} {etat['compte']} fois au lieu de {etat['max']} au plus "
                    "(pas assez d'autres recettes qui conviennent)."
                )
    return choix, avertissements
