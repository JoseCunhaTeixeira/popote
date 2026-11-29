// ==UserScript==
// @name         Popote → panier Auchan
// @namespace    popote
// @version      1.0.0
// @description  Remplit le panier Auchan avec la liste de courses de Popote et signale les articles introuvables.
// @match        https://www.auchan.fr/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

/*
 * Fonctionnement : Popote ouvre auchan.fr avec la liste dans l'adresse
 * (#popote=…, jamais envoyée aux serveurs d'Auchan). Le script vérifie le
 * magasin choisi, puis, après votre confirmation, cherche chaque article,
 * clique sur le bouton « ajouter » d'Auchan pour le produit le plus proche,
 * attend la confirmation du panier et passe au suivant. À la fin, il
 * affiche le bilan et renvoie les résultats à Popote.
 *
 * Le script n'utilise que les boutons du site, comme vous le feriez à la
 * main, une page à la fois. Si Auchan change son site, il peut cesser de
 * trouver les boutons : les articles sont alors signalés « à vérifier ».
 */
(() => {
  'use strict';

  const CLE = 'popote.auchan.tache';
  const ATTENTE_MIN = 900;
  const ATTENTE_MAX = 1800;

  // --- Mémoire de la tâche (localStorage d'auchan.fr) ----------------------

  const lire = () => {
    try {
      return JSON.parse(localStorage.getItem(CLE));
    } catch {
      return null;
    }
  };
  const ecrire = (tache) => localStorage.setItem(CLE, JSON.stringify(tache));
  const effacer = () => localStorage.removeItem(CLE);

  function decoder(texte) {
    let b64 = texte.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const binaire = atob(b64);
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(binaire, (c) => c.charCodeAt(0))));
  }

  function encoder(objet) {
    const octets = new TextEncoder().encode(JSON.stringify(objet));
    let binaire = '';
    for (const octet of octets) binaire += String.fromCharCode(octet);
    return btoa(binaire).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  const normaliser = (texte) => (texte || '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const attendre = (ms) => new Promise((resoudre) => setTimeout(resoudre, ms));
  const pause = () => attendre(ATTENTE_MIN + Math.random() * (ATTENTE_MAX - ATTENTE_MIN));

  async function attendreQue(condition, delai = 10000, pas = 250) {
    const debut = Date.now();
    while (Date.now() - debut < delai) {
      if (condition()) return true;
      await attendre(pas);
    }
    return Boolean(condition());
  }

  // --- Lecture de la page Auchan ------------------------------------------------

  function magasinAffiche() {
    const el = document.querySelector('.context-header__context, .journey-reminder-header button');
    return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
  }

  function aucunMagasin() {
    const texte = normaliser(magasinAffiche());
    return !texte || texte.includes('choisir vos courses') || texte.includes('choisir mon mode');
  }

  const tuiles = () => [...document.querySelectorAll('article.product-thumbnail')];
  const nomProduit = (tuile) =>
    (tuile.querySelector('.product-thumbnail__description')?.textContent || '').replace(/\s+/g, ' ').trim();

  function zoneAjout(tuile) {
    return tuile.querySelector('.qa2c-wrapper');
  }

  function quantiteAuPanier(tuile) {
    const zone = zoneAjout(tuile);
    return zone ? Number(zone.dataset.quantity || 0) : 0;
  }

  function boutonAjout(tuile) {
    const zone = zoneAjout(tuile);
    if (!zone || zone.dataset.disableButton === 'true') return null;
    return zone.querySelector('.qa2c-update[data-action="ADD"]')
      || zone.querySelector('.qa2c-update[data-action="INCREASE"]');
  }

  /** Le produit disponible dont le nom ressemble le plus à la recherche (à égalité, le premier). */
  function meilleureTuile(terme) {
    const mots = normaliser(terme).split(' ').filter((m) => m.length > 2);
    let meilleure = null;
    let meilleurScore = -1;
    for (const tuile of tuiles().slice(0, 24)) {
      if (!boutonAjout(tuile) && quantiteAuPanier(tuile) === 0) continue;
      const nom = normaliser(nomProduit(tuile));
      const score = mots.filter((m) => nom.includes(m) || nom.includes(m.replace(/[sx]$/, ''))).length;
      if (score > meilleurScore) {
        meilleure = tuile;
        meilleurScore = score;
      }
    }
    return meilleure;
  }

  const miseAJourEnCours = () => Boolean(window.G?.instances?.quantitySelector?.isCartUpdateInProgress);

  async function ajouterAuPanier(tuile) {
    const zone = zoneAjout(tuile);
    const avant = quantiteAuPanier(tuile);
    const debut = Date.now();
    boutonAjout(tuile).click();
    const accepte = await attendreQue(() => quantiteAuPanier(tuile) > avant || zone.classList.contains('enabled'), 8000);
    if (!accepte) return false;
    // Le panier regroupe les mises à jour avant de les envoyer : on attend la fin de l'envoi.
    await attendreQue(() => !miseAJourEnCours() && Date.now() - debut > 1500, 10000);
    await attendre(400);
    return true;
  }

  // --- Panneau d'information (isolé du style de la page) -------------------------

  let hote = null;
  let racine = null;

  function panneau() {
    if (racine) return racine;
    hote = document.createElement('div');
    hote.id = 'popote-auchan';
    racine = hote.attachShadow({ mode: 'open' });
    racine.innerHTML = `<style>
      :host { all: initial; }
      .p { position: fixed; z-index: 2147483000; right: 16px; bottom: 16px; width: min(380px, calc(100vw - 32px));
        max-height: calc(100vh - 32px); overflow: auto; box-sizing: border-box; padding: 16px 16px 14px;
        font: 15px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1b2346; background: #fff;
        border: 2px solid #2346c2; border-radius: 12px; box-shadow: 0 12px 40px rgb(0 0 0 / .25); }
      h2 { margin: 0 0 6px; font-size: 17px; color: #2346c2; }
      p { margin: 6px 0; }
      ul { margin: 6px 0; padding-left: 18px; }
      li { margin: 2px 0; }
      .aide { color: #4c5576; font-size: 13px; }
      .alerte { color: #87500a; background: #fcefd8; padding: 8px 10px; border-radius: 8px; }
      .ok { color: #23703e; }
      .barre { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
      button, a.b { font: inherit; font-weight: 600; padding: 8px 14px; border-radius: 7px; border: 1px solid #c9d2ee;
        background: #fff; color: #1b2346; cursor: pointer; text-decoration: none; }
      button.principal, a.principal { background: #2346c2; border-color: #2346c2; color: #fff; }
      progress { width: 100%; height: 8px; }
      details summary { cursor: pointer; font-weight: 600; margin-top: 6px; }
      a { color: #2346c2; }
    </style><div class="p" role="dialog" aria-label="Popote"></div>`;
    document.body.append(hote);
    return racine;
  }

  function vider() {
    hote?.remove();
    hote = null;
    racine = null;
  }

  const echapper = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const pluriel = (n, s, p = `${s}s`) => `${n} ${n > 1 ? p : s}`;
  const lienRecherche = (terme) => `/recherche?text=${encodeURIComponent(terme)}`;

  function afficher(tache, message = '') {
    const cadre = panneau().querySelector('.p');
    const total = tache.articles.length;
    const faits = tache.resultats.length;
    let html = '<h2>Popote → panier Auchan</h2>';

    if (tache.statut === 'attente' || tache.statut === 'pause') {
      const magasin = magasinAffiche();
      const attendu = tache.magasin || '';
      html += `<p>${pluriel(total - faits, 'article')} à ajouter au panier${faits ? ` (${faits} déjà traités)` : ''}.</p>`;
      if (tache.message) html += `<p class="alerte">${echapper(tache.message)}</p>`;
      if (aucunMagasin()) {
        html += `<p class="alerte">Aucun magasin choisi : cliquez sur « Choisir vos courses » en haut de la page et sélectionnez ${echapper(attendu || 'votre magasin')} en Drive, puis revenez ici.</p>`;
      } else if (attendu && !normaliser(magasin).includes(normaliser(attendu))) {
        html += `<p class="alerte">Le magasin choisi semble être « ${echapper(magasin)} », pas « ${echapper(attendu)} ». Changez-le en haut de la page, ou démarrez quand même.</p>`;
      } else {
        html += `<p class="ok">Magasin : ${echapper(magasin)}</p>`;
      }
      html += '<p class="aide">Pour chaque article, le produit le plus proche est ajouté (une unité). Gardez cet onglet ouvert pendant l’ajout.</p>';
      html += `<div class="barre"><button class="principal" data-action="demarrer">${faits ? 'Reprendre' : 'Démarrer'}</button><button data-action="annuler">Annuler</button></div>`;
    } else if (tache.statut === 'encours') {
      const article = tache.articles[tache.index];
      html += `<p>Article ${Math.min(faits + 1, total)} sur ${total}${article ? ` : <strong>${echapper(article.n)}</strong>` : ''}</p>`;
      html += `<progress max="${total}" value="${faits}"></progress>`;
      if (message) html += `<p class="aide">${echapper(message)}</p>`;
      html += '<div class="barre"><button data-action="pause">Mettre en pause</button></div>';
    } else if (tache.statut === 'fini') {
      const par = (s) => tache.resultats.filter((r) => r.s === s);
      const ajoutes = [...par('ajoute'), ...par('deja')];
      const introuvables = par('introuvable');
      const erreurs = par('erreur');
      html += `<p class="ok"><strong>${pluriel(ajoutes.length, 'article ajouté', 'articles ajoutés')}</strong> au panier.</p>`;
      if (introuvables.length) {
        html += `<div class="alerte"><strong>${pluriel(introuvables.length, 'article introuvable', 'articles introuvables')}</strong> : à chercher autrement ou à acheter ailleurs.<ul>${
          introuvables.map((r) => `<li>${echapper(r.n)} — <a href="${lienRecherche(r.n)}">chercher</a></li>`).join('')}</ul></div>`;
      }
      if (erreurs.length) {
        html += `<p class="alerte">${pluriel(erreurs.length, 'article', 'articles')} à vérifier dans le panier : ${erreurs.map((r) => echapper(r.n)).join(', ')}.</p>`;
      }
      if (ajoutes.length) {
        html += `<details><summary>Produits ajoutés</summary><ul>${ajoutes.map((r) => `<li>${echapper(r.n)} : ${echapper(r.p)}${r.s === 'deja' ? ' (déjà au panier)' : ''}</li>`).join('')}</ul></details>`;
      }
      html += '<p class="aide">Une unité de chaque produit a été ajoutée : ajustez les quantités dans le panier.</p>';
      html += '<div class="barre">';
      if (/^https?:\/\//.test(tache.retour || '')) html += '<button class="principal" data-action="retour">Revenir à Popote</button>';
      html += '<a class="b" href="/checkout/cart/">Voir mon panier</a><button data-action="fermer">Fermer</button></div>';
    }
    cadre.innerHTML = html;
    cadre.querySelectorAll('[data-action]').forEach((bouton) => {
      bouton.addEventListener('click', () => action(bouton.dataset.action));
    });
  }

  function action(nom) {
    const tache = lire();
    if (!tache) return vider();
    if (nom === 'demarrer') {
      tache.statut = 'encours';
      tache.message = '';
      ecrire(tache);
      etape();
    } else if (nom === 'pause') {
      tache.statut = 'pause';
      tache.message = 'En pause : cliquez sur « Reprendre » pour continuer.';
      ecrire(tache);
      afficher(tache);
    } else if (nom === 'annuler' || nom === 'fermer') {
      effacer();
      vider();
    } else if (nom === 'retour') {
      const resultats = tache.resultats.map(({ c, s, p, q }) => ({ c, s, p, q }));
      const separateur = tache.retour.includes('?') ? '&' : '?';
      const adresse = `${tache.retour}${separateur}auchan=${encoder({ v: 1, semaine: tache.semaine, resultats })}`;
      effacer();
      location.assign(adresse);
    }
  }

  // --- Déroulement -------------------------------------------------------------

  async function etape() {
    let tache = lire();
    if (!tache || tache.statut !== 'encours') return tache && afficher(tache);
    const article = tache.articles[tache.index];
    if (!article) {
      tache.statut = 'fini';
      ecrire(tache);
      return afficher(tache);
    }
    const terme = article.r || article.n;

    // Pas encore sur la page de résultats de cet article : on y va.
    if (tache.page !== tache.index) {
      tache.page = tache.index;
      ecrire(tache);
      afficher(tache, `Recherche de « ${terme} »…`);
      await pause();
      location.assign(lienRecherche(terme));
      return;
    }

    afficher(tache, `Recherche de « ${terme} »…`);
    await attendreQue(() => tuiles().length > 0, 6000);

    if (tuiles().length && !tuiles().some(zoneAjout) && document.querySelector('.productItemAvailabilityTrigger')) {
      tache.statut = 'pause';
      tache.page = null;
      tache.message = 'Les prix ne s’affichent pas : choisissez votre magasin (Drive) en haut de la page, puis reprenez.';
      ecrire(tache);
      return afficher(tache);
    }

    const tuile = meilleureTuile(terme);
    let resultat;
    if (!tuile) {
      resultat = { s: 'introuvable', p: '' };
    } else if (quantiteAuPanier(tuile) > 0) {
      resultat = { s: 'deja', p: nomProduit(tuile) };
    } else {
      afficher(tache, `Ajout de « ${nomProduit(tuile)} »…`);
      resultat = { s: (await ajouterAuPanier(tuile)) ? 'ajoute' : 'erreur', p: nomProduit(tuile) };
    }

    tache = lire();
    if (!tache) return vider();
    tache.resultats.push({ c: article.c, s: resultat.s, p: resultat.p, q: article.q || '', n: article.n });
    tache.index += 1;
    if (tache.resultats.length >= 2 && tache.resultats.every((r) => r.s === 'erreur')) {
      tache.statut = 'pause';
      tache.message = 'L’ajout au panier ne semble pas fonctionner : vérifiez que vous êtes connecté et que le magasin est choisi, puis reprenez.';
    }
    ecrire(tache);
    if (tache.statut === 'encours') return etape();
    afficher(tache);
  }

  function demarrer() {
    const hash = location.hash || '';
    if (hash.startsWith('#popote=')) {
      let charge;
      try {
        charge = decoder(hash.slice('#popote='.length));
      } catch {
        return;
      }
      history.replaceState(null, '', location.pathname + location.search);
      if (!charge || !Array.isArray(charge.articles)) return;
      ecrire({
        v: 1,
        statut: 'attente',
        semaine: charge.semaine,
        magasin: charge.magasin || '',
        retour: charge.retour || '',
        articles: charge.articles,
        index: 0,
        page: null,
        resultats: [],
        message: '',
      });
    }
    const tache = lire();
    if (!tache) return;
    if (tache.statut === 'encours') etape();
    else afficher(tache);
  }

  demarrer();
})();
