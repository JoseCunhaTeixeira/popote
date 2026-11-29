"""Outils de texte : normalisation, quantités, nombres à la française.

Tout ce qui touche à la façon dont on écrit les choses en cuisine
(« 1/2 », « 1,5 », « 2 gousses d'ail », « c. à soupe »…) est ici.
"""

import math
import re
import unicodedata


# ---------------------------------------------------------------------------
# Normalisation
# ---------------------------------------------------------------------------

def sans_accents(texte):
    decompose = unicodedata.normalize("NFKD", texte)
    return "".join(c for c in decompose if not unicodedata.combining(c))


def _minuscules(texte):
    return (
        (texte or "")
        .lower()
        .replace("œ", "oe")
        .replace("æ", "ae")
        .replace("’", "'")
        .replace("ʼ", "'")
    )


def normaliser(texte):
    """Forme de recherche : minuscules, sans accents, espaces simplifiés."""
    return " ".join(sans_accents(_minuscules(texte)).split())


def _singulier(mot):
    # « tomates » → « tomate », « choux » → « chou ». Les mots courts
    # (« riz », « jus ») ne bougent pas.
    if len(mot) > 3 and mot[-1] in "sx":
        return mot[:-1]
    return mot


def cle_ingredient(nom):
    """Identité d'un ingrédient.

    « Tomates » et « tomate » sont le même ingrédient, « oeuf » et « Œuf »
    aussi. Les accents sont conservés pour ne pas confondre « pâte » et « pâté ».
    """
    mots = []
    for mot in _minuscules(nom).split():
        mots.append("-".join(_singulier(m) for m in mot.split("-")))
    return " ".join(mots)


def cle_souple(nom):
    """Comme cle_ingredient, sans les accents (« creme fraiche » → « Crème fraîche »)."""
    return sans_accents(cle_ingredient(nom))


def mots_recherche(texte):
    """Mots d'une recherche, normalisés et au singulier : « Tomates farcies » → ["tomate", "farcie"]."""
    return [_singulier(m) for m in normaliser(texte).split()]


def nom_propre(nom):
    """Espaces nettoyés et majuscule initiale : « huile d'olive » → « Huile d'olive »."""
    nom = " ".join((nom or "").split())
    return nom[:1].upper() + nom[1:]


# ---------------------------------------------------------------------------
# Nombres
# ---------------------------------------------------------------------------

def nombre_fr(valeur, decimales=2):
    """1.5 → « 1,5 » ; 2.0 → « 2 » ; 0.25 → « 0,25 »."""
    texte = f"{valeur:.{decimales}f}"
    if "." in texte:
        texte = texte.rstrip("0").rstrip(".")
    if texte in ("-0", ""):
        texte = "0"
    return texte.replace(".", ",")


def arrondi_demi_superieur(valeur):
    """Arrondit au demi supérieur : 1,33 → 1,5 ; 2 → 2 ; 0,1 → 0,5."""
    return math.ceil(valeur * 2 - 1e-9) / 2


_FRACTIONS_UNICODE = {"½": " 1/2", "¼": " 1/4", "¾": " 3/4", "⅓": " 1/3", "⅔": " 2/3"}
_MOTS_NOMBRES = {
    "un": 1, "une": 1, "deux": 2, "trois": 3, "quatre": 4, "cinq": 5,
    "six": 6, "sept": 7, "huit": 8, "neuf": 9, "dix": 10, "douze": 12,
    "demi": 0.5, "demie": 0.5,
}
_NOMBRE = re.compile(r"^\d+(?:[.,]\d+)?$")
_FRACTION = re.compile(r"^(\d+)/(\d+)$")


def _valeur_jeton(jeton):
    jeton = jeton.strip()
    if _NOMBRE.match(jeton):
        return float(jeton.replace(",", "."))
    m = _FRACTION.match(jeton)
    if m and int(m.group(2)) != 0:
        return int(m.group(1)) / int(m.group(2))
    return None


def lire_quantite(valeur):
    """Lit une quantité saisie : « 1,5 », « 1/2 », « 1 1/2 », « ½ », « 2-3 ».

    Renvoie un nombre, ou None si rien n'est indiqué (« selon le goût »).
    Lève ValueError si le texte n'est pas une quantité.
    """
    if valeur is None:
        return None
    if isinstance(valeur, bool):
        raise ValueError("quantité invalide")
    if isinstance(valeur, (int, float)):
        if math.isnan(valeur) or math.isinf(valeur) or valeur < 0:
            raise ValueError("quantité invalide")
        return float(valeur) if valeur > 0 else None

    texte = str(valeur).strip()
    if not texte:
        return None
    for symbole, remplacement in _FRACTIONS_UNICODE.items():
        texte = texte.replace(symbole, remplacement)

    # Fourchette « 2-3 » ou « 2 à 3 » : on prévoit large.
    fourchette = re.match(r"^(.+?)\s*(?:-|–|à|a)\s*(.+)$", texte)
    if fourchette and not _FRACTION.match(texte):
        return max(lire_quantite(fourchette.group(1)), lire_quantite(fourchette.group(2)))

    total = 0.0
    for jeton in texte.split():
        valeur_jeton = _valeur_jeton(jeton)
        if valeur_jeton is None:
            raise ValueError(f"quantité illisible : « {valeur} »")
        total += valeur_jeton
    return total if total > 0 else None


# ---------------------------------------------------------------------------
# Lecture d'une liste d'ingrédients collée (« 200 g de farine »…)
# ---------------------------------------------------------------------------

def _synonymes(code, *formes, facteur=1):
    return {forme: (code, facteur) for forme in formes}


_UNITES_ECRITES = {}
_UNITES_ECRITES.update(_synonymes("g", "g", "gr", "grs", "gramme", "grammes"))
_UNITES_ECRITES.update(_synonymes("kg", "kg", "kgs", "kilo", "kilos", "kilogramme", "kilogrammes"))
_UNITES_ECRITES.update(_synonymes("ml", "ml", "millilitre", "millilitres"))
_UNITES_ECRITES.update(_synonymes("cl", "cl", "centilitre", "centilitres"))
_UNITES_ECRITES.update(_synonymes("cl", "dl", "decilitre", "decilitres", facteur=10))
_UNITES_ECRITES.update(_synonymes("l", "l", "litre", "litres"))
_UNITES_ECRITES.update(_synonymes(
    "c. à soupe",
    "cs", "cas", "c a s", "c a soupe", "c soupe", "c de soupe", "tbsp", "tbs",
    "cuillere a soupe", "cuilleres a soupe", "cuilliere a soupe", "cuillieres a soupe",
    "cuilleree a soupe", "cuillerees a soupe", "cuil a soupe", "cuill a soupe",
))
_UNITES_ECRITES.update(_synonymes(
    "c. à café",
    "cc", "cac", "c a c", "c a cafe", "c cafe", "c de cafe", "tsp",
    "cuillere a cafe", "cuilleres a cafe", "cuilliere a cafe", "cuillieres a cafe",
    "cuilleree a cafe", "cuillerees a cafe", "cuil a cafe", "cuill a cafe",
))
for _code, _pluriel in (
    ("pincée", "pincees"), ("gousse", "gousses"), ("tranche", "tranches"),
    ("botte", "bottes"), ("bouquet", "bouquets"), ("brin", "brins"),
    ("feuille", "feuilles"), ("boîte", "boites"), ("sachet", "sachets"),
    ("pot", "pots"), ("paquet", "paquets"), ("rouleau", "rouleaux"),
    ("verre", "verres"), ("poignée", "poignees"),
):
    _UNITES_ECRITES.update(_synonymes(_code, sans_accents(_code), _pluriel))

_LONGUEUR_MAX_UNITE = max(len(k.split()) for k in _UNITES_ECRITES)
_ADJECTIFS = {
    "gros", "grosse", "grosses", "petit", "petite", "petits", "petites",
    "beau", "bel", "belle", "beaux", "belles", "bon", "bonne", "bonnes",
}
_PUCE = re.compile(r"^[\-\*•·–—▪◦‣>+]+\s*")


def _forme_unite(jeton):
    return sans_accents(jeton.lower()).replace(".", "").strip()


def code_unite(texte):
    """« gr » → ("g", 1) ; « cuillère à soupe » → ("c. à soupe", 1) ; « dl » → ("cl", 10).
    None si l'unité n'est pas reconnue."""
    forme = " ".join(_forme_unite(j) for j in (texte or "").split())
    return _UNITES_ECRITES.get(forme)


def _lire_quantite_jetons(jetons):
    if not jetons:
        return None, 0
    premier = jetons[0]
    if premier.lower() in _MOTS_NOMBRES:
        valeur = _MOTS_NOMBRES[premier.lower()]
        return float(valeur), 1
    valeur = _valeur_jeton(premier)
    if valeur is None:
        # « 2-3 » collé
        fourchette = re.match(r"^(\d+(?:[.,]\d+)?)[-–](\d+(?:[.,]\d+)?)$", premier)
        if fourchette:
            return max(_valeur_jeton(fourchette.group(1)), _valeur_jeton(fourchette.group(2))), 1
        return None, 0
    i = 1
    # « 1 1/2 »
    if i < len(jetons) and _FRACTION.match(jetons[i]):
        valeur += _valeur_jeton(jetons[i])
        i += 1
    # « 2 à 3 »
    if i + 1 < len(jetons) and jetons[i].lower() in ("à", "a", "-", "–"):
        borne = _valeur_jeton(jetons[i + 1])
        if borne is not None:
            valeur = max(valeur, borne)
            i += 2
    return valeur, i


def _lire_unite_jetons(jetons, debut):
    for longueur in range(min(_LONGUEUR_MAX_UNITE, len(jetons) - debut), 0, -1):
        forme = " ".join(_forme_unite(j) for j in jetons[debut:debut + longueur])
        if forme in _UNITES_ECRITES:
            code, facteur = _UNITES_ECRITES[forme]
            return code, facteur, debut + longueur
    return "", 1, debut


def _separer_precision(nom):
    precision = ""
    parenthese = re.search(r"\(([^)]*)\)", nom)
    if parenthese:
        precision = parenthese.group(1).strip()
        nom = (nom[:parenthese.start()] + nom[parenthese.end():]).strip()
    if "," in nom:
        nom, suite = nom.split(",", 1)
        precision = ", ".join(p for p in (suite.strip(), precision) if p)
    return nom.strip(), precision


def analyser_ligne(ligne):
    """« 2 gousses d'ail, hachées » → [{quantite: 2, unite: "gousse", nom: "Ail", precision: "hachées"}].

    Une ligne sans quantité comme « Sel, poivre » donne deux ingrédients.
    """
    texte = _PUCE.sub("", (ligne or "").strip()).replace("’", "'")
    # Lignes vides et intertitres (« Pour la pâte : », « Ingrédients »).
    if not texte or texte.endswith(":") or normaliser(texte) in ("ingredients", "ingredient"):
        return []
    for symbole, remplacement in _FRACTIONS_UNICODE.items():
        texte = texte.replace(symbole, remplacement)
    # « 200g » → « 200 g »
    texte = re.sub(r"^(\d+(?:[.,]\d+)?)(?=[^\d\s.,/\-–])", r"\1 ", texte.strip())
    jetons = texte.split()

    quantite, i = _lire_quantite_jetons(jetons)
    unite, facteur, j = _lire_unite_jetons(jetons, i)
    reste = jetons[j:]

    if reste and reste[0].lower() in ("de", "des"):
        reste = reste[1:]
    elif reste and re.match(r"^d'", reste[0], re.I):
        reste = [reste[0][2:]] + reste[1:]
        if not reste[0]:
            reste = reste[1:]

    adjectif = ""
    if quantite is not None and not unite and len(reste) > 1 and reste[0].lower() in _ADJECTIFS:
        adjectif, reste = reste[0].lower(), reste[1:]

    nom, precision = _separer_precision(" ".join(reste))
    if adjectif:
        precision = ", ".join(p for p in (adjectif, precision) if p)

    if quantite is None and not unite:
        # « Sel, poivre » / « Sel et poivre » : plusieurs ingrédients sans quantité.
        morceaux = [m.strip() for m in re.split(r",|\set\s", " ".join(jetons)) if m.strip()]
        if len(morceaux) > 1 and all(len(m.split()) <= 2 for m in morceaux):
            return [{"quantite": None, "unite": "", "nom": nom_propre(m), "precision": ""} for m in morceaux]

    if not nom:
        return []
    if quantite is not None:
        quantite *= facteur
    return [{"quantite": quantite, "unite": unite, "nom": nom_propre(nom), "precision": precision}]


def analyser_texte(texte):
    lignes = []
    for ligne in (texte or "").splitlines():
        lignes.extend(analyser_ligne(ligne))
    return lignes
