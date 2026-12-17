# Popote

Recettes, menu de la semaine et liste de courses, pour la maison.

- **Semaine** : un plat par jour, choisi à la main ou tiré au sort. Le tirage
  privilégie les plats de saison, ne reprend jamais un plat deux semaines de
  suite, varie les types et respecte l'équilibre voulu (du poisson une fois par
  semaine, la viande avec modération…). Un plat choisi à la main est épinglé :
  le tirage complète le reste. Les courses faites, **Verrouiller** fige la
  semaine (plus de tirage ni de changement) ; **Vider la semaine** repart de zéro.
  Les flèches d'un plat le font passer au jour d'avant ou d'après (en échangeant
  avec le plat de ce jour) ; le nombre de personnes reste celui du jour.
  En haut, la frise des semaines : touchez une semaine pour l'ouvrir, faites-la
  glisser, ou avancez et reculez d'une semaine avec les flèches ; la barre de
  chaque semaine montre les repas déjà choisis, et un cadenas les semaines verrouillées.
- **Saisons** : les fruits et légumes du mois ; ceux que vous choisissez seront
  utilisés dans la semaine.
- **Recettes** : recherche, ajout, modification, fréquence dans le tirage
  (souvent, normal, rarement, jamais). Chaque recette est aussi un fichier lisible
  dans `data/recettes/`.
- **Courses** : la liste de la semaine, rangée par rayon, à cocher en magasin,
  avec remplissage automatique du panier Auchan Drive.

Tout est en français, pensé pour le téléphone (thème clair ou sombre, dans
**Réglages → Apparence**), et tourne sur un Raspberry Pi (sans aucune
dépendance Python : bibliothèque standard et SQLite).

## Installation sur le Raspberry Pi (Docker)

1. Installez Docker si ce n'est pas déjà fait :

   ```sh
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker $USER   # puis déconnectez-vous et reconnectez-vous
   ```

2. Copiez ce dossier sur le Pi (`git clone`, `scp -r`…), puis dans le dossier :

   ```sh
   docker compose up -d
   ```

3. Ouvrez `http://<adresse-du-pi>:8080` depuis un téléphone ou un ordinateur
   de la maison. L'adresse du Pi s'affiche avec `hostname -I`.
   Par le VPN (WireGuard, Tailscale…), utilisez l'adresse du Pi sur le VPN :
   Popote écoute sur toutes les interfaces.

Les données restent dans `./data` sur le Pi : `data/popote.db` (planning,
historique, listes, réglages) et `data/recettes/` (les recettes). Si votre
utilisateur sur le Pi n'a pas l'identifiant 1000 (`id -u`), changez `PUID` et
`PGID` dans `docker-compose.yml`. Le port se change dans `ports:`
(`"8081:8080"` pour utiliser 8081).

Sur un téléphone, « Ajouter à l'écran d'accueil » crée une icône Popote.

**Mise à jour** : récupérez la nouvelle version du dossier, puis
`docker compose up -d --build`. Les données de `./data` sont conservées.

### Sans Docker

Python 3.9 ou plus suffit :

```sh
python3 -m popote                 # http://localhost:8080
python3 -m popote --port 8081 --db /chemin/popote.db
```

Variables équivalentes : `POPOTE_PORT`, `POPOTE_HOTE`, `POPOTE_DB`, `POPOTE_RECETTES`.

## Les recettes

Les recettes de départ viennent de vos fiches (HelloFresh, Les Commis,
Marmiton…), complétées de quelques classiques (quiche lorraine, ratatouille,
gratin dauphinois…) : ce sont des recettes comme les autres.

Pour en ajouter : dans l'application (bouton « Nouvelle recette » ; « Coller une
liste » lit des lignes comme `200 g de farine`), ou en déposant un fichier dans
`data/recettes/` puis **Réglages → Relire les fichiers de recettes**. Le format
est décrit dans [data/recettes/LISEZMOI.md](data/recettes/LISEZMOI.md), avec un
modèle vide `_modele.json`.

Les temps de préparation des fiches photographiées (verso sans durée) sont
estimés d'après les étapes : corrigez-les au besoin.

## Le tirage au sort

Pour chaque jour à remplir, dans un ordre aléatoire :

- seules les catégories choisies sont tirées (plats principaux par défaut), les
  recettes « jamais » sont exclues, et les temps maximums (semaine, week-end)
  sont respectés ;
- pas deux fois la même recette dans la semaine ;
- jamais deux semaines de suite : une recette prévue la semaine d'avant ou celle
  d'après n'est pas tirée (sauf s'il ne reste vraiment rien d'autre, avec un
  avertissement) ;
- les fruits et légumes « à cuisiner » sont placés au moins une fois ;
- saison : « de préférence » (défaut) rend une recette hors saison quatre fois
  moins probable, « uniquement » l'exclut ; une recette est de saison quand tous
  ses fruits et légumes le sont ;
- équilibre : chaque type a un minimum et/ou un maximum par semaine (Réglages) ;
- au-delà de la semaine d'avant, un plat servi récemment reste moins probable,
  et ses chances remontent jusqu'à la fin du délai choisi (3 semaines par défaut) ;
- « souvent » triple les chances, « rarement » les divise par trois, et un plat
  qui ressemble à un plat déjà prévu devient moins probable. Deux plats se
  ressemblent selon la part de types qu'ils ont en commun : une recette n'est
  ni favorisée ni désavantagée par son nombre de types.

Le dé d'un jour ne change que ce jour-là ; « Tout relancer » garde les plats
épinglés. Une semaine verrouillée n'est plus ni tirée ni modifiée, et garde le
nombre de personnes par défaut du moment où elle a été verrouillée. Le calendrier des saisons est celui de l'ADEME
([Impact CO2](https://impactco2.fr/outils/fruitsetlegumes)) ; ail, oignon,
échalote, carotte et pomme de terre, qui se conservent, comptent toute l'année.
Les mois se modifient dans **Réglages → Ingrédients**.

## Remplir le panier Auchan

1. Installez l'extension **Violentmonkey** (ou Tampermonkey) dans le navigateur
   où vous faites vos courses (Firefox, Chrome, Edge ; Firefox sur Android).
2. Ouvrez `http://<adresse-du-pi>:8080/auchan/popote-auchan.user.js` :
   l'extension propose d'installer le script.
3. Sur auchan.fr, connectez-vous et choisissez votre Drive (Villebon).
4. Dans **Courses**, cliquez sur « Remplir le panier Auchan », puis
   « Démarrer » dans le panneau qui s'affiche sur Auchan.

Pour chaque article non coché, le script cherche le terme indiqué (le nom de
l'ingrédient, ou son « terme de recherche Auchan » réglable dans Ingrédients),
ajoute **une unité** du produit le plus proche, puis passe au suivant. À la fin,
« Revenir à Popote » coche les articles ajoutés et signale en haut de la liste
ceux qui sont introuvables. Le panneau vérifie aussi que le magasin choisi est
bien celui des Réglages.

Le script n'utilise que les boutons du site, une page à la fois, comme vous le
feriez à la main. Il a été testé sur une copie de la structure des pages Auchan
(novembre 2026), pas sur un vrai panier : si Auchan change son site, il peut ne
plus trouver les boutons, et les articles sont alors signalés « à vérifier ».
Sans extension (iPhone), la loupe à côté de chaque article ouvre sa recherche
sur Auchan.

## Sauvegarde

- Copiez le dossier `data/` (une carte SD peut lâcher) ;
- ou **Réglages → Exporter tout (JSON)** / **Télécharger la base** ;
- **Importer** relit un export (ajout de ce qui manque, ou remplacement complet).

## Sécurité

Popote n'a pas de mot de passe : il est fait pour le réseau de la maison et le
VPN. N'ouvrez pas son port sur Internet. Les modifications envoyées depuis un
autre site ouvert dans le navigateur sont refusées.

## Développement

```sh
python3 -m unittest discover -s tests -t .
```

- `popote/` : serveur (`serveur.py`), API (`api.py`), données (`depot.py`),
  tirage (`planning.py`), courses (`courses.py`), fichiers de recettes
  (`fichiers.py`), référentiel et saisons (`referentiel.py`) ;
- `popote/static/` : l'interface (HTML, CSS, JavaScript sans compilation) et le
  script Auchan.
