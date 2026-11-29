"""Recettes en fichiers : data/recettes/*.json.

Chaque recette existe aussi sous forme d'un fichier JSON lisible, qu'on peut
écrire à la main en copiant un exemple. Popote lit ces fichiers au démarrage
(et sur demande depuis Réglages) : un nouveau fichier ajoute une recette, un
fichier modifié met la sienne à jour. Dans l'autre sens, une recette ajoutée
ou modifiée dans l'application est réécrite dans son fichier, et une recette
supprimée part dans data/recettes/corbeille/.

Les fichiers dont le nom commence par « _ » sont ignorés (modèle, brouillons).
Ce module ne touche pas à la base : depot.py s'en charge.
"""

import datetime as dt
import hashlib
import json
import os
import re
import sys
from pathlib import Path

from .texte import analyser_ligne, normaliser

DOSSIER = None


def configurer(dossier):
    global DOSSIER
    DOSSIER = Path(dossier).resolve() if dossier else None
    if DOSSIER is not None:
        DOSSIER.mkdir(parents=True, exist_ok=True)


def actif():
    return DOSSIER is not None


def empreinte(contenu):
    return hashlib.sha256(contenu).hexdigest()


def slug(nom):
    texte = re.sub(r"[^a-z0-9]+", "-", normaliser(nom)).strip("-")
    return texte[:80].rstrip("-") or "recette"


def lister():
    """[(nom de fichier, contenu)] des recettes du dossier, triés par nom."""
    if DOSSIER is None:
        return []
    resultat = []
    for chemin in sorted(DOSSIER.glob("*.json")):
        if chemin.name.startswith("_") or not chemin.is_file():
            continue
        resultat.append((chemin.name, chemin.read_bytes()))
    return resultat


def existe(nom_fichier):
    return DOSSIER is not None and (DOSSIER / nom_fichier).is_file()


def nom_libre(nom_recette, utilises):
    base = slug(nom_recette)
    candidat, n = f"{base}.json", 2
    while candidat in utilises or existe(candidat):
        candidat, n = f"{base}-{n}.json", n + 1
    return candidat


def _nombre(valeur):
    if isinstance(valeur, float) and valeur.is_integer():
        return int(valeur)
    return valeur


def vers_fichier(recette):
    """Recette complète (depot.recette) → dict prêt à écrire."""
    ingredients = []
    for ing in recette["ingredients"]:
        ligne = {}
        if ing["quantite"] is not None:
            ligne["quantite"] = _nombre(ing["quantite"])
        if ing["unite"]:
            ligne["unite"] = ing["unite"]
        ligne["nom"] = ing["nom"]
        if ing["precision"]:
            ligne["precision"] = ing["precision"]
        ingredients.append(ligne)
    donnees = {
        "nom": recette["nom"],
        "categorie": recette["categorie"],
        "types": [t["nom"] for t in recette["types"]],
        "portions": recette["portions"],
        "temps_preparation": recette["temps_preparation"],
        "temps_cuisson": recette["temps_cuisson"],
        "frequence": recette["frequence"],
        "description": recette["description"],
        "ingredients": ingredients,
        "etapes": [e for e in recette["etapes"].splitlines() if e.strip()],
        "notes": recette["notes"],
    }
    if recette.get("source"):
        donnees["source"] = recette["source"]
    if recette.get("exemple"):
        donnees["exemple"] = True
    return donnees


def serialiser(donnees):
    """JSON lisible : un ingrédient et une étape par ligne."""
    lignes = ["{"]
    elements = list(donnees.items())
    for i, (cle, valeur) in enumerate(elements):
        fin = "," if i < len(elements) - 1 else ""
        if cle in ("ingredients", "etapes") and valeur:
            lignes.append(f"  {json.dumps(cle)}: [")
            for j, element in enumerate(valeur):
                lignes.append("    " + json.dumps(element, ensure_ascii=False) + ("," if j < len(valeur) - 1 else ""))
            lignes.append("  ]" + fin)
        else:
            lignes.append(f"  {json.dumps(cle)}: {json.dumps(valeur, ensure_ascii=False)}{fin}")
    lignes.append("}")
    return ("\n".join(lignes) + "\n").encode("utf-8")


class FichierInvalide(Exception):
    pass


def lire(contenu):
    """Contenu d'un fichier → dict au format de depot.enregistrer_recette."""
    try:
        donnees = json.loads(contenu.decode("utf-8-sig"))
    except UnicodeDecodeError:
        raise FichierInvalide("le fichier doit être enregistré en UTF-8.") from None
    except json.JSONDecodeError as erreur:
        raise FichierInvalide(
            f"JSON invalide ligne {erreur.lineno}, colonne {erreur.colno} : {erreur.msg}. "
            "Vérifiez les virgules et les guillemets."
        ) from None
    if not isinstance(donnees, dict):
        raise FichierInvalide("le fichier doit contenir un objet JSON { … }.")
    recette = dict(donnees)
    lignes = []
    for n, ingredient in enumerate(donnees.get("ingredients") or [], 1):
        if isinstance(ingredient, str):
            lignes.extend(analyser_ligne(ingredient))
        elif isinstance(ingredient, dict):
            lignes.append(ingredient)
        else:
            raise FichierInvalide(f"ingrédient n° {n} : un texte ou un objet est attendu.")
    recette["ingredients"] = lignes
    etapes = donnees.get("etapes")
    if isinstance(etapes, list):
        recette["etapes"] = "\n".join(str(e).strip() for e in etapes if str(e).strip())
    elif etapes is not None and not isinstance(etapes, str):
        raise FichierInvalide("« etapes » doit être une liste de textes.")
    return recette


def differer(conn, tache):
    """Exécute `tache` après la validation de la transaction (ou tout de suite)."""
    file = getattr(conn, "apres_validation", None)
    if file is None:
        tache()
    else:
        file.append(tache)


def _ecrire_atomique(chemin, contenu):
    temporaire = chemin.with_name(f".{chemin.name}.tmp")
    temporaire.write_bytes(contenu)
    os.replace(temporaire, chemin)


def _corbeille(nom_fichier, motif):
    source = DOSSIER / nom_fichier
    if not source.exists():
        return
    dossier = DOSSIER / "corbeille"
    dossier.mkdir(exist_ok=True)
    horodatage = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    destination = dossier / f"{source.stem}.{motif}-{horodatage}.json"
    os.replace(source, destination)


def ecrire(nom_fichier, contenu, empreinte_connue="", ancien=None):
    """Écrit une recette. Si le fichier a été modifié à la main entre-temps,
    l'ancienne version est d'abord mise à la corbeille."""
    if DOSSIER is None:
        return
    chemin = DOSSIER / nom_fichier
    if chemin.exists():
        actuelle = empreinte(chemin.read_bytes())
        if actuelle not in (empreinte_connue, empreinte(contenu)):
            _corbeille(nom_fichier, "modifie-a-la-main")
            print(f"{nom_fichier} : version modifiée à la main mise à la corbeille.", file=sys.stderr)
    _ecrire_atomique(chemin, contenu)
    if ancien and ancien != nom_fichier:
        (DOSSIER / ancien).unlink(missing_ok=True)


def jeter(nom_fichier):
    if DOSSIER is not None and nom_fichier:
        _corbeille(nom_fichier, "supprime")
