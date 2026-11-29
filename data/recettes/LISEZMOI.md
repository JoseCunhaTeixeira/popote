# Les fichiers de recettes

Chaque recette de Popote est un fichier `.json` de ce dossier. Pour ajouter
une recette, copiez un exemple (ou `_modele.json`), renommez-le et modifiez-le.

- Popote lit ce dossier **au démarrage** et quand vous cliquez sur
  **Réglages → Relire les fichiers de recettes**. Un nouveau fichier ajoute
  une recette, un fichier modifié met la sienne à jour.
- Une recette ajoutée ou modifiée **dans l'application** est écrite ici
  aussi : le dossier reste toujours le reflet de vos recettes. Si son nom
  change, le fichier est renommé.
- Une recette **supprimée** dans l'application part dans `corbeille/`.
  Pour supprimer une recette, passez par l'application : un fichier effacé
  à la main est simplement recréé.
- Les fichiers dont le nom commence par `_` sont ignorés (modèles, brouillons).
- En cas d'erreur (virgule oubliée, catégorie inconnue…), le fichier est
  ignoré et l'erreur s'affiche dans Réglages et dans le journal au démarrage.

## Le format

```json
{
  "nom": "Soupe de potimarron",
  "categorie": "Plat principal",
  "types": ["Soupe", "Végétarien"],
  "portions": 4,
  "temps_preparation": 15,
  "temps_cuisson": 30,
  "frequence": "normal",
  "description": "Douce et veloutée.",
  "ingredients": [
    {"quantite": 1, "unite": "kg", "nom": "Potimarron", "precision": "lavé et épépiné"},
    {"quantite": 1, "nom": "Oignon"},
    "10 cl de crème fraîche",
    "Sel, poivre"
  ],
  "etapes": [
    "Couper le potimarron en cubes.",
    "Cuire 25 minutes, puis mixer."
  ],
  "notes": ""
}
```

Seul `nom` est obligatoire. Les autres champs :

| Champ | Contenu |
|---|---|
| `categorie` | `Plat principal` (défaut), `Entrée`, `Accompagnement`, `Dessert`, `Petit-déjeuner`, `Goûter`, `Apéritif`, `Boisson`, `Autre`. Le tirage de la semaine ne prend que les plats principaux (modifiable dans Réglages). |
| `types` | Liste libre : `Végétarien`, `Végan`, `Viande`, `Volaille`, `Poisson`, `Pâtes`, `Riz & céréales`, `Soupe`, `Salade`, `Gratin`, `Tarte & quiche`, `Mijoté`, `Cuisine du monde`, `Léger`, `Réconfortant`… Un type inconnu est créé. Ils servent aux filtres et à l'équilibre de la semaine (« du poisson au moins 2 fois »). |
| `portions` | Nombre de personnes prévu par la recette (défaut 4). Les quantités sont ajustées au nombre de personnes de chaque repas. |
| `temps_preparation`, `temps_cuisson` | En minutes. |
| `frequence` | Chances d'être tirée au sort : `souvent` (×3), `normal`, `rarement` (×0,3) ou `jamais` (bloquée : jamais tirée, mais vous pouvez la choisir à la main). |
| `ingredients` | Voir ci-dessous. |
| `etapes` | Liste de textes, une étape par élément. |
| `notes`, `description` | Textes libres. |
| `exemple` | `true` pour les recettes d'exemple : Réglages → « Supprimer les recettes d'exemple » les retire toutes d'un coup. |

## Les ingrédients

Deux façons de les écrire, mélangeables :

- **Comme on l'écrit à la main** : `"200 g de farine"`, `"2 gousses d'ail, hachées"`,
  `"1 c. à soupe d'huile d'olive"`, `"3 œufs"`, `"1/2 citron"`, `"Sel, poivre"`.
- **En détail** : `{"quantite": 200, "unite": "g", "nom": "Farine", "precision": "tamisée"}`.
  `quantite` accepte aussi `"1,5"` ou `"1/2"` ; sans `quantite`, l'ingrédient
  apparaît dans la liste de courses sans quantité. `"rayon"` (facultatif) range
  un ingrédient que Popote ne connaît pas encore : `"Légumes"`, `"Fromages"`,
  `"Épicerie salée"`…

Unités : `g`, `kg`, `ml`, `cl`, `l`, `c. à soupe`, `c. à café`, `pincée`,
`gousse`, `tranche`, `botte`, `bouquet`, `brin`, `feuille`, `boîte`, `sachet`,
`pot`, `paquet`, `rouleau`, `verre`, `poignée`, ou rien pour un nombre de
pièces (« 3 œufs »). Les écritures courantes (`gr`, `cuillère à soupe`, `càs`,
`dl`…) sont reconnues.

Le nom de l'ingrédient est rapproché de ceux que Popote connaît déjà
(« tomates » retrouve « Tomate », « creme fraiche » retrouve « Crème fraîche »),
ce qui lui donne son rayon et sa saison. Un ingrédient inconnu est créé dans
le rayon « Autres » : rangez-le ensuite dans Réglages → Ingrédients.
