// Page « Réglages » : tout ce qui se règle.

import { api } from '../api.js';
import { chargerMeta, getMeta } from '../etat.js';
import * as f from '../format.js';
import { rafraichir } from '../nav.js';
import {
  compteur, confirmer, dialogue, erreur, h, icone, interrupteur, note, puces, remplir, retarder, segments,
  selecteur, toast,
} from '../ui.js';

const TEMPS = [
  { valeur: '', libelle: 'Pas de limite' },
  ...[20, 30, 45, 60, 90, 120].map((m) => ({ valeur: String(m), libelle: f.duree(m) })),
];

export async function afficher(racine) {
  const [meta, fichiers] = await Promise.all([chargerMeta(true), api.get('/fichiers')]);
  const reg = meta.reglages;

  async function enregistrer(modifs, message = 'Réglage enregistré.') {
    try {
      await api.put('/reglages', modifs);
      await chargerMeta(true);
      Object.assign(reg, getMeta().reglages);
      toast(message);
      return true;
    } catch (e) {
      erreur(e);
      return false;
    }
  }

  const carte = (titre, ...contenu) => h('section', { class: 'carte' }, h('h2', {}, titre), contenu);
  const reglage = (titre, detail, ...contenu) => h('div', { class: 'reglage' },
    h('div', { class: 'reglage-tete' }, h('strong', {}, titre), detail ? h('span', { class: 'aide' }, detail) : null),
    contenu);

  // --- Apparence --------------------------------------------------------------

  const apparence = carte('Apparence',
    reglage('Thème', 'Automatique suit le réglage du téléphone ou de l’ordinateur. Enregistré sur cet appareil.',
      segments([
        { valeur: 'auto', libelle: 'Automatique' },
        { valeur: 'clair', libelle: 'Clair' },
        { valeur: 'sombre', libelle: 'Sombre' },
      ], window.popoteTheme?.choix() || 'auto', (v) => window.popoteTheme?.choisir(v), 'Thème de l’application')));

  // --- Repas ------------------------------------------------------------------

  const jours = new Set(reg.jours);
  const compteJours = h('span', { class: 'aide' });
  const majCompteJours = () => { compteJours.textContent = `${jours.size} sur 7`; };
  majCompteJours();

  const repas = carte('Repas',
    reglage('Personnes par défaut', 'Modifiable ensuite pour chaque repas, dans la semaine.',
      compteur(reg.personnes, { min: 1, max: 30, libelle: 'Personnes par défaut', suffixe: 'pers.',
        onChange: retarder((n) => enregistrer({ personnes: n }), 500) })),
    h('div', { class: 'reglage' },
      h('div', { class: 'reglage-tete' }, h('strong', {}, 'Jours avec un repas à prévoir'), compteJours),
      puces(f.JOURS.map((j, i) => ({ valeur: i, libelle: f.majuscule(j) })), jours, () => {
        majCompteJours();
        enregistrer({ jours: [...jours] });
      }, { libelle: 'Jours avec un repas à prévoir' }),
      h('p', { class: 'aide' }, 'Les autres jours sont marqués « pas de repas » : ni tirage ni courses. Chaque semaine peut ensuite être ajustée jour par jour.')),
    reglage('La semaine commence le', 'Pratique si vous faites les courses le samedi.',
      selecteur(f.JOURS.map((j, i) => ({ valeur: i, libelle: j })), reg.premier_jour, async (v) => {
        sessionStorage.removeItem('popote.semaine');
        await enregistrer({ premier_jour: Number(v) });
      }, { 'aria-label': 'Premier jour de la semaine' })));

  // --- Tirage -----------------------------------------------------------------

  const categories = new Set(reg.categories_tirage);
  const tirage = carte('Tirage au sort',
    reglage('Catégories tirées au sort', 'Aucune cochée : toutes.',
      puces(meta.categories.map((c) => ({ valeur: c, libelle: c })), categories,
        () => enregistrer({ categories_tirage: [...categories] }), { libelle: 'Catégories tirées au sort' })),
    reglage('Saison', 'Une recette est de saison quand tous ses fruits et légumes le sont.',
      segments([
        { valeur: 'strict', libelle: 'Uniquement' },
        { valeur: 'prefere', libelle: 'De préférence' },
        { valeur: 'ignore', libelle: 'Peu importe' },
      ], reg.saison, (v) => enregistrer({ saison: v }), 'Saison des recettes tirées'),
      h('p', { class: 'aide' }, '« De préférence » : une recette hors saison n’est tirée que s’il n’y a plus de recette de saison qui convienne.')),
    reglage('Éviter les plats servis récemment', null,
      selecteur([0, 1, 2, 3, 4, 6, 8].map((n) => ({
        valeur: n, libelle: n === 0 ? 'Non' : `Pendant ${f.pluriel(n, 'semaine')}`,
      })), reg.delai_repetition, (v) => enregistrer({ delai_repetition: Number(v) }), { 'aria-label': 'Délai avant de reproposer un plat' }),
      h('p', { class: 'aide' }, 'Un plat servi la semaine dernière a très peu de chances de revenir ; ses chances remontent ensuite jusqu’à la fin du délai.')),
    interrupteur('Varier les types de plats dans la semaine', reg.varier_types,
      (v) => enregistrer({ varier_types: v }), 'Deux gratins ou deux plats de pâtes deviennent moins probables.'),
    h('div', { class: 'grille-champs' },
      h('label', { class: 'champ' }, h('span', {}, 'Temps maximum en semaine'),
        selecteur(TEMPS, reg.temps_max_semaine ?? '', (v) => enregistrer({ temps_max_semaine: v ? Number(v) : null }))),
      h('label', { class: 'champ' }, h('span', {}, 'Temps maximum le week-end'),
        selecteur(TEMPS, reg.temps_max_weekend ?? '', (v) => enregistrer({ temps_max_weekend: v ? Number(v) : null })))),
    h('p', { class: 'aide' }, 'Préparation et cuisson comprises. Une recette sans temps indiqué passe toujours.'));

  // --- Équilibre ---------------------------------------------------------------

  const objectifs = reg.objectifs.map((o) => ({ ...o }));
  const listeObjectifs = h('div', { class: 'liste-objectifs' });
  const optionsTypes = () => getMeta().types.map((t) => ({ valeur: t.id, libelle: t.nom }));
  const nombreOuVide = (valeur, libelle, onChange) => {
    const el = h('input', {
      class: 'saisie', type: 'number', min: 0, max: 7, inputmode: 'numeric', value: valeur ?? '',
      placeholder: '–', 'aria-label': libelle,
    });
    el.addEventListener('input', () => onChange(el.value === '' ? null : Number(el.value)));
    return el;
  };
  function rendreObjectifs() {
    listeObjectifs.replaceChildren(...objectifs.map((o, i) => h('div', { class: 'objectif' },
      selecteur(optionsTypes(), o.type_id, (v) => { o.type_id = Number(v); }, { 'aria-label': 'Type de plat' }),
      h('span', {}, 'au moins'), nombreOuVide(o.min, 'Au moins (fois par semaine)', (v) => { o.min = v; }),
      h('span', {}, 'au plus'), nombreOuVide(o.max, 'Au plus (fois par semaine)', (v) => { o.max = v; }),
      h('span', { class: 'aide' }, 'fois'),
      h('button', {
        type: 'button', class: 'btn-icone', 'aria-label': 'Retirer cet objectif',
        onclick: () => { objectifs.splice(i, 1); rendreObjectifs(); },
      }, icone('croix')))));
  }
  rendreObjectifs();
  const equilibre = carte('Équilibre de la semaine',
    h('p', { class: 'aide' }, 'Le tirage vise ces objectifs, par semaine. Exemple : du poisson au moins 2 fois, de la viande au plus 3 fois. Chaque recette compte pour tous ses types.'),
    listeObjectifs,
    h('div', { class: 'barre-actions' },
      h('button', {
        type: 'button', class: 'btn',
        onclick: () => {
          const libre = getMeta().types.find((t) => !objectifs.some((o) => o.type_id === t.id));
          if (!libre) return;
          objectifs.push({ type_id: libre.id, min: 1, max: null });
          rendreObjectifs();
        },
      }, icone('plus'), 'Ajouter un objectif'),
      h('button', {
        type: 'button', class: 'btn btn-primaire',
        onclick: () => enregistrer({ objectifs }, 'Équilibre enregistré.'),
      }, icone('coche'), 'Enregistrer l’équilibre')));

  // --- Courses ---------------------------------------------------------------------

  const ordre = [...meta.rayons];
  const listeRayons = h('ol', { class: 'liste-simple' });
  function rendreRayons() {
    listeRayons.replaceChildren(...ordre.map((rayon, i) => h('li', {},
      h('span', {}, rayon),
      h('button', { type: 'button', class: 'btn-icone', disabled: i === 0, 'aria-label': `Monter ${rayon}`, onclick: () => deplacer(i, -1) }, icone('haut')),
      h('button', { type: 'button', class: 'btn-icone', disabled: i === ordre.length - 1, 'aria-label': `Descendre ${rayon}`, onclick: () => deplacer(i, 1) }, icone('bas')))));
  }
  const enregistrerOrdre = retarder(() => enregistrer({ ordre_rayons: ordre }, 'Ordre des rayons enregistré.'), 600);
  function deplacer(i, sens) {
    [ordre[i], ordre[i + sens]] = [ordre[i + sens], ordre[i]];
    rendreRayons();
    listeRayons.children[i + sens]?.querySelector(`button:nth-of-type(${sens < 0 ? 1 : 2})`)?.focus();
    enregistrerOrdre();
  }
  rendreRayons();

  const magasin = h('input', { class: 'saisie', type: 'text', value: reg.magasin_auchan, placeholder: 'Villebon', 'aria-label': 'Magasin Auchan' });
  magasin.addEventListener('change', () => enregistrer({ magasin_auchan: magasin.value.trim() }));

  const courses = carte('Liste de courses et Auchan',
    reglage('Ordre des rayons', 'Rangez-les dans l’ordre où vous les parcourez en magasin.', listeRayons),
    h('label', { class: 'champ' }, h('span', {}, 'Mon magasin Auchan'), magasin,
      h('span', { class: 'aide' }, 'Le script vérifie que ce magasin est bien choisi sur auchan.fr avant de remplir le panier.')),
    interrupteur('Envoyer aussi les articles du placard à Auchan', reg.placard_vers_auchan,
      (v) => enregistrer({ placard_vers_auchan: v }), 'Sel, huile, épices… normalement déjà à la maison.'),
    h('div', { class: 'reglage' },
      h('strong', {}, 'Remplir le panier Auchan automatiquement'),
      h('ol', {},
        h('li', {}, 'Installez l’extension Violentmonkey (Firefox, Chrome, Edge ; Firefox sur Android) ou Tampermonkey.'),
        h('li', {}, 'Ouvrez ', h('a', { href: '/auchan/popote-auchan.user.js', target: '_blank' }, 'le script Popote pour Auchan'),
          ' : l’extension propose de l’installer.'),
        h('li', {}, 'Dans Courses, utilisez « Remplir le panier Auchan ».')),
      h('p', { class: 'aide' }, 'Le script ajoute, pour chaque article, le produit le plus proche trouvé par la recherche d’Auchan, et signale ceux qui sont introuvables. Pour mieux viser un produit, donnez à l’ingrédient un terme de recherche dans Ingrédients (ex. « lait demi-écrémé 1 L »).')));

  // --- Types de recettes -------------------------------------------------------------

  const listeTypes = h('ul', { class: 'liste-simple' });
  function rendreTypes() {
    listeTypes.replaceChildren(...getMeta().types.map((t) => h('li', {},
      h('span', {}, t.nom, ' ', h('span', { class: 'aide' }, t.nb_recettes ? `(${f.pluriel(t.nb_recettes, 'recette')})` : '(aucune recette)')),
      h('button', { type: 'button', class: 'btn-icone', 'aria-label': `Renommer ${t.nom}`, onclick: () => renommerType(t) }, icone('crayon')),
      h('button', { type: 'button', class: 'btn-icone', 'aria-label': `Supprimer ${t.nom}`, onclick: () => supprimerType(t) }, icone('poubelle')))));
  }
  async function renommerType(t) {
    const saisie = h('input', { class: 'saisie', type: 'text', value: t.nom, 'aria-label': 'Nouveau nom' });
    dialogue({
      titre: `Renommer « ${t.nom} »`,
      contenu: saisie,
      actions: [{ libelle: 'Annuler' }, {
        libelle: 'Renommer', classe: 'btn-primaire', action: async (fermer) => {
          try {
            await api.put(`/types/${t.id}`, { nom: saisie.value });
            await chargerMeta(true);
            fermer();
            rendreTypes();
            toast('Type renommé.');
          } catch (e) {
            erreur(e);
          }
        },
      }],
    });
    setTimeout(() => saisie.select(), 50);
  }
  async function supprimerType(t) {
    const ok = await confirmer(t.nb_recettes
      ? `« ${t.nom} » sera retiré de ${f.pluriel(t.nb_recettes, 'recette')} (les recettes restent).`
      : `Supprimer le type « ${t.nom} » ?`, { titre: 'Supprimer le type', ok: 'Supprimer', danger: true });
    if (!ok) return;
    try {
      await api.suppr(`/types/${t.id}`);
      await chargerMeta(true);
      rendreTypes();
      toast('Type supprimé.');
    } catch (e) {
      erreur(e);
    }
  }
  const nouveauType = h('input', { class: 'saisie', type: 'text', placeholder: 'Nouveau type', 'aria-label': 'Nouveau type' });
  rendreTypes();
  const types = carte('Types de plats',
    h('p', { class: 'aide' }, 'Ils servent aux filtres, au tirage et à l’équilibre de la semaine.'),
    listeTypes,
    h('form', {
      class: 'ajout-article',
      onsubmit: async (e) => {
        e.preventDefault();
        try {
          await api.post('/types', { nom: nouveauType.value });
          nouveauType.value = '';
          await chargerMeta(true);
          rendreTypes();
        } catch (err) {
          erreur(err);
        }
      },
    }, nouveauType, h('button', { type: 'submit', class: 'btn' }, icone('plus'), 'Ajouter')));

  // --- Ingrédients ----------------------------------------------------------------

  const ingredients = carte('Ingrédients',
    h('p', {}, 'Rayon, mois de saison, « toujours à la maison », terme de recherche Auchan, fusion des doublons.'),
    h('div', {}, h('a', { class: 'btn', href: '#/ingredients' }, icone('feuille'), 'Gérer les ingrédients')));

  // --- Fichiers de recettes ------------------------------------------------------------

  const zoneSynchro = h('div', { class: 'reglage' });
  function rendreSynchro(bilan) {
    if (!bilan) {
      zoneSynchro.replaceChildren();
      return;
    }
    const morceaux = [
      `${f.pluriel(bilan.ajoutees.length, 'recette ajoutée', 'recettes ajoutées')}`,
      `${f.pluriel(bilan.modifiees.length, 'mise à jour', 'mises à jour')}`,
    ];
    remplir(zoneSynchro,
      h('p', { class: 'aide' }, `Dernière lecture : ${f.jourMois(f.lireIso(bilan.date.slice(0, 10)))} à ${bilan.date.slice(11, 16)}, ${morceaux.join(', ')}.`),
      bilan.erreurs.length ? note([
        h('strong', {}, `${f.pluriel(bilan.erreurs.length, 'fichier ignoré', 'fichiers ignorés')} :`),
        h('ul', {}, bilan.erreurs.map((e) => h('li', {}, h('code', {}, e.fichier), ` : ${e.message}`))),
      ]) : null);
  }
  rendreSynchro(fichiers.synchro);
  const fichiersCarte = carte('Fichiers de recettes',
    h('p', {}, 'Chaque recette est aussi un fichier JSON lisible dans ',
      h('code', {}, fichiers.dossier || 'data/recettes'),
      '. Copiez un exemple pour en ajouter une ; le format est décrit dans LISEZMOI.md, dans ce dossier.'),
    zoneSynchro,
    h('div', {}, h('button', {
      type: 'button', class: 'btn',
      onclick: async () => {
        try {
          const bilan = await api.post('/fichiers/synchroniser');
          rendreSynchro(bilan);
          await chargerMeta(true);
          toast(`Fichiers relus : ${f.pluriel(bilan.ajoutees.length, 'ajout')}, ${f.pluriel(bilan.modifiees.length, 'mise à jour', 'mises à jour')}${bilan.erreurs.length ? `, ${f.pluriel(bilan.erreurs.length, 'erreur')}` : ''}.`);
        } catch (e) {
          erreur(e);
        }
      },
    }, icone('relancer'), 'Relire les fichiers de recettes')));

  // --- Données ------------------------------------------------------------------------

  const fichierImport = h('input', { type: 'file', accept: '.json,application/json', class: 'saisie', 'aria-label': 'Fichier à importer' });
  let modeImport = 'ajouter';
  async function importer() {
    const fichier = fichierImport.files[0];
    if (!fichier) {
      toast('Choisissez d’abord un fichier .json.');
      return;
    }
    let donnees;
    try {
      donnees = JSON.parse(await fichier.text());
    } catch {
      toast('Ce fichier n’est pas un JSON valide.', { type: 'erreur' });
      return;
    }
    if (modeImport === 'remplacer') {
      const ok = await confirmer('Toutes les recettes, le planning et les listes actuels seront remplacés par le contenu du fichier. Pensez à exporter d’abord.',
        { titre: 'Tout remplacer', ok: 'Tout remplacer', danger: true });
      if (!ok) return;
    }
    try {
      const bilan = await api.post('/import', { donnees, mode: modeImport });
      await chargerMeta(true);
      toast(`Import terminé : ${f.pluriel(bilan.recettes, 'recette ajoutée', 'recettes ajoutées')}${bilan.recettes_ignorees ? `, ${f.pluriel(bilan.recettes_ignorees, 'déjà présente', 'déjà présentes')}` : ''}.`);
      rafraichir();
    } catch (e) {
      erreur(e);
    }
  }

  const donneesCarte = carte('Sauvegarde',
    h('div', { class: 'barre-actions' },
      h('a', { class: 'btn', href: '/api/export', download: '' }, icone('telecharger'), 'Exporter tout (JSON)'),
      h('a', { class: 'btn', href: '/api/sauvegarde.sqlite', download: '' }, icone('telecharger'), 'Télécharger la base')),
    h('p', { class: 'aide' }, 'La base contient aussi le planning, l’historique et les listes. Une carte SD peut lâcher : gardez une copie ailleurs de temps en temps.'),
    reglage('Importer un fichier', 'Un export de Popote ou une liste de recettes au même format.',
      fichierImport,
      segments([{ valeur: 'ajouter', libelle: 'Ajouter ce qui manque' }, { valeur: 'remplacer', libelle: 'Tout remplacer' }],
        modeImport, (v) => { modeImport = v; }, 'Mode d’import'),
      h('div', {}, h('button', { type: 'button', class: 'btn', onclick: importer }, icone('envoyer'), 'Importer'))),
    meta.nb_exemples ? reglage('Recettes d’exemple', `${f.pluriel(meta.nb_exemples, 'recette')} d’exemple`,
      h('div', {}, h('button', {
        type: 'button', class: 'btn btn-danger',
        onclick: async () => {
          const ok = await confirmer('Les recettes d’exemple seront supprimées (leurs fichiers vont dans data/recettes/corbeille). Vos propres recettes ne bougent pas.',
            { titre: 'Supprimer les exemples', ok: 'Supprimer les exemples', danger: true });
          if (!ok) return;
          try {
            const { supprimees } = await api.post('/exemples/supprimer');
            await chargerMeta(true);
            toast(`${f.pluriel(supprimees, 'recette d’exemple supprimée', 'recettes d’exemple supprimées')}.`);
            rafraichir();
          } catch (e) {
            erreur(e);
          }
        },
      }, icone('poubelle'), 'Supprimer les recettes d’exemple'))) : null);

  racine.append(
    h('header', { class: 'page-tete' }, h('div', {}, h('h1', {}, 'Réglages'), h('p', {}, `Popote ${meta.version}`))),
    h('div', { class: 'reglages' }, apparence, repas, tirage, equilibre, courses, types, ingredients, fichiersCarte, donneesCarte));
}
