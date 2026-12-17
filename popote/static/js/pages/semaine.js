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

// Semaine affichée juste avant : la frise glisse d'elle à la nouvelle.
let semainePrecedente = null;

export async function afficher(racine, params) {
  const debut = semaineDepuisParams(params);
  const enCours = f.debutSemaine(f.aujourdhui(), getMeta().reglages.premier_jour);
  // La frise montre la semaine affichée et celle en cours, avec 4 semaines avant et 6 après.
  const premiere = f.ajouterJours(debut < enCours ? debut : enCours, -7 * 4);
  const nbSemaines = Math.abs(f.ecartSemaines(debut, enCours)) + 11;
  const milieu = f.ajouterJours(debut, 3);
  const [initiale, saison, recettes, semaines] = await Promise.all([
    api.get(`/planning?semaine=${f.dateIso(debut)}`),
    api.get(`/saison?mois=${milieu.getMonth() + 1}`),
    api.get('/recettes'),
    api.get(`/planning/frise?debut=${f.dateIso(premiere)}&semaines=${nbSemaines}`),
  ]);

  let donnees = initiale;
  let avertissements = [];
  const filtres = filtresTirage();
  const produits = produitsChoisis();
  const nomsRecettes = recettes.map((r) => r.nom);

  const fin = f.lireIso(donnees.fin);
  const lien = (d) => `#/semaine?s=${f.dateIso(d)}`;

  const resumeSemaine = h('p', { class: 'semaine-resume' });
  const outils = h('div', { class: 'semaine-outils' });
  const listeJours = h('ol', { class: 'jours', 'aria-label': 'Repas de la semaine' });
  const zoneAvertissements = h('div', { class: 'avertissements', 'aria-live': 'polite' });
  const zoneEquilibre = h('div', {});
  const resumePanneau = h('span', { class: 'resume-filtres' });
  const aideJours = h('p', { class: 'aide aide-jours' },
    'Choisissez un plat pour un jour : il est épinglé et le tirage complète les autres jours. ',
    'Le dé d’un jour ne change que ce jour-là. Les flèches font passer un plat, avec son nombre de personnes, au jour d’avant ou d’après.');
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

  // Nombre de personnes d'un jour, enregistré un peu après le dernier clic : un
  // enregistreur par jour, gardé d'un affichage à l'autre pour que `deplacer` le trouve.
  const enregistreurs = new Map();
  function enregistreurPersonnes(date) {
    if (!enregistreurs.has(date)) {
      enregistreurs.set(date, retarder(
        (n) => modifierJour(date, { personnes: n === donnees.personnes_defaut ? null : n }, { rendre: false }), 450));
    }
    return enregistreurs.get(date);
  }

  // Tout le contenu de `jour` (plat, épingle, personnes) passe à `cible`, qui prend sa place.
  let deplacement = false;
  async function deplacer(jour, cible, sens) {
    if (deplacement) return; // un double clic ne remet pas le plat où il était
    deplacement = true;
    try {
      // Un nombre de personnes pas encore enregistré part avec son plat, pas après lui.
      await Promise.all([jour.date, cible.date].map((date) => enregistreurs.get(date)?.maintenant()));
      donnees = await api.post('/planning/echanger', { jour: jour.date, avec: cible.date });
    } catch (e) {
      erreur(e);
      return;
    } finally {
      deplacement = false;
    }
    rendreJours();
    // Le focus suit le plat : appuyer encore le déplace d'un jour de plus dans le même sens.
    const meme = listeJours.querySelector(`[data-focus="${cible.date}:${sens}"]`);
    const autre = listeJours.querySelector(`[data-focus="${cible.date}:${sens === 'haut' ? 'bas' : 'haut'}"]`);
    (meme && !meme.disabled ? meme : autre)?.focus();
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
      toast(verrouillee ? 'Semaine verrouillée.' : 'Semaine déverrouillée.');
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

    const lienRecette = r
      ? h('a', { class: 'jour-recette', href: `#/recette/${r.id}?personnes=${jour.personnes_effectives}` },
        h('span', { class: 'nom-tire' }, r.nom))
      : null;
    if (r) {
      corps.append(
        lienRecette,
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

    const enregistrerPersonnes = enregistreurPersonnes(jour.date);
    const personnes = compteur(jour.personnes_effectives, {
      min: 1, max: 30, libelle: `Personnes pour le repas du ${f.dateLongue(d)}`, icone: 'personne',
      onChange: (n) => {
        // Tout de suite, sans attendre l'enregistrement : la recette s'ouvre pour ce nombre.
        if (lienRecette) lienRecette.href = `#/recette/${r.id}?personnes=${n}`;
        personnes.classList.toggle('compteur-perso', n !== donnees.personnes_defaut);
        enregistrerPersonnes(n);
      },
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
    const [avant, apres] = voisins(jour);
    if (r && (avant || apres)) {
      corps.classList.add('deplacable');
      corps.append(fleches(jour, avant, apres));
    }
    return li;
  }

  // Jours de repas juste avant et juste après `jour` dans la semaine (les jours sans repas sont sautés).
  function voisins(jour) {
    const actifs = donnees.jours.filter((j) => j.actif);
    const i = actifs.indexOf(jour);
    return [actifs[i - 1] ?? null, actifs[i + 1] ?? null];
  }

  function fleches(jour, avant, apres) {
    const fleche = (sens, cible, sansCible) => {
      const texte = cible ? `Déplacer au ${f.dateLongue(f.lireIso(cible.date))}` : sansCible;
      return h('button', {
        type: 'button', class: 'btn-icone', disabled: !cible, dataset: { focus: `${jour.date}:${sens}` },
        'aria-label': texte, title: texte, onclick: () => deplacer(jour, cible, sens),
      }, icone(sens));
    };
    return h('div', { class: 'jour-deplacer', role: 'group', 'aria-label': 'Changer de jour' },
      fleche('haut', avant, 'Déplacer plus tôt'),
      fleche('bas', apres, 'Déplacer plus tard'));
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
    majResumeSemaine();
    if (boutonVider) boutonVider.disabled = !donnees.jours.some((j) => j.actif && j.recette);
    aideJours.hidden = donnees.verrouillee;
  }

  function majResumeSemaine() {
    const actifs = donnees.jours.filter((j) => j.actif);
    const choisis = actifs.filter((j) => j.recette).length;
    resumeSemaine.textContent = actifs.length
      ? `${f.pluriel(choisis, 'recette choisie', 'recettes choisies')} sur ${f.pluriel(actifs.length, 'repas', 'repas')}`
      : 'Aucun repas prévu cette semaine';
    const puce = piste.querySelector('[aria-current="page"]');
    if (puce) {
      majPuce(puce, {
        semaine: donnees.semaine, fin: donnees.fin, repas: actifs.length, choisis, verrouillee: donnees.verrouillee,
      });
    }
  }

  // --- Frise des semaines --------------------------------------------------------
  // On la fait glisser, on touche une semaine pour l'ouvrir, ou on avance et recule
  // d'une semaine avec les flèches. La barre de chaque semaine montre les repas choisis.

  function puceSemaine(s) {
    const d = f.lireIso(s.semaine);
    const el = h('a', {
      class: ['frise-semaine', s.semaine === f.dateIso(enCours) && 'frise-actuelle'],
      href: lien(d), dataset: { semaine: s.semaine },
      'aria-current': s.semaine === f.dateIso(debut) ? 'page' : null,
    },
      h('span', { class: 'frise-quand' }, f.semaineRelative(d, enCours, { court: true }), icone('cadenas')),
      h('span', { class: 'frise-dates' }, f.periodeMini(d, f.lireIso(s.fin))),
      h('span', { class: 'frise-barre' }, h('span', {})));
    majPuce(el, s);
    return el;
  }

  function majPuce(el, s) {
    const d = f.lireIso(s.semaine);
    // Largeur posée par le CSSOM : la politique de sécurité refuse les attributs style.
    el.querySelector('.frise-barre > span').style.width = `${s.repas ? Math.round((100 * s.choisis) / s.repas) : 0}%`;
    el.classList.toggle('frise-verrouillee', s.verrouillee);
    el.setAttribute('aria-label', `${f.semaineRelative(d, enCours)}, ${f.periode(d, f.lireIso(s.fin))} : `
      + `${s.choisis} sur ${f.pluriel(s.repas, 'repas', 'repas')}${s.verrouillee ? ', verrouillée' : ''}`);
  }

  function centrerFrise() {
    const cible = piste.querySelector('[aria-current="page"]');
    if (!cible) return;
    const position = (el) => el.offsetLeft - (piste.clientWidth - el.offsetWidth) / 2;
    const depart = semainePrecedente && semainePrecedente !== donnees.semaine
      ? piste.querySelector(`[data-semaine="${semainePrecedente}"]`) : null;
    semainePrecedente = donnees.semaine;
    if (ANIMER && depart) {
      piste.scrollLeft = position(depart);
      requestAnimationFrame(() => piste.scrollTo({ left: position(cible), behavior: 'smooth' }));
    } else {
      piste.scrollLeft = position(cible);
    }
  }

  const piste = h('div', { class: 'frise-piste' }, semaines.map(puceSemaine));
  const frise = h('nav', { class: 'frise', 'aria-label': 'Semaines' },
    h('a', { class: 'frise-fleche frise-avant', href: lien(f.ajouterJours(debut, -7)), 'aria-label': 'Semaine précédente', title: 'Semaine précédente' },
      icone('gauche')),
    piste,
    h('a', { class: 'frise-fleche frise-apres', href: lien(f.ajouterJours(debut, 7)), 'aria-label': 'Semaine suivante', title: 'Semaine suivante' },
      icone('droite')));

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

  // En haut, la frise ; dessous, où en est la semaine affichée.
  const entete = [
    h('h1', { class: 'visuellement-cache' }, `${f.semaineRelative(debut, enCours)} : semaine ${f.periode(debut, fin)}`),
    frise,
    h('div', { class: 'semaine-info' },
      resumeSemaine,
      h('a', { class: 'btn btn-discret btn-petit', href: '#/historique', 'aria-label': 'Historique', title: 'Historique' },
        icone('historique'), h('span', { class: 'historique-texte' }, 'Historique'))),
  ];
  majResumeSemaine();
  requestAnimationFrame(centrerFrise);

  if (!recettes.length) {
    racine.append(...entete,
      vide('Aucune recette pour l’instant',
        'Ajoutez des recettes dans l’application, ou des fichiers dans le dossier data/recettes, puis tirez la semaine au sort.',
        h('a', { class: 'btn btn-primaire', href: '#/recette/nouvelle' }, icone('plus'), 'Ajouter une recette')));
    return;
  }

  panneauEl = panneau();
  racine.append(...entete, h('div', { class: 'planificateur' },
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
