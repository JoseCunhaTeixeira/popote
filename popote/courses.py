"""Liste de courses : additionne les ingrédients des recettes de la semaine.

Les quantités sont ramenées au nombre de personnes de chaque repas, puis
additionnées par ingrédient : les masses ensemble (g, kg), les volumes
ensemble (ml, cl, l), les autres unités chacune de leur côté
(« 600 g + 2 » si une recette compte en grammes et l'autre en pièces).
"""

import math

from .referentiel import RANG_UNITE, libelle_unite
from .texte import arrondi_demi_superieur, nombre_fr, normaliser

_MASSES = {"g": 1.0, "kg": 1000.0}
_VOLUMES = {"ml": 1.0, "cl": 10.0, "l": 1000.0}
# Unités de mesure (pas d'achat) : on garde les demis. Pour les autres
# (pièces, boîtes, rouleaux…), on achète des unités entières.
_MESURES = {"c. à soupe", "c. à café", "pincée", "verre", "poignée"}


def _arrondi(valeur, pas):
    return math.floor(valeur / pas + 0.5) * pas


def formater_masse(grammes):
    if grammes >= 1000:
        return f"{nombre_fr(_arrondi(grammes, 10) / 1000, 2)} kg"
    if grammes >= 100:
        return f"{nombre_fr(_arrondi(grammes, 5), 0)} g"
    if grammes >= 10:
        return f"{nombre_fr(_arrondi(grammes, 1), 0)} g"
    return f"{nombre_fr(grammes, 1)} g"


def formater_volume(ml):
    if ml >= 1000:
        return f"{nombre_fr(_arrondi(ml, 10) / 1000, 2)} l"
    if ml >= 100:
        return f"{nombre_fr(_arrondi(ml / 10, 1), 0)} cl"
    if ml >= 10:
        return f"{nombre_fr(ml / 10, 1)} cl"
    return f"{nombre_fr(ml, 1)} ml"


def formater_unite(quantite, code):
    if code in _MESURES:
        q = arrondi_demi_superieur(quantite)
    else:
        q = float(math.ceil(quantite - 1e-9))
    nombre = nombre_fr(q, 1)
    return nombre if code == "" else f"{nombre} {libelle_unite(code, q)}"


def formater_quantite(masse, volume, autres):
    parties = []
    if masse > 0:
        parties.append(formater_masse(masse))
    if volume > 0:
        parties.append(formater_volume(volume))
    for code in sorted(autres, key=lambda c: RANG_UNITE.get(c, 99)):
        if autres[code] > 0:
            parties.append(formater_unite(autres[code], code))
    return " + ".join(parties)


def agreger(lignes, ordre_rayons):
    """Regroupe les lignes d'ingrédients en articles de courses.

    Chaque ligne : {ingredient_id, nom, rayon, placard, recherche,
    quantite (float|None), unite, facteur, recette}.
    Renvoie une liste d'articles triés par rayon puis par nom.
    """
    articles = {}
    for ligne in lignes:
        iid = ligne["ingredient_id"]
        article = articles.get(iid)
        if article is None:
            article = articles[iid] = {
                "cle": f"i{iid}",
                "ingredient_id": iid,
                "nom": ligne["nom"],
                "rayon": ligne["rayon"],
                "placard": bool(ligne["placard"]),
                "recherche": ligne["recherche"] or ligne["nom"],
                "mois": ligne.get("mois") or [],
                "_masse": 0.0,
                "_volume": 0.0,
                "_autres": {},
                "recettes": [],
            }
        if ligne["recette"] not in article["recettes"]:
            article["recettes"].append(ligne["recette"])
        quantite = ligne["quantite"]
        if quantite is None:
            continue
        quantite *= ligne["facteur"]
        unite = ligne["unite"]
        if unite in _MASSES:
            article["_masse"] += quantite * _MASSES[unite]
        elif unite in _VOLUMES:
            article["_volume"] += quantite * _VOLUMES[unite]
        else:
            article["_autres"][unite] = article["_autres"].get(unite, 0.0) + quantite

    rang = {nom: i for i, nom in enumerate(ordre_rayons)}
    resultat = []
    for article in articles.values():
        article["quantite"] = formater_quantite(
            article.pop("_masse"), article.pop("_volume"), article.pop("_autres")
        )
        resultat.append(article)
    resultat.sort(key=lambda a: (rang.get(a["rayon"], len(rang)), normaliser(a["nom"])))
    return resultat
