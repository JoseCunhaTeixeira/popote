// Page « Recettes » : chercher, filtrer, ouvrir ou ajouter une recette.

import { api, qs } from '../api.js';
import { getMeta } from '../etat.js';
import * as f from '../format.js';
import { majParams } from '../nav.js';
import { erreur, h, icone, puces, retarder, selecteur, vide } from '../ui.js';
import { LIBELLES_FREQUENCE, ligneRecette } from '../composants.js';

const entiers = (texte) => (texte || '').split(',').map(Number).filter(Boolean);

export async function afficher(racine, params) {
  const meta = getMeta();
  const mois = new Date().getMonth() + 1;
  const etat = {
    q: params.get('q') || '',
    types: new Set(entiers(params.get('types'))),
    saison: params.get('saison') === '1',
    categorie: params.get('categorie') || '',
    frequence: params.get('frequence') || '',
    produits: entiers(params.get('produits')),
  };
  const nomsProduits = new Map();
  if (etat.produits.length) {
    const ingredients = await api.get('/ingredients');
    for (const i of ingredients) nomsProduits.set(i.id, i.nom);
  }

  const liste = h('ul', { class: 'liste-recettes' });
  const compte = h('p', { class: 'compte', 'aria-live': 'polite' });
  const resultats = h('div', {});
  const bandeau = h('div', {});

  async function charger() {
    const p = new URLSearchParams();
    if (etat.q) p.set('q', etat.q);
    if (etat.types.size) p.set('types', [...etat.types].join(','));
    if (etat.saison) p.set('saison', '1');
    if (etat.categorie) p.set('categorie', etat.categorie);
    if (etat.frequence) p.set('frequence', etat.frequence);
    if (etat.produits.length) p.set('produits', etat.produits.join(','));
    majParams(p);
    try {
      const recettes = await api.get(`/recettes${qs({
        q: etat.q, types: [...etat.types], categorie: etat.categorie, frequence: etat.frequence,
        produits: etat.produits, saison: etat.saison, mois,
      })}`);
      rendre(recettes);
    } catch (e) {
      erreur(e);
    }
  }

  const filtreActif = () => etat.q || etat.types.size || etat.saison || etat.categorie || etat.frequence || etat.produits.length;

  function rendre(recettes) {
    rendreBandeau();
    if (!recettes.length) {
      compte.textContent = '';
      resultats.replaceChildren(filtreActif()
        ? vide('Aucune recette ne correspond', 'Essayez avec moins de filtres.',
          h('button', { type: 'button', class: 'btn', onclick: effacer }, 'Effacer les filtres'))
        : vide('Aucune recette pour l’instant',
          'Ajoutez-en une ici, ou déposez des fichiers dans le dossier data/recettes (voir son LISEZMOI).',
          h('a', { class: 'btn btn-primaire', href: '#/recette/nouvelle' }, icone('plus'), 'Ajouter une recette')));
      return;
    }
    compte.textContent = f.pluriel(recettes.length, 'recette');
    liste.replaceChildren(...recettes.map((r) => h('li', {}, ligneRecette(r, { href: `#/recette/${r.id}`, avecDerniere: true }))));
    resultats.replaceChildren(liste);
  }

  function rendreBandeau() {
    if (!etat.produits.length) {
      bandeau.replaceChildren();
      return;
    }
    bandeau.replaceChildren(h('div', { class: 'note note-info' }, icone('feuille'),
      h('div', { class: 'bandeau-produits' },
        h('span', {}, 'Avec au moins un de ces produits : ', h('strong', {}, etat.produits.map((id) => nomsProduits.get(id) || '?').join(', '))),
        h('button', {
          type: 'button', class: 'btn btn-petit',
          onclick: () => { etat.produits = []; charger(); },
        }, icone('croix'), 'Retirer ce filtre'))));
  }

  function effacer() {
    etat.q = '';
    etat.types.clear();
    etat.saison = false;
    etat.categorie = '';
    etat.frequence = '';
    etat.produits = [];
    saisie.value = '';
    location.hash = '#/recettes';
  }

  const saisie = h('input', {
    type: 'search', class: 'saisie', value: etat.q, placeholder: 'Rechercher une recette, un ingrédient…',
    'aria-label': 'Rechercher une recette', autocomplete: 'off',
  });
  saisie.addEventListener('input', retarder(() => { etat.q = saisie.value.trim(); charger(); }, 220));

  const boutonSaison = h('button', {
    type: 'button', class: 'puce', 'aria-pressed': etat.saison,
    title: 'Recettes dont tous les fruits et légumes sont de saison ce mois-ci',
    onclick: () => { etat.saison = !etat.saison; boutonSaison.setAttribute('aria-pressed', String(etat.saison)); charger(); },
  }, icone('coche', 'puce-coche'), icone('feuille'), `De saison en ${f.MOIS[mois - 1]}`);

  racine.append(
    h('header', { class: 'page-tete' },
      h('h1', {}, 'Recettes'),
      h('a', { class: 'btn btn-primaire', href: '#/recette/nouvelle' }, icone('plus'), 'Nouvelle recette')),
    h('div', { class: 'recherche' }, icone('loupe'), saisie),
    h('div', { class: 'filtres' },
      h('div', { class: 'filtres-ligne' },
        boutonSaison,
        selecteur([{ valeur: '', libelle: 'Toutes les catégories' }, ...meta.categories.map((c) => ({ valeur: c, libelle: c }))],
          etat.categorie, (v) => { etat.categorie = v; charger(); }, { 'aria-label': 'Catégorie' }),
        selecteur([{ valeur: '', libelle: 'Toutes les fréquences' },
          ...Object.entries(LIBELLES_FREQUENCE).map(([valeur, libelle]) => ({ valeur, libelle }))],
        etat.frequence, (v) => { etat.frequence = v; charger(); }, { 'aria-label': 'Fréquence dans le tirage' })),
      puces(meta.types.map((t) => ({ valeur: t.id, libelle: t.nom })), etat.types, () => charger(),
        { classe: 'puces-defile', libelle: 'Types de plats' })),
    bandeau,
    compte,
    resultats,
  );

  await charger();
}
