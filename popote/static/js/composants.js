// Morceaux d'interface partagés entre plusieurs pages.

import { api, qs } from './api.js';
import * as f from './format.js';
import { h, icone, dialogue, erreur, retarder } from './ui.js';

export const LIBELLES_FREQUENCE = {
  souvent: 'Souvent',
  normal: 'Normal',
  rarement: 'Rarement',
  jamais: 'Jamais (bloquée)',
};

export const LIBELLES_SAISON = {
  strict: 'Uniquement de saison',
  prefere: 'De saison de préférence',
  ignore: 'Peu importe',
};

export function urlAuchan(terme) {
  return `https://www.auchan.fr/recherche?text=${encodeURIComponent(terme)}`;
}

/** Badges d'une recette : favorite, bloquée, hors saison, exemple. */
export function badgesRecette(r, { exemple = false } = {}) {
  const badges = [];
  if (r.frequence === 'jamais') badges.push(h('span', { class: 'badge badge-rouge' }, icone('interdit'), 'Bloquée'));
  if (r.frequence === 'rarement') badges.push(h('span', { class: 'badge' }, 'Rarement'));
  if (r.hors_saison?.length) {
    badges.push(h('span', { class: 'badge badge-ambre', title: `Hors saison : ${r.hors_saison.join(', ')}` }, 'Hors saison'));
  }
  if (exemple && r.exemple) badges.push(h('span', { class: 'badge' }, 'Exemple'));
  return badges;
}

/** « Plat principal, 45 min, Soupe, Végétarien » */
export function metaRecette(r, { categorie = true } = {}) {
  const afficherCategorie = categorie && r.categorie !== 'Plat principal';
  return [afficherCategorie && r.categorie, f.duree(r.temps_total), ...(r.types || [])].filter(Boolean).join(', ');
}

/** Ligne de recette cliquable (liste, sélecteur). */
export function ligneRecette(r, { href, onclick, mois, avecDerniere = false } = {}) {
  const contenu = [
    h('span', { class: 'ligne-nom' }, r.nom, r.frequence === 'souvent' ? icone('etoile', 'icone-favori') : null),
    h('span', { class: 'ligne-meta' }, metaRecette(r),
      avecDerniere && r.derniere ? `, servie ${f.depuis(r.derniere)}` : ''),
    h('span', { class: 'ligne-badges' }, badgesRecette(r, { exemple: !onclick })),
  ];
  if (onclick) return h('button', { type: 'button', class: 'ligne-recette', onclick }, contenu);
  return h('a', { class: 'ligne-recette', href }, contenu);
}

/** Fenêtre « Choisir une recette » ; appelle onChoix(recette). */
export function choisirRecette({ titre = 'Choisir une recette', mois, onChoix }) {
  const saisie = h('input', {
    type: 'search', class: 'saisie', placeholder: 'Nom, ingrédient, type…',
    'aria-label': 'Rechercher une recette', autocomplete: 'off',
  });
  const liste = h('ul', { class: 'liste-recettes' });
  const compte = h('p', { class: 'compte', 'aria-live': 'polite' });
  let fenetre;

  const charger = async () => {
    try {
      const recettes = await api.get(`/recettes${qs({ q: saisie.value, mois })}`);
      compte.textContent = recettes.length
        ? `${f.pluriel(recettes.length, 'recette')}${saisie.value ? ' trouvée' + (recettes.length > 1 ? 's' : '') : ''}`
        : 'Aucune recette ne correspond.';
      liste.replaceChildren(...recettes.map((r) =>
        h('li', {}, ligneRecette(r, {
          mois, avecDerniere: true,
          onclick: () => { fenetre.fermer(); onChoix(r); },
        }))));
    } catch (e) {
      erreur(e);
    }
  };
  saisie.addEventListener('input', retarder(charger, 200));

  fenetre = dialogue({
    titre,
    large: true,
    contenu: [
      h('div', { class: 'recherche' }, icone('loupe'), saisie),
      compte,
      liste,
    ],
  });
  charger();
  setTimeout(() => saisie.focus(), 50);
}

/** Les 12 mois, ceux de `mois` mis en valeur, le mois `courant` entouré. */
export function calendrierMois(mois, courant) {
  const actifs = new Set(mois || []);
  return h('div', { class: 'calendrier-mois', role: 'img', 'aria-label': mois?.length
    ? `De saison : ${mois.map((m) => f.MOIS[m - 1]).join(', ')}` : 'Aucun mois de saison' },
  f.INITIALES_MOIS.map((initiale, i) =>
    h('span', { class: [actifs.has(i + 1) && 'oui', courant === i + 1 && 'courant'], title: f.MOIS[i] }, initiale)));
}

/** « de septembre à février », « toute l'année », « en juin, juillet et août »… */
export function plageMois(mois) {
  if (!mois?.length) return '';
  if (mois.length === 12) return "toute l'année";
  const ensemble = new Set(mois);
  const precedent = (m) => ((m + 10) % 12) + 1;
  const suivant = (m) => (m % 12) + 1;
  // Plages continues, y compris à cheval sur deux années (septembre à février).
  const plages = mois.filter((m) => !ensemble.has(precedent(m))).map((debut) => {
    let fin = debut;
    while (ensemble.has(suivant(fin))) fin = suivant(fin);
    return debut === fin ? `en ${f.MOIS[debut - 1]}` : `de ${f.MOIS[debut - 1]} à ${f.MOIS[fin - 1]}`;
  });
  return plages.join(' et ');
}
