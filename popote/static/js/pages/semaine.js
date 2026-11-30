// Page « Semaine » : un repas par jour, choisi à la main ou tiré au sort.
// Une semaine verrouillée (courses faites) ne se modifie plus.

import { api } from '../api.js';
import {
  chargerMeta, enregistrerFiltres, enregistrerProduits, filtresTirage, getMeta,
  produitsChoisis, semaineDepuisParams,
} from '../etat.js';
import * as f from '../format.js';
import {
  compteur, confirmer, erreur, h, icone, menu, note, puces, retarder, segments, toast, vide,
} from '../ui.js';
import { badgesRecette, choisirRecette, LIBELLES_SAISON } from '../composants.js';

const ANIMER = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Libellé complet sur grand écran, court sur téléphone. */
const libelle = (long, court) => [h('span', { class: 'libelle-long' }, long), h('span', { class: 'libelle-court' }, court)];

export async function afficher(racine, params) {
  const debut = semaineDepuisParams(params);
  const milieu = f.ajouterJours(debut, 3);
  const [initiale, saison, recettes] = await Promise.all([
    api.get(`/planning?semaine=${f.dateIso(debut)}`),
    api.get(`/saison?mois=${milieu.getMonth() + 1}`),
    api.get('/recettes'),
  ]);

  let donnees = initiale;
  let avertissements = [];
  const filtres = filtresTirage();
  const produits = produitsChoisis();
  const nomsRecettes = recettes.map((r) => r.nom);

  const fin = f.lireIso(donnees.fin);
  const enCours = f.debutSemaine(f.aujourdhui(), getMeta().reglages.premier_jour);
  const estEnCours = f.dateIso(debut) === f.dateIso(enCours);
  const lien = (d) => `#/semaine?s=${f.dateIso(d)}`;

  const nbRepas = h('p', {});
  const outils = h('div', { class: 'semaine-outils' });
  const listeJours = h('ol', { class: 'jours', 'aria-label': 'Repas de la semaine' });
  const zoneAvertissements = h('div', { class: 'avertissements', 'aria-live': 'polite' });
  const zoneEquilibre = h('div', {});
  const resumePanneau = h('span', { class: 'resume-filtres' });
  const aideJours = h('p', { class: 'aide aide-jours' },
    'Choisissez un plat pour un jour : il est épinglé et le tirage complète les autres jours. ',
    'Le dé d’un jour ne change que ce jour-là.');
  let boutonVider = null;

  // --- Actions ---------------------------------------------------------------

  async function modifierJour(date, modifs, { rendre = true } = {}) {
    try {
      donnees = await api.put(`/planning/${date}`, modifs);
      if (rendre) rendreJours();
      rendreEquilibre();
      return true;
    } catch (e) {
      erreur(e);
      return false;
    }
  }

  async function tirer(mode, jour = null) {
    const avant = donnees.jours.map((j) => ({ date: j.date, recette_id: j.recette?.id ?? null, fixe: j.fixe }));
    try {
      const resultat = await api.post('/planning/tirage', {
        semaine: donnees.semaine,
        mode,
        jour,
        filtres: { types: [...filtres.types], produits: [...produits], saison: filtres.saison },
      });
      donnees = resultat;
      avertissements = resultat.avertissements;
      rendreJours(resultat.tires);
      rendreAvertissements();
      rendreEquilibre();
      if (mode !== 'jour' && resultat.tires.length) {
        const changes = avant.filter((a) => resultat.tires.includes(a.date));
        toast(mode === 'tout' ? 'Semaine relancée.' : `${f.pluriel(resultat.tires.length, 'jour')} complété${resultat.tires.length > 1 ? 's' : ''}.`, {
          action: { libelle: 'Annuler', faire: () => annuler(changes) },
        });
      } else if (!resultat.tires.length && !avertissements.length) {
        toast('Tous les jours ont déjà une recette. « Tout relancer » tire à nouveau les jours non épinglés.');
      }
    } catch (e) {
      erreur(e);
    }
  }

  async function annuler(etats) {
    try {
      for (const etat of etats) {
        donnees = await api.put(`/planning/${etat.date}`, { recette_id: etat.recette_id, ...(etat.recette_id ? { fixe: etat.fixe } : {}) });
      }
      avertissements = [];
      rendreJours();
      rendreAvertissements();
      rendreEquilibre();
    } catch (e) {
      erreur(e);
    }
  }

  async function vider() {
    const avant = donnees.jours.filter((j) => j.actif && j.recette)
      .map((j) => ({ date: j.date, recette_id: j.recette.id, fixe: j.fixe }));
    if (!avant.length) return;
    const n = avant.length;
    const ok = await confirmer(
      `${n === 1 ? 'La recette prévue' : `Les ${n} recettes prévues`} ${f.periode(debut, fin)} `
      + `${n === 1 ? 'sera retirée' : 'seront retirées'}. Les jours sans repas et le nombre de personnes ne changent pas.`,
      { titre: 'Vider la semaine', ok: 'Vider la semaine', danger: true });
    if (!ok) return;
    try {
      donnees = await api.post('/planning/vider', { semaine: donnees.semaine });
      avertissements = [];
      rendreJours();
      rendreAvertissements();
      rendreEquilibre();
      toast('Semaine vidée.', { action: { libelle: 'Annuler', faire: () => annuler(avant) } });
    } catch (e) {
      erreur(e);
    }
  }

  async function verrouiller(verrouillee) {
    try {
      donnees = await api.post('/planning/verrou', { semaine: donnees.semaine, verrouillee });
      avertissements = [];
      rendreOutils();
      rendreJours();
      rendreAvertissements();
      outils.querySelector(`[data-focus="${verrouillee ? 'deverrouiller' : 'verrouiller'}"]`)?.focus();
      toast(verrouillee ? 'Semaine verrouillée : les repas et les quantités ne changent plus.' : 'Semaine déverrouillée.');
    } catch (e) {
      erreur(e);
    }
  }

  // --- Barre d'outils ------------------------------------------------------------

  function rendreOutils() {
    if (donnees.verrouillee) {
      boutonVider = null;
      outils.replaceChildren(h('div', { class: 'verrou' },
        icone('cadenas'),
        h('p', { class: 'verrou-texte' },
          h('strong', {}, 'Semaine verrouillée'),
          h('span', {}, 'Les courses sont faites : plus de tirage ni de changement.')),
        h('button', {
          type: 'button', class: 'btn btn-petit', dataset: { focus: 'deverrouiller' },
          onclick: () => verrouiller(false),
        }, icone('cadenas-ouvert'), 'Déverrouiller')));
      return;
    }
    boutonVider = h('button', {
      type: 'button', class: 'btn btn-danger', title: 'Retirer toutes les recettes de la semaine', onclick: vider,
    }, icone('poubelle'), libelle('Vider la semaine', 'Vider'));
    outils.replaceChildren(
      h('div', { class: 'actions-semaine' },
        h('button', { type: 'button', class: 'btn btn-primaire', onclick: () => tirer('completer') },
          icone('de'), libelle('Compléter au hasard', 'Compléter')),
        h('button', {
          type: 'button', class: 'btn', onclick: () => tirer('tout'),
          title: 'Tire à nouveau tous les jours, sauf les recettes épinglées',
        }, icone('relancer'), 'Tout relancer'),
        h('button', {
          type: 'button', class: 'btn', dataset: { focus: 'verrouiller' }, onclick: () => verrouiller(true),
          title: 'Courses faites : plus de tirage ni de changement pour cette semaine',
        }, icone('cadenas'), 'Verrouiller'),
        boutonVider),
      h('div', { class: 'personnes-defaut' },
        h('span', {}, 'Personnes par défaut'),
        compteur(donnees.personnes_defaut, {
          min: 1, max: 30, libelle: 'Personnes par défaut', onChange: retarder(async (n) => {
            try {
              await api.put('/reglages', { personnes: n });
              await chargerMeta(true);
              donnees = await api.get(`/planning?semaine=${donnees.semaine}`);
              rendreJours();
            } catch (e) {
              erreur(e);
            }
          }, 500),
        })));
  }

  // --- Jours -------------------------------------------------------------------

  function jourEl(jour) {
    const verrouillee = donnees.verrouillee;
    const d = f.lireIso(jour.date);
    const estAujourdhui = jour.date === f.dateIso(f.aujourdhui());
    const r = jour.recette;
    const li = h('li', {
      class: ['jour', !jour.actif && 'inactif', jour.actif && !r && 'libre', estAujourdhui && 'aujourdhui'],
      dataset: { date: jour.date },
    });
    const marge = h('div', { class: 'jour-marge' },
      h('span', { class: 'jour-quand' },
        h('span', { class: 'jour-nom' }, f.majuscule(f.nomJour(d))),
        h('span', { class: 'jour-date' }, f.jourMois(d)),
        estAujourdhui ? h('span', { class: 'visuellement-cache' }, "(aujourd'hui)") : null));
    const corps = h('div', { class: 'jour-corps' });
    li.append(marge, corps);

    if (!jour.actif) {
      corps.append(h('p', { class: 'jour-statut' }, 'Pas de repas prévu'));
      if (!verrouillee) {
        corps.append(h('div', { class: 'jour-actions' },
          h('button', {
            type: 'button', class: 'btn btn-petit', dataset: { focus: `${jour.date}:actif` },
            onclick: () => modifierJour(jour.date, { actif: true }),
          }, icone('plus'), 'Prévoir un repas')));
      }
      return li;
    }

    if (r) {
      corps.append(
        h('a', { class: 'jour-recette', href: `#/recette/${r.id}?personnes=${jour.personnes_effectives}` },
          h('span', { class: 'nom-tire' }, r.nom)),
        h('div', { class: 'jour-infos' },
          r.temps_total ? h('span', {}, icone('horloge'), f.duree(r.temps_total)) : null,
          r.types.length ? h('span', {}, r.types.join(', ')) : null,
          jour.fixe ? h('span', { class: 'badge badge-bleu' }, icone('epingle'), 'Choisie') : null,
          badgesRecette(r)));
    } else {
      corps.append(h('p', { class: 'jour-statut' }, 'Rien de prévu'));
    }

    if (verrouillee) {
      const n = jour.personnes_effectives;
      marge.append(h('span', { class: 'personnes-lecture', title: f.pluriel(n, 'personne') },
        icone('personne'), String(n), h('span', { class: 'visuellement-cache' }, n > 1 ? ' personnes' : ' personne')));
      return li;
    }

    const personnes = compteur(jour.personnes_effectives, {
      min: 1, max: 30, libelle: `Personnes pour le repas du ${f.dateLongue(d)}`, icone: 'personne',
      onChange: retarder((n) => modifierJour(jour.date, { personnes: n === donnees.personnes_defaut ? null : n }, { rendre: false }), 450),
    });
    if (jour.personnes !== null) personnes.classList.add('compteur-perso');
    marge.append(personnes);

    corps.append(h('div', { class: 'jour-actions' },
      h('button', {
        type: 'button', class: 'btn btn-petit', dataset: { focus: `${jour.date}:tirer` },
        title: r ? 'Tirer une autre recette pour ce jour seulement' : 'Tirer une recette au sort pour ce jour',
        onclick: () => tirer('jour', jour.date),
      }, icone('de'), libelle(r ? 'Autre recette' : 'Tirer au sort', r ? 'Autre' : 'Tirer')),
      h('button', {
        type: 'button', class: 'btn btn-petit', dataset: { focus: `${jour.date}:choisir` },
        'aria-label': `Choisir la recette du ${f.dateLongue(d)}`,
        onclick: () => choisirRecette({
          titre: `Plat du ${f.dateLongue(d)}`,
          mois: d.getMonth() + 1,
          onChoix: (choisie) => modifierJour(jour.date, { recette_id: choisie.id, fixe: true }),
        }),
      }, icone('loupe'), h('span', { class: 'libelle-long' }, 'Choisir')),
      r ? h('button', {
        type: 'button', class: 'btn-icone', 'aria-pressed': jour.fixe, dataset: { focus: `${jour.date}:fixe` },
        'aria-label': jour.fixe ? 'Désépingler (« Tout relancer » pourra la changer)' : 'Épingler (gardée par « Tout relancer »)',
        title: jour.fixe ? 'Épinglée : gardée par « Tout relancer »' : 'Épingler cette recette',
        onclick: () => modifierJour(jour.date, { fixe: !jour.fixe }),
      }, icone('epingle')) : null,
      menu(`Autres actions pour le ${f.dateLongue(d)}`, [
        r && { libelle: 'Retirer la recette', icone: 'croix', action: () => modifierJour(jour.date, { recette_id: null }) },
        { libelle: 'Pas de repas ce jour-là', icone: 'calendrier', action: () => modifierJour(jour.date, { actif: false }) },
      ])));
    return li;
  }

  function rendreJours(animes = []) {
    const focus = document.activeElement?.dataset?.focus;
    listeJours.replaceChildren(...donnees.jours.map(jourEl));
    if (focus) listeJours.querySelector(`[data-focus="${focus}"]`)?.focus();
    if (ANIMER && animes.length && nomsRecettes.length > 1) {
      animes.forEach((date, i) => {
        const cible = listeJours.querySelector(`[data-date="${date}"] .nom-tire`);
        if (cible) melanger(cible, 420 + i * 110);
      });
    }
    majNbRepas();
    if (boutonVider) boutonVider.disabled = !donnees.jours.some((j) => j.actif && j.recette);
    aideJours.hidden = donnees.verrouillee;
  }

  function majNbRepas() {
    const n = donnees.jours.filter((j) => j.actif).length;
    nbRepas.textContent = `${f.pluriel(n, 'repas prévu', 'repas prévus')} sur 7`;
  }

  // Le seul moment animé : les noms défilent comme un tirage, puis se posent.
  function melanger(el, duree) {
    const final = el.textContent;
    el.classList.add('melange');
    const minuterie = setInterval(() => {
      el.textContent = nomsRecettes[Math.floor(Math.random() * nomsRecettes.length)];
    }, 65);
    setTimeout(() => {
      clearInterval(minuterie);
      el.textContent = final;
      el.classList.remove('melange');
    }, duree);
  }

  function rendreAvertissements() {
    zoneAvertissements.replaceChildren(
      ...avertissements.map((texte) => note(texte, { fermable: true })));
  }

  function rendreEquilibre() {
    if (!donnees.equilibre.length) {
      zoneEquilibre.replaceChildren(h('p', { class: 'aide' }, 'Aucun objectif. ',
        h('a', { href: '#/reglages' }, 'Ajouter un objectif')));
      return;
    }
    zoneEquilibre.replaceChildren(h('ul', { class: 'equilibre' }, donnees.equilibre.map((e) => {
      const regle = [e.min ? `au moins ${e.min}` : null, e.max !== null ? `au plus ${e.max}` : null].filter(Boolean).join(', ');
      return h('li', {},
        icone(e.ok ? 'coche' : 'attention', e.ok ? 'ok' : 'ko'),
        h('span', {}, h('strong', {}, e.type), ` : ${f.pluriel(e.compte, 'fois', 'fois')} (${regle})`));
    })));
  }

  function majResume() {
    const morceaux = [];
    const types = getMeta().types.filter((t) => filtres.types.has(t.id)).map((t) => t.nom);
    if (types.length) morceaux.push(types.join(', '));
    morceaux.push(LIBELLES_SAISON[filtres.saison || getMeta().reglages.saison].toLowerCase());
    if (produits.size) morceaux.push(f.pluriel(produits.size, 'produit') + ' à cuisiner');
    resumePanneau.textContent = morceaux.join(', ');
  }

  // --- Panneau des préférences du tirage ---------------------------------------

  function panneau() {
    const types = getMeta().types;
    const enSaison = [...saison.legumes, ...saison.fruits];
    const horsListe = [...produits].filter((id) => !enSaison.some((p) => p.id === id));
    const moisNom = f.MOIS[saison.mois - 1];

    const blocProduits = h('div', { class: 'bloc' },
      h('h2', {}, 'À cuisiner cette semaine'),
      h('p', { class: 'aide' }, `Fruits et légumes de ${moisNom}. Chaque produit choisi sera dans au moins une recette de la semaine.`),
      ...[['Légumes', saison.legumes], ['Fruits', saison.fruits]].filter(([, liste]) => liste.length).map(([titre, liste]) => [
        h('h3', {}, titre),
        puces(liste.map((p) => ({ valeur: p.id, libelle: p.nom, titre: p.dernier ? 'Dernier mois de saison' : null })), produits, () => {
          enregistrerProduits(produits);
          majResume();
        }, { libelle: `${titre} à cuisiner` }),
      ]),
      horsListe.length ? h('p', { class: 'aide' }, `${f.pluriel(horsListe.length, 'autre produit choisi')} (hors de ${moisNom}). `,
        h('button', {
          type: 'button', class: 'btn btn-discret btn-petit',
          onclick: () => { for (const id of horsListe) produits.delete(id); enregistrerProduits(produits); rafraichirPanneau(); },
        }, 'Les retirer')) : null,
      h('a', { href: '#/saisons', class: 'aide' }, 'Voir le calendrier des saisons'));

    const details = h('details', { class: 'panneau-repli panneau-tirage', open: window.matchMedia('(min-width: 1100px)').matches },
      h('summary', {}, h('span', {}, 'Préférences du tirage', h('br'), resumePanneau), icone('droite')),
      h('div', { class: 'bloc' },
        h('h2', {}, 'Types de plats'),
        puces(types.map((t) => ({ valeur: t.id, libelle: t.nom })), filtres.types, () => {
          enregistrerFiltres(filtres);
          majResume();
        }, { libelle: 'Types de plats' }),
        h('p', { class: 'aide' }, 'Aucun choisi : tous les types.')),
      h('div', { class: 'bloc' },
        h('h2', {}, 'Saison'),
        segments(
          [{ valeur: 'strict', libelle: 'Uniquement' }, { valeur: 'prefere', libelle: 'De préférence' }, { valeur: 'ignore', libelle: 'Peu importe' }],
          filtres.saison || getMeta().reglages.saison,
          (valeur) => { filtres.saison = valeur; enregistrerFiltres(filtres); majResume(); },
          'Recettes de saison'),
        h('p', { class: 'aide' }, 'Une recette est de saison quand tous ses fruits et légumes le sont. « De préférence » : une recette hors saison a quatre fois moins de chances.')),
      blocProduits,
      h('div', { class: 'bloc' },
        h('h2', {}, 'Équilibre de la semaine'),
        zoneEquilibre,
        h('a', { href: '#/reglages', class: 'aide' }, 'Jours, personnes, plats récents, temps et équilibre : voir Réglages')));
    return details;
  }

  let panneauEl;
  function rafraichirPanneau() {
    const nouveau = panneau();
    panneauEl.replaceWith(nouveau);
    panneauEl = nouveau;
    rendreEquilibre();
    majResume();
  }

  // --- Mise en page ----------------------------------------------------------------

  // En haut, la semaine affichée (« Semaine prochaine », « 7 – 13 décembre ») ;
  // « Aujourd’hui » ramène à la semaine en cours et garde sa place pour que
  // les flèches ne bougent pas d’une semaine à l’autre.
  const entete = h('header', { class: 'page-tete' },
    h('div', {},
      h('h1', { class: 'titre-semaine' },
        h('span', { class: ['surtitre', estEnCours && 'surtitre-actuel'] }, f.semaineRelative(debut, enCours)),
        h('span', { class: 'titre-dates' }, f.periodeCourte(debut, fin))),
      nbRepas),
    h('nav', { class: 'semaine-nav', 'aria-label': 'Changer de semaine' },
      h('a', { class: 'btn-icone', href: lien(f.ajouterJours(debut, -7)), 'aria-label': 'Semaine précédente', title: 'Semaine précédente' }, icone('gauche')),
      estEnCours
        ? h('button', { type: 'button', class: 'btn btn-petit', disabled: true, title: 'Vous êtes sur la semaine en cours' }, 'Aujourd’hui')
        : h('a', { class: 'btn btn-petit', href: lien(enCours), title: 'Revenir à la semaine en cours' }, 'Aujourd’hui'),
      h('a', { class: 'btn-icone', href: lien(f.ajouterJours(debut, 7)), 'aria-label': 'Semaine suivante', title: 'Semaine suivante' }, icone('droite')),
      h('a', { class: 'btn btn-discret btn-petit lien-historique', href: '#/historique' }, icone('historique'), 'Historique')));
  majNbRepas();

  if (!recettes.length) {
    racine.append(entete,
      vide('Aucune recette pour l’instant',
        'Ajoutez des recettes dans l’application, ou des fichiers dans le dossier data/recettes, puis tirez la semaine au sort.',
        h('a', { class: 'btn btn-primaire', href: '#/recette/nouvelle' }, icone('plus'), 'Ajouter une recette')));
    return;
  }

  panneauEl = panneau();
  racine.append(entete, h('div', { class: 'planificateur' },
    h('section', { 'aria-label': 'Jours de la semaine' },
      outils,
      zoneAvertissements,
      listeJours,
      aideJours,
      h('div', { class: 'pied-semaine' },
        h('a', { class: 'btn btn-primaire', href: `#/courses?s=${donnees.semaine}` }, icone('panier'), 'Voir la liste de courses'))),
    panneauEl));

  rendreOutils();
  rendreJours();
  rendreEquilibre();
  majResume();
}
