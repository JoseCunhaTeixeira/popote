// Page « Saisons » : les fruits et légumes du mois, à choisir pour la semaine.

import { api } from '../api.js';
import { enregistrerProduits, produitsChoisis } from '../etat.js';
import * as f from '../format.js';
import { ajouterA, h, icone } from '../ui.js';

export async function afficher(racine, params) {
  const moisActuel = new Date().getMonth() + 1;
  const demande = Number(params.get('mois'));
  const mois = demande >= 1 && demande <= 12 ? demande : moisActuel;
  const donnees = await api.get(`/saison?mois=${mois}`);
  const choisis = produitsChoisis();
  const barre = h('div', { class: 'barre-selection', 'aria-live': 'polite' });

  function majBarre() {
    if (!choisis.size) {
      barre.hidden = true;
      return;
    }
    barre.hidden = false;
    const ids = [...choisis].join(',');
    barre.replaceChildren(
      h('span', {}, h('strong', {}, f.pluriel(choisis.size, 'produit choisi', 'produits choisis')),
        ' : le tirage de la semaine les utilisera.'),
      h('div', { class: 'barre-actions' },
        h('a', { class: 'btn', href: `#/recettes?produits=${ids}` }, icone('livre'), 'Voir les recettes'),
        h('a', { class: 'btn btn-primaire', href: '#/semaine' }, icone('calendrier'), 'Planifier la semaine'),
        h('button', {
          type: 'button', class: 'btn btn-discret',
          onclick: () => {
            choisis.clear();
            enregistrerProduits(choisis);
            for (const b of racine.querySelectorAll('.produit')) b.setAttribute('aria-pressed', 'false');
            majBarre();
          },
        }, 'Tout désélectionner')));
  }

  function produitEl(p) {
    const marque = p.arrive && p.dernier ? h('small', { class: 'marque fin' }, 'Seulement ce mois-ci')
      : p.arrive ? h('small', { class: 'marque' }, 'Arrive ce mois-ci')
        : p.dernier ? h('small', { class: 'marque fin' }, 'Dernier mois')
          : null;
    const bouton = h('button', {
      type: 'button', class: 'produit', 'aria-pressed': choisis.has(p.id),
      onclick: () => {
        if (choisis.has(p.id)) choisis.delete(p.id);
        else choisis.add(p.id);
        enregistrerProduits(choisis);
        bouton.setAttribute('aria-pressed', String(choisis.has(p.id)));
        majBarre();
      },
    },
    h('span', { class: 'produit-nom' }, p.nom, icone('coche')),
    marque,
    h('small', {}, p.nb_recettes ? f.pluriel(p.nb_recettes, 'recette') : 'aucune recette'));
    return bouton;
  }

  const section = (titre, produits, aide) => produits.length ? h('section', { class: 'section' },
    h('div', { class: 'section-tete' }, h('h2', {}, titre), h('span', { class: 'aide' }, f.pluriel(produits.length, 'produit'))),
    aide ? h('p', { class: 'aide' }, aide) : null,
    h('div', { class: 'produits' }, produits.map(produitEl))) : null;

  ajouterA(racine,
    h('header', { class: 'page-tete' },
      h('div', {},
        h('h1', {}, `Fruits et légumes de ${f.MOIS[mois - 1]}`),
        h('p', {}, 'Touchez ceux que vous voulez cuisiner : le tirage de la semaine les placera dans au moins une recette.'))),
    h('nav', { class: 'mois', 'aria-label': 'Choisir le mois' },
      f.MOIS_COURTS.map((nom, i) => h('a', {
        href: `#/saisons?mois=${i + 1}`, 'aria-current': i + 1 === mois ? 'true' : null,
        'aria-label': f.MOIS[i], title: i + 1 === moisActuel ? 'Ce mois-ci' : null,
      }, nom))),
    section('Légumes', donnees.legumes),
    section('Fruits', donnees.fruits),
    section('Toute l’année', donnees.toute_annee, 'Disponibles en toutes saisons (ou presque) : ils ne rendent jamais une recette hors saison.'),
    h('p', { class: 'aide section' }, 'Calendrier de l’ADEME (Impact CO2) pour la France métropolitaine ; ail, oignon, échalote, carotte et pomme de terre, qui se conservent, comptent toute l’année. Les mois de chaque produit se modifient dans ',
      h('a', { href: '#/ingredients' }, 'Réglages → Ingrédients'), '.'),
    barre,
  );
  majBarre();
}
