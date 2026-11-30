// Démarrage et navigation (adresses du type #/recettes?q=tomate).

import { chargerMeta } from './etat.js';
import { definirRouteur, lireAdresse, memoriserPrecedente, positionARestaurer } from './nav.js';
import { h, icone } from './ui.js';
import * as courses from './pages/courses.js';
import * as edition from './pages/edition.js';
import * as fiche from './pages/fiche.js';
import * as historique from './pages/historique.js';
import * as ingredients from './pages/ingredients.js';
import * as recettes from './pages/recettes.js';
import * as reglages from './pages/reglages.js';
import * as saisons from './pages/saisons.js';
import * as semaine from './pages/semaine.js';

const ROUTES = [
  { motif: /^\/semaine$/, page: semaine.afficher, nav: 'semaine', titre: 'Semaine' },
  { motif: /^\/historique$/, page: historique.afficher, nav: 'semaine', titre: 'Historique' },
  { motif: /^\/recettes$/, page: recettes.afficher, nav: 'recettes', titre: 'Recettes' },
  { motif: /^\/recette\/nouvelle$/, page: (r, p) => edition.afficher(r, p, null), nav: 'recettes', titre: 'Nouvelle recette' },
  { motif: /^\/recette\/(\d+)$/, page: (r, p, m) => fiche.afficher(r, p, Number(m[1])), nav: 'recettes', titre: 'Recette' },
  { motif: /^\/recette\/(\d+)\/modifier$/, page: (r, p, m) => edition.afficher(r, p, Number(m[1])), nav: 'recettes', titre: 'Modifier la recette' },
  { motif: /^\/courses$/, page: courses.afficher, nav: 'courses', titre: 'Courses' },
  { motif: /^\/saisons$/, page: saisons.afficher, nav: 'saisons', titre: 'Saisons' },
  { motif: /^\/reglages$/, page: reglages.afficher, nav: 'reglages', titre: 'Réglages' },
  { motif: /^\/ingredients$/, page: ingredients.afficher, nav: 'reglages', titre: 'Ingrédients' },
];

let generation = 0;
let cheminPrecedent = null;

async function router() {
  const { chemin, params } = lireAdresse();
  const route = ROUTES.find((r) => r.motif.test(chemin));
  if (!route) {
    location.replace('#/semaine');
    return;
  }
  for (const lien of document.querySelectorAll('[data-nav]')) {
    if (lien.dataset.nav === route.nav) lien.setAttribute('aria-current', 'page');
    else lien.removeAttribute('aria-current');
  }
  document.title = `${route.titre} – Popote`;

  const racine = document.getElementById('page');
  const numero = ++generation;
  const attente = setTimeout(() => {
    if (numero === generation) racine.replaceChildren(h('p', { class: 'chargement' }, 'Chargement…'));
  }, 250);
  try {
    await chargerMeta();
    const contenu = h('div', { class: 'contenu' });
    await route.page(contenu, params, chemin.match(route.motif));
    if (numero !== generation) return;
    racine.replaceChildren(contenu);
    const position = positionARestaurer(location.hash);
    if (chemin !== cheminPrecedent) racine.focus({ preventScroll: true });
    if (position !== undefined) window.scrollTo(0, position);
    else if (chemin !== cheminPrecedent) window.scrollTo(0, 0);
    cheminPrecedent = chemin;
  } catch (e) {
    if (numero !== generation) return;
    console.error(e);
    racine.replaceChildren(
      h('div', { class: 'note note-erreur', role: 'alert' }, icone('attention'),
        h('div', {}, h('strong', {}, 'Cette page ne peut pas s’afficher. '), e.message,
          h('p', {}, h('a', { href: location.hash, onclick: () => setTimeout(router) }, 'Réessayer')))),
    );
  } finally {
    clearTimeout(attente);
  }
}

function boutonTheme() {
  const pied = document.querySelector('.nav-pied');
  if (!pied || !window.popoteTheme) return;
  const bouton = h('button', { type: 'button', class: 'btn btn-discret', onclick: () => {
    window.popoteTheme.choisir(window.popoteTheme.effectif() === 'sombre' ? 'clair' : 'sombre');
  } });
  const maj = () => {
    const sombre = window.popoteTheme.effectif() === 'sombre';
    bouton.replaceChildren(icone(sombre ? 'soleil' : 'lune'), sombre ? 'Thème clair' : 'Thème sombre');
  };
  document.addEventListener('popote:theme', maj);
  maj();
  pied.replaceChildren(bouton);
}

boutonTheme();
definirRouteur(router);
window.addEventListener('hashchange', (e) => {
  // La page quittée est encore affichée : on garde son adresse et sa hauteur.
  memoriserPrecedente(new URL(e.oldURL).hash, window.scrollY);
  router();
});
router();
