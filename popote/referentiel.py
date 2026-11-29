"""Données de référence : rayons, unités, catégories, saisons des fruits et légumes.

Le calendrier des saisons est celui de l'ADEME (France métropolitaine).
Tout est modifiable ensuite depuis l'application (page Ingrédients).
"""

RAYONS = [
    "Fruits",
    "Légumes",
    "Boucherie",
    "Poissonnerie",
    "Charcuterie & traiteur",
    "Crèmerie & œufs",
    "Fromages",
    "Boulangerie",
    "Épicerie salée",
    "Épicerie sucrée",
    "Épices & condiments",
    "Surgelés",
    "Boissons",
    "Maison & hygiène",
    "Autres",
]

RAYONS_SAISONNIERS = ("Fruits", "Légumes")

CATEGORIES = [
    "Plat principal",
    "Entrée",
    "Accompagnement",
    "Dessert",
    "Petit-déjeuner",
    "Goûter",
    "Apéritif",
    "Boisson",
    "Autre",
]

# (code enregistré, singulier, pluriel) — le code vide désigne une pièce (« 3 œufs »).
UNITES = [
    ("", "pièce", "pièces"),
    ("g", "g", "g"),
    ("kg", "kg", "kg"),
    ("ml", "ml", "ml"),
    ("cl", "cl", "cl"),
    ("l", "l", "l"),
    ("c. à soupe", "c. à soupe", "c. à soupe"),
    ("c. à café", "c. à café", "c. à café"),
    ("pincée", "pincée", "pincées"),
    ("gousse", "gousse", "gousses"),
    ("tranche", "tranche", "tranches"),
    ("botte", "botte", "bottes"),
    ("bouquet", "bouquet", "bouquets"),
    ("brin", "brin", "brins"),
    ("feuille", "feuille", "feuilles"),
    ("boîte", "boîte", "boîtes"),
    ("sachet", "sachet", "sachets"),
    ("pot", "pot", "pots"),
    ("paquet", "paquet", "paquets"),
    ("rouleau", "rouleau", "rouleaux"),
    ("verre", "verre", "verres"),
    ("poignée", "poignée", "poignées"),
]
CODES_UNITES = [u[0] for u in UNITES]
RANG_UNITE = {code: i for i, code in enumerate(CODES_UNITES)}


def libelle_unite(code, quantite):
    for c, singulier, pluriel in UNITES:
        if c == code:
            return pluriel if quantite >= 2 else singulier
    return code


# Probabilité relative d'être tirée au sort.
FREQUENCES = {
    "souvent": 3.0,
    "normal": 1.0,
    "rarement": 0.3,
    "jamais": 0.0,
}

MOIS = [
    "janvier", "février", "mars", "avril", "mai", "juin",
    "juillet", "août", "septembre", "octobre", "novembre", "décembre",
]

# Équilibre de la semaine proposé au départ (modifiable dans Réglages) :
# du poisson une fois, des plats végétariens, de la viande et des plats
# riches avec modération.
OBJECTIFS_INITIAUX = [
    ("Poisson", 1, 1),
    ("Végétarien", 2, None),
    ("Viande", None, 3),
    ("Réconfortant", None, 2),
]

TYPES_INITIAUX = [
    "Végétarien",
    "Végan",
    "Viande",
    "Volaille",
    "Poisson",
    "Pâtes",
    "Riz & céréales",
    "Soupe",
    "Salade",
    "Gratin",
    "Tarte & quiche",
    "Mijoté",
    "Cuisine du monde",
    "Léger",
    "Réconfortant",
]

MODES_SAISON = ("strict", "prefere", "ignore")

REGLAGES_DEFAUT = {
    # Planning
    "personnes": 2,
    "premier_jour": 0,                        # jour où commence la semaine : 0 = lundi … 6 = dimanche
    "jours": [0, 1, 2, 3, 4, 5, 6],          # jours où un repas est prévu (0 = lundi)
    "categories_tirage": ["Plat principal"],
    "delai_repetition": 3,                    # semaines pendant lesquelles un plat récent est évité
    "varier_types": True,
    "saison": "prefere",                      # strict | prefere | ignore
    "objectifs": [],                          # [{type_id, min, max}] par semaine
    "temps_max_semaine": None,                # minutes, du lundi au vendredi
    "temps_max_weekend": None,
    # Courses
    "ordre_rayons": list(RAYONS),
    "magasin_auchan": "Villebon",
    "placard_vers_auchan": False,
}


def _mois(*plages):
    """_mois((9, 2)) → septembre à février ; plusieurs plages possibles."""
    resultat = set()
    for debut, fin in plages:
        m = debut
        while True:
            resultat.add(m)
            if m == fin:
                break
            m = m % 12 + 1
    return sorted(resultat)


TOUTE_L_ANNEE = list(range(1, 13))

# Calendrier des saisons : ADEME, Impact CO2 (impactco2.fr/outils/fruitsetlegumes),
# relevé en novembre 2026. Les produits absents de ce calendrier sont signalés.
LEGUMES = [
    ("Artichaut", [5, 6, 7, 8, 9]),
    ("Asperge", [4, 5, 6]),
    ("Aubergine", [6, 7, 8, 9]),
    ("Betterave", [1, 2, 3, 10, 11, 12]),
    ("Blette", [6, 7, 8, 9, 10, 11]),
    ("Brocoli", [9, 10, 11]),
    ("Céleri branche", _mois((6, 11))),             # absent du calendrier ADEME
    ("Céleri-rave", [1, 2, 3, 10, 11, 12]),          # ADEME « Céleri »
    ("Champignon de Paris", TOUTE_L_ANNEE),
    ("Chou de Bruxelles", [1, 2, 3, 10, 11, 12]),
    ("Chou kale", [1, 2, 3, 10, 11, 12]),            # ADEME « Chou »
    ("Chou rouge", [1, 2, 3, 10, 11, 12]),           # ADEME « Chou »
    ("Chou vert", [1, 2, 3, 10, 11, 12]),            # ADEME « Chou »
    ("Chou-fleur", [1, 2, 3, 9, 10, 11, 12]),
    ("Concombre", [5, 6, 7, 8, 9, 10]),
    ("Courge butternut", [1, 9, 10, 11, 12]),        # ADEME « Courge »
    ("Courgette", [5, 6, 7, 8, 9, 10]),
    ("Cresson", TOUTE_L_ANNEE),
    ("Endive", [1, 2, 3, 4, 5, 10]),
    ("Épinard", [1, 2, 3, 4, 5, 9, 10, 11, 12]),
    ("Fenouil", [4, 6, 7, 8, 9, 10, 11]),
    ("Fève", _mois((5, 7))),                         # absent du calendrier ADEME
    ("Haricot vert", [6, 7, 8, 9, 10]),
    ("Laitue", [5, 6, 7, 8, 9]),
    ("Mâche", [1, 2, 10, 11, 12]),
    ("Maïs doux", [7, 8, 9]),
    ("Navet", [1, 2, 3, 4, 5, 10, 11, 12]),
    ("Panais", [1, 2, 3, 10, 11, 12]),
    ("Petit pois", [5, 6, 7]),
    ("Poireau", [1, 2, 3, 4, 9, 10, 11, 12]),
    ("Poivron", [6, 7, 8, 9]),
    ("Potimarron", [1, 9, 10, 11, 12]),              # ADEME « Courge »
    ("Potiron", [1, 9, 10, 11, 12]),
    ("Radis", [3, 4, 5, 6]),
    ("Radis noir", _mois((10, 3))),                  # absent du calendrier ADEME
    ("Roquette", _mois((4, 10))),                    # absent du calendrier ADEME
    ("Salsifis", [1, 2, 3, 11, 12]),
    ("Sucrine", [5, 6, 7, 8, 9]),                    # comme la laitue
    ("Tomate", [6, 7, 8, 9]),
    ("Tomate cerise", [6, 7, 8, 9]),                 # comme la tomate
    ("Topinambour", [1, 2, 11, 12]),
]

# Légumes de garde : ils se conservent et entrent dans presque tous les plats
# salés. Les compter de saison toute l'année évite qu'en été presque toutes
# les recettes deviennent « hors saison » à cause d'un oignon.
# (ADEME : ail de juillet à décembre, oignon de septembre à avril,
# échalote d'octobre à décembre, carotte de septembre à mars.)
LEGUMES_DE_GARDE = ["Ail", "Carotte", "Échalote", "Oignon", "Oignon rouge", "Pomme de terre"]

FRUITS = [
    ("Abricot", [6, 7, 8]),
    ("Ananas", TOUTE_L_ANNEE),
    ("Avocat", TOUTE_L_ANNEE),
    ("Banane", TOUTE_L_ANNEE),
    ("Carambole", [1, 11, 12]),
    ("Cassis", [6, 7, 8]),
    ("Cerise", [6, 7]),
    ("Châtaigne", [10, 11]),
    ("Clémentine", [1, 2, 11, 12]),
    ("Coing", [10]),
    ("Datte", [1, 10, 11, 12]),
    ("Figue", [7, 8, 9, 10]),
    ("Fraise", [5, 6, 7]),
    ("Framboise", [6, 7, 8]),
    ("Fruit de la passion", TOUTE_L_ANNEE),
    ("Grenade", [1, 2, 11, 12]),
    ("Groseille", [6, 7, 8]),
    ("Kaki", [1, 10, 11, 12]),
    ("Kiwi", [1, 2, 3, 11, 12]),
    ("Mandarine", [1, 2, 11, 12]),
    ("Mangue", TOUTE_L_ANNEE),
    ("Melon", [6, 7, 8, 9]),
    ("Mirabelle", _mois((8, 9))),                    # absent du calendrier ADEME
    ("Mûre", [8, 9]),
    ("Myrtille", [7, 8, 9]),
    ("Nectarine", [8, 9]),
    ("Orange", [1, 2, 3]),
    ("Pamplemousse", [2, 3, 4, 5, 6]),
    ("Pastèque", [6, 7, 8, 9]),
    ("Pêche", [6, 7, 8, 9]),
    ("Poire", [1, 2, 3, 8, 9, 10, 11, 12]),
    ("Pomme", [1, 2, 3, 4, 8, 9, 10, 11, 12]),
    ("Prune", [7, 8, 9]),
    ("Raisin", [9, 10]),
    ("Reine-claude", [9]),
    ("Rhubarbe", [4, 5, 6]),
]

# Sans saison suivie : le citron sert surtout à assaisonner
# (ADEME : janvier et février).
FRUITS_SANS_SAISON = ["Citron", "Citron vert"]
HERBES = [
    "Aneth", "Basilic", "Ciboulette", "Coriandre", "Estragon", "Gingembre frais",
    "Menthe", "Persil", "Romarin", "Thym",
]

# Salades sans saison suivie : « salade de la semaine », mélanges en sachet.
SALADES_SANS_SAISON = ["Salade verte"]

# (nom, rayon, toujours à la maison ?, terme de recherche Auchan)
BASIQUES = [
    ("Blanc de poulet", "Boucherie", False, "blanc de poulet"),
    ("Cuisse de poulet", "Boucherie", False, "cuisses de poulet"),
    ("Bœuf haché", "Boucherie", False, "steak haché boeuf 5%"),
    ("Lardons", "Charcuterie & traiteur", False, "lardons fumés"),
    ("Jambon blanc", "Charcuterie & traiteur", False, ""),
    ("Saucisse de Morteau", "Charcuterie & traiteur", False, ""),
    ("Pâte brisée", "Charcuterie & traiteur", False, "pâte brisée"),
    ("Pâte feuilletée", "Charcuterie & traiteur", False, "pâte feuilletée"),
    ("Pavé de saumon", "Poissonnerie", False, "pavés de saumon"),
    ("Filet de cabillaud", "Poissonnerie", False, "dos de cabillaud"),
    ("Œuf", "Crèmerie & œufs", False, "oeufs"),
    ("Beurre", "Crèmerie & œufs", False, "beurre doux"),
    ("Lait", "Crèmerie & œufs", False, "lait demi-écrémé"),
    ("Crème fraîche", "Crèmerie & œufs", False, "crème fraîche épaisse"),
    ("Crème liquide", "Crèmerie & œufs", False, "crème liquide entière"),
    ("Yaourt nature", "Crèmerie & œufs", False, ""),
    ("Gruyère râpé", "Fromages", False, "emmental râpé"),
    ("Parmesan", "Fromages", False, ""),
    ("Mozzarella", "Fromages", False, ""),
    ("Reblochon", "Fromages", False, ""),
    ("Fromage de chèvre", "Fromages", False, "bûche de chèvre"),
    ("Feta", "Fromages", False, ""),
    ("Baguette", "Boulangerie", False, ""),
    ("Pâtes", "Épicerie salée", False, "pâtes"),
    ("Spaghetti", "Épicerie salée", False, ""),
    ("Riz", "Épicerie salée", False, "riz long"),
    ("Riz arborio", "Épicerie salée", False, "riz risotto"),
    ("Riz basmati", "Épicerie salée", False, ""),
    ("Lentilles vertes", "Épicerie salée", False, ""),
    ("Pois chiches", "Épicerie salée", False, "pois chiches"),
    ("Tomates concassées", "Épicerie salée", False, ""),
    ("Concentré de tomate", "Épicerie salée", False, ""),
    ("Thon en boîte", "Épicerie salée", False, "thon au naturel"),
    ("Lait de coco", "Épicerie salée", False, ""),
    ("Olives noires", "Épicerie salée", False, ""),
    ("Cube de bouillon", "Épicerie salée", False, "bouillon cube"),
    ("Huile d'olive", "Épicerie salée", True, ""),
    ("Huile de tournesol", "Épicerie salée", True, ""),
    ("Vinaigre de vin", "Épices & condiments", True, ""),
    ("Moutarde", "Épices & condiments", False, "moutarde de Dijon"),
    ("Sel", "Épices & condiments", True, "sel fin"),
    ("Poivre", "Épices & condiments", True, "poivre noir moulu"),
    ("Herbes de Provence", "Épices & condiments", True, ""),
    ("Laurier", "Épices & condiments", True, ""),
    ("Muscade", "Épices & condiments", True, "noix de muscade"),
    ("Cumin", "Épices & condiments", True, ""),
    ("Curry", "Épices & condiments", True, ""),
    ("Paprika", "Épices & condiments", True, ""),
    ("Piment d'Espelette", "Épices & condiments", True, ""),
    ("Cannelle", "Épices & condiments", True, ""),
    ("Farine", "Épicerie sucrée", False, "farine de blé"),
    ("Sucre", "Épicerie sucrée", True, "sucre en poudre"),
    ("Sucre vanillé", "Épicerie sucrée", False, ""),
    ("Levure chimique", "Épicerie sucrée", False, ""),
    ("Chocolat noir", "Épicerie sucrée", False, "chocolat noir pâtissier"),
    ("Miel", "Épicerie sucrée", False, ""),
    ("Vin blanc", "Boissons", False, "vin blanc sec"),
    ("Vin rouge", "Boissons", False, ""),
]


def ingredients_initiaux():
    """Liste de dicts prêts à insérer : nom, rayon, mois, placard, recherche."""
    resultat = []
    for nom, mois in LEGUMES:
        resultat.append({"nom": nom, "rayon": "Légumes", "mois": mois, "placard": False, "recherche": ""})
    for nom in LEGUMES_DE_GARDE:
        resultat.append({"nom": nom, "rayon": "Légumes", "mois": TOUTE_L_ANNEE, "placard": False, "recherche": ""})
    for nom, mois in FRUITS:
        resultat.append({"nom": nom, "rayon": "Fruits", "mois": mois, "placard": False, "recherche": ""})
    for nom in FRUITS_SANS_SAISON:
        resultat.append({"nom": nom, "rayon": "Fruits", "mois": [], "placard": False, "recherche": ""})
    for nom in HERBES + SALADES_SANS_SAISON:
        resultat.append({"nom": nom, "rayon": "Légumes", "mois": [], "placard": False, "recherche": ""})
    for nom, rayon, placard, recherche in BASIQUES:
        resultat.append({"nom": nom, "rayon": rayon, "mois": [], "placard": placard, "recherche": recherche})
    return resultat
