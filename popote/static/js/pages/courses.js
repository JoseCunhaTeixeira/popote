// Page « Courses » : la liste de la semaine, par rayon, à cocher en magasin,
// et l'envoi vers le panier Auchan.

import { api } from '../api.js';
import { premierJour, semaineDepuisParams, stock } from '../etat.js';
import * as f from '../format.js';
import { majParams } from '../nav.js';
import { copier, dialogue, erreur, h, icone, interrupteur, menu, note, remplir, toast, vide } from '../ui.js';
import { urlAuchan } from '../composants.js';

// Échange avec le script Auchan : JSON → UTF-8 → base64 « url ».
export function versBase64url(objet) {
  const octets = new TextEncoder().encode(JSON.stringify(objet));
  let binaire = '';
  for (const octet of octets) binaire += String.fromCharCode(octet);
  return btoa(binaire).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function depuisBase64url(texte) {
  let b64 = texte.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const binaire = atob(b64);
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(binaire, (c) => c.charCodeAt(0))));
}

export async function afficher(racine, params) {
  const debut = semaineDepuisParams(params);
  const semaine = f.dateIso(debut);

  if (params.get('auchan')) {
    await enregistrerRetourAuchan(params.get('auchan'), semaine);
    params.delete('auchan');
    majParams(params);
  }

  let liste = await api.get(`/courses?semaine=${semaine}`);
  const fin = f.ajouterJours(debut, 6);
  const zone = h('div', {});
  let details = stock.lire('courses.details', window.matchMedia('(min-width: 700px)').matches);
  // Le placard est ouvert par défaut ; s'il est replié, il le reste (sur cet appareil).
  let placardOuvert = stock.lire('courses.placard', true);
  zone.classList.toggle('sans-details', !details);
  const resume = h('div', { class: 'courses-resume', 'aria-live': 'polite' });

  const tous = () => [...liste.rayons.flatMap((r) => r.articles), ...liste.placard];

  function majResume() {
    const aAcheter = liste.rayons.flatMap((r) => r.articles);
    const restants = aAcheter.filter((a) => !a.coche).length;
    const introuvables = tous().filter((a) => a.auchan === 'introuvable');
    remplir(resume,
      h('p', {}, aAcheter.length
        ? `${f.pluriel(restants, 'article')} à acheter${aAcheter.length - restants ? `, ${f.pluriel(aAcheter.length - restants, 'déjà coché', 'déjà cochés')}` : ''}.`
        : ''),
      introuvables.length ? note([
        h('strong', {}, `${f.pluriel(introuvables.length, 'article introuvable', 'articles introuvables')} chez Auchan, à acheter ailleurs :`),
        h('ul', {}, introuvables.map((a) => h('li', {}, a.nom, a.quantite ? ` (${a.quantite})` : ''))),
      ]) : null,
    );
  }

  async function basculer(article, li, caseACocher) {
    const coche = !article.coche;
    article.coche = coche;
    li.classList.toggle('coche', coche);
    caseACocher.setAttribute('aria-checked', String(coche));
    majResume();
    try {
      await api.put('/courses/etat', { semaine, cle: article.cle, signature: article.quantite, coche });
    } catch (e) {
      article.coche = !coche;
      li.classList.toggle('coche', !coche);
      caseACocher.setAttribute('aria-checked', String(!coche));
      majResume();
      erreur(e);
    }
  }

  function articleEl(article) {
    const li = h('li', { class: ['article', article.coche && 'coche'] });
    const caseACocher = h('button', {
      type: 'button', role: 'checkbox', class: 'article-case', 'aria-checked': article.coche,
      'aria-label': `${article.nom}${article.quantite ? `, ${article.quantite}` : ''}`,
      onclick: () => basculer(article, li, caseACocher),
    }, icone('coche'));
    const statutAuchan = {
      ajoute: h('span', { class: 'badge badge-vert', title: article.auchan_produit }, icone('panier'), 'Dans le panier Auchan'),
      deja: h('span', { class: 'badge badge-vert', title: article.auchan_produit }, icone('panier'), 'Déjà dans le panier'),
      introuvable: h('span', { class: 'badge badge-ambre' }, icone('attention'), 'Introuvable chez Auchan'),
      erreur: h('span', { class: 'badge badge-ambre' }, 'À vérifier sur Auchan'),
    }[article.auchan];
    li.append(
      h('span', { class: 'article-marge' }, caseACocher),
      h('span', { class: 'article-texte', onclick: () => caseACocher.click() },
        h('span', { class: 'article-nom' }, article.nom),
        article.quantite ? h('span', { class: 'article-qte' }, article.quantite) : null,
        article.hors_saison ? h('span', { class: 'badge badge-ambre', title: 'Pas de saison ce mois-ci' }, 'Hors saison') : null,
        statutAuchan || null,
        article.recettes.length
          ? h('span', { class: 'article-pour' }, `Pour : ${article.recettes.join(', ')}`)
          : article.extra ? h('span', { class: 'article-pour' }, 'Ajouté à la main') : null),
      h('span', { class: 'article-actions' },
        h('a', {
          class: 'btn-icone', href: urlAuchan(article.recherche), target: 'auchan', rel: 'noopener',
          'aria-label': `Chercher « ${article.recherche} » sur Auchan`, title: `Chercher « ${article.recherche} » sur Auchan`,
        }, icone('loupe')),
        article.extra ? h('button', {
          type: 'button', class: 'btn-icone', 'aria-label': `Retirer ${article.nom} de la liste`,
          onclick: async () => {
            try {
              await api.suppr(`/courses/extras/${article.id}`);
              await recharger();
            } catch (e) {
              erreur(e);
            }
          },
        }, icone('croix')) : null));
    return li;
  }

  function listeRayons(rayons) {
    return h('div', { class: 'liste-rayons' }, rayons.map((rayon) =>
      h('section', { class: 'rayon', 'aria-label': rayon.nom },
        h('h2', {}, rayon.nom, h('small', {}, f.pluriel(rayon.articles.length, 'article'))),
        h('ul', { class: 'articles' }, rayon.articles.map(articleEl)))));
  }

  function texteListe() {
    const lignes = [`Courses ${f.periode(debut, fin)}`, ''];
    for (const rayon of liste.rayons) {
      const restants = rayon.articles.filter((a) => !a.coche);
      if (!restants.length) continue;
      lignes.push(rayon.nom);
      for (const a of restants) lignes.push(`- ${a.nom}${a.quantite ? ` : ${a.quantite}` : ''}`);
      lignes.push('');
    }
    return lignes.join('\n').trim();
  }

  async function copierListe() {
    const texte = texteListe();
    if (await copier(texte)) {
      toast('Liste copiée : collez-la dans un message ou une note.');
    } else {
      const zoneTexte = h('textarea', { class: 'saisie', rows: 12, readonly: true });
      zoneTexte.value = texte;
      dialogue({ titre: 'Copier la liste', contenu: [h('p', {}, 'Sélectionnez le texte puis copiez-le.'), zoneTexte] });
      setTimeout(() => zoneTexte.select(), 50);
    }
  }

  function remplirAuchan() {
    const avecPlacard = liste.placard_vers_auchan;
    const articles = tous().filter((a) => !a.coche && (avecPlacard || !a.placard));
    if (!articles.length) {
      toast('Tout est déjà coché : rien à ajouter au panier.');
      return;
    }
    const charge = {
      v: 1,
      semaine,
      magasin: liste.magasin_auchan,
      retour: `${location.origin}/#/courses?s=${semaine}`,
      articles: articles.map((a) => ({ c: a.cle, n: a.nom, r: a.recherche, q: a.quantite })),
    };
    const adresse = `https://www.auchan.fr/courses#popote=${versBase64url(charge)}`;
    const magasin = liste.magasin_auchan || 'votre magasin';
    dialogue({
      titre: 'Remplir le panier Auchan',
      contenu: [
        h('p', {}, `${f.pluriel(articles.length, 'article non coché', 'articles non cochés')} vont être cherchés sur auchan.fr. `
          + 'Pour chacun, le produit le plus proche est ajouté au panier (une unité) ; ceux qui ne sont pas trouvés vous seront signalés.'),
        h('ol', {},
          h('li', {}, 'Une seule fois : installez l’extension Violentmonkey (ou Tampermonkey), puis ',
            h('a', { href: '/auchan/popote-auchan.user.js', target: '_blank' }, 'le script Popote pour Auchan'), '.'),
          h('li', {}, `Sur auchan.fr, connectez-vous et choisissez ${magasin} en Drive.`),
          h('li', {}, 'Ouvrez Auchan ci-dessous et confirmez : les articles sont ajoutés un par un.'),
          h('li', {}, 'À la fin, cliquez sur « Revenir à Popote » : les articles ajoutés sont cochés ici, les introuvables signalés.')),
        h('p', { class: 'aide' }, 'Sans extension (sur iPhone par exemple) : la loupe à côté de chaque article ouvre sa recherche sur Auchan.'),
        avecPlacard ? null : h('p', { class: 'aide' }, 'Les articles du placard ne sont pas envoyés (modifiable dans Réglages).'),
      ],
      actions: [
        { libelle: 'Annuler' },
        { libelle: 'Ouvrir Auchan', classe: 'btn-primaire', icone: 'externe', action: (fermer) => { window.open(adresse, '_blank'); fermer(); } },
      ],
    });
  }

  async function recharger() {
    liste = await api.get(`/courses?semaine=${semaine}`);
    rendre();
  }

  async function reinitialiser(quoi) {
    try {
      await api.post('/courses/reinitialiser', { semaine, quoi });
      await recharger();
    } catch (e) {
      erreur(e);
    }
  }

  const saisieExtra = h('input', {
    class: 'saisie', type: 'text', placeholder: 'Ajouter un article : lessive, pain, café…', 'aria-label': 'Article à ajouter',
  });
  const formulaireExtra = h('form', {
    class: 'ajout-article',
    onsubmit: async (e) => {
      e.preventDefault();
      const libelle = saisieExtra.value.trim();
      if (!libelle) return;
      try {
        await api.post('/courses/extras', { semaine, libelle });
        saisieExtra.value = '';
        await recharger();
        saisieExtra.focus();
      } catch (err) {
        erreur(err);
      }
    },
  }, saisieExtra, h('button', { type: 'submit', class: 'btn' }, icone('plus'), 'Ajouter'));

  function rendre() {
    majResume();
    const contenu = [];
    if (!liste.repas.length && !liste.rayons.length) {
      contenu.push(vide('Rien à acheter cette semaine',
        'Aucune recette n’est prévue pour cette semaine.',
        h('a', { class: 'btn btn-primaire', href: `#/semaine?s=${semaine}` }, icone('calendrier'), 'Planifier la semaine')));
    } else {
      if (liste.rayons.length) contenu.push(listeRayons(liste.rayons));
      if (liste.placard.length) {
        const placard = h('details', {
          class: 'placard', open: placardOuvert,
          ontoggle: () => { placardOuvert = placard.open; stock.ecrire('courses.placard', placardOuvert); },
        },
          h('summary', {}, `Placard : ${f.pluriel(liste.placard.length, 'produit')} normalement déjà à la maison`),
          h('p', { class: 'aide' }, 'Vérifiez qu’il en reste. Choisissez ce qui va au placard dans Réglages → Ingrédients.'),
          h('ul', { class: 'articles' }, liste.placard.map(articleEl)));
        contenu.push(placard);
      }
      if (liste.repas.length) {
        contenu.push(h('section', { class: 'section' },
          h('h2', {}, 'Les repas de la semaine'),
          h('ul', { class: 'repas-semaine' }, liste.repas.map((r) =>
            h('li', {},
              h('span', { class: 'quand' }, f.majuscule(f.JOURS_COURTS[f.indiceJour(f.lireIso(r.date))]), ' ', f.jourMoisCourt(f.lireIso(r.date))),
              h('span', {}, h('a', { href: `#/recette/${r.recette_id}?personnes=${r.personnes}` }, r.nom), ` pour ${r.personnes}`))))));
      }
    }
    zone.replaceChildren(...contenu);
  }

  const lien = (d) => `#/courses?s=${f.dateIso(d)}`;
  const enCours = f.debutSemaine(f.aujourdhui(), premierJour());
  racine.append(
    h('header', { class: 'page-tete' },
      h('div', {},
        h('h1', {}, 'Liste de courses'),
        h('p', {}, `${f.semaineRelative(debut, enCours)} · ${f.periodeCourte(debut, fin)}`)),
      h('nav', { class: 'semaine-nav', 'aria-label': 'Changer de semaine' },
        h('a', { class: 'btn-icone', href: lien(f.ajouterJours(debut, -7)), 'aria-label': 'Semaine précédente' }, icone('gauche')),
        h('a', { class: 'btn btn-petit', href: `#/semaine?s=${semaine}` }, icone('calendrier'), 'Voir la semaine'),
        h('a', { class: 'btn-icone', href: lien(f.ajouterJours(debut, 7)), 'aria-label': 'Semaine suivante' }, icone('droite')))),
    h('div', { class: 'barre-actions pas-imprime courses-actions' },
      h('button', { type: 'button', class: 'btn btn-primaire', onclick: remplirAuchan }, icone('panier'), 'Remplir le panier Auchan'),
      h('button', { type: 'button', class: 'btn', onclick: copierListe }, icone('copier'), 'Copier'),
      h('button', { type: 'button', class: 'btn', onclick: () => window.print() }, icone('imprimer'), 'Imprimer'),
      menu('Autres actions sur la liste', [
        { libelle: 'Tout décocher', icone: 'relancer', action: () => reinitialiser('coches') },
        { libelle: 'Effacer les résultats Auchan', icone: 'croix', action: () => reinitialiser('auchan') },
      ])),
    resume,
    formulaireExtra,
    h('div', { class: 'pas-imprime options-liste' },
      interrupteur('Afficher pour quelles recettes', details, (v) => {
        details = v;
        stock.ecrire('courses.details', v);
        zone.classList.toggle('sans-details', !v);
      })),
    zone,
  );
  rendre();
}

async function enregistrerRetourAuchan(code, semaine) {
  let donnees;
  try {
    donnees = depuisBase64url(code);
  } catch {
    toast('Les résultats envoyés par Auchan sont illisibles.', { type: 'erreur' });
    return;
  }
  const resultats = (donnees.resultats || []).map((r) => ({
    cle: r.c, statut: r.s, produit: r.p || '', signature: r.q || '',
  }));
  try {
    const bilan = await api.post('/courses/auchan', { semaine: donnees.semaine || semaine, resultats });
    const ajoutes = (bilan.ajoute || 0) + (bilan.deja || 0);
    const morceaux = [`${f.pluriel(ajoutes, 'article ajouté', 'articles ajoutés')} au panier Auchan`];
    if (bilan.introuvable) morceaux.push(`${f.pluriel(bilan.introuvable, 'introuvable', 'introuvables')}`);
    if (bilan.erreur) morceaux.push(`${f.pluriel(bilan.erreur, 'à vérifier', 'à vérifier')}`);
    toast(`${morceaux.join(', ')}.`);
  } catch (e) {
    erreur(e);
  }
}
