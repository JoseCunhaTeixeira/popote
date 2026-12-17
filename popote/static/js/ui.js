// Petits outils d'interface : création d'éléments, icônes, fenêtres, menus…

const PROPRIETES = new Set(['value', 'checked', 'disabled', 'selected', 'hidden', 'multiple', 'required', 'open', 'indeterminate']);

/** h('button', { class: 'btn', onclick }, 'Texte', autreNoeud) */
export function h(balise, attributs, ...enfants) {
  const el = document.createElement(balise);
  if (attributs) appliquer(el, attributs);
  ajouter(el, enfants);
  return el;
}

function appliquer(el, attributs) {
  for (const [cle, valeur] of Object.entries(attributs)) {
    if (valeur === null || valeur === undefined) continue;
    if (cle === 'class') {
      const classes = Array.isArray(valeur) ? valeur.filter(Boolean).join(' ') : valeur;
      if (classes) el.className = classes;
    } else if (cle === 'dataset') {
      Object.assign(el.dataset, valeur);
    } else if (cle.startsWith('on') && typeof valeur === 'function') {
      el.addEventListener(cle.slice(2).toLowerCase(), valeur);
    } else if (PROPRIETES.has(cle)) {
      el[cle] = valeur;
    } else if (cle.startsWith('aria-')) {
      // Les attributs ARIA valent le texte « true » ou « false », jamais une chaîne vide.
      el.setAttribute(cle, String(valeur));
    } else if (valeur === false) {
      // Attribut booléen HTML absent.
    } else {
      el.setAttribute(cle, valeur === true ? '' : String(valeur));
    }
  }
}

/** Comme el.replaceChildren(), en ignorant null, false et undefined. */
export function remplir(el, ...enfants) {
  el.replaceChildren();
  ajouter(el, enfants);
}

/** Comme el.append(), en ignorant null, false et undefined. */
export function ajouterA(el, ...enfants) {
  ajouter(el, enfants);
}

function ajouter(el, enfants) {
  for (const enfant of enfants) {
    if (enfant === null || enfant === undefined || enfant === false) continue;
    if (Array.isArray(enfant)) ajouter(el, enfant);
    else el.append(enfant instanceof Node ? enfant : String(enfant));
  }
}

// --- Icônes (traits, 24 × 24) ---------------------------------------------

const POINT = 'fill="currentColor" stroke="none"';
const ICONES = {
  de: `<rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r="1.3" ${POINT}/><circle cx="15" cy="9" r="1.3" ${POINT}/><circle cx="12" cy="12" r="1.3" ${POINT}/><circle cx="9" cy="15" r="1.3" ${POINT}/><circle cx="15" cy="15" r="1.3" ${POINT}/>`,
  relancer: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  croix: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  loupe: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.6-4.6"/>',
  horloge: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.6 2.6"/>',
  personne: '<circle cx="12" cy="8" r="3.4"/><path d="M5.5 19.5c.9-3.6 3.4-5.5 6.5-5.5s5.6 1.9 6.5 5.5"/>',
  crayon: '<path d="M4.5 19.5l1-4L16 5l3 3L8.5 18.5z"/><path d="M14 7l3 3"/>',
  poubelle: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/>',
  copier: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
  imprimer: '<path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="7" rx="1.5"/><path d="M7 14h10v6H7z"/>',
  gauche: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  droite: '<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
  haut: '<path d="M6 14.5L12 8.5l6 6"/>',
  bas: '<path d="M6 9.5l6 6 6-6"/>',
  etoile: '<path d="M12 4.2l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.6-4.8 2.6.9-5.4-3.9-3.8 5.4-.8z"/>',
  interdit: '<circle cx="12" cy="12" r="8"/><path d="M6.4 6.4l11.2 11.2"/>',
  coche: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  attention: '<path d="M12 4.5l8.5 15h-17z"/><path d="M12 10v4.2M12 17.1v.1"/>',
  info: '<circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8v.1"/>',
  points: `<circle cx="5.5" cy="12" r="1.4" ${POINT}/><circle cx="12" cy="12" r="1.4" ${POINT}/><circle cx="18.5" cy="12" r="1.4" ${POINT}/>`,
  externe: '<path d="M14 4h6v6M20 4l-8.5 8.5"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  epingle: '<path d="M9 4h6l-1 5 3.5 3.5V14h-11v-1.5L10 9z"/><path d="M12 14v6"/>',
  panier: '<path d="M3 4h2.2l2.1 11h10.4l2-8H6.3"/><circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/>',
  historique: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/><path d="M12 8.5V12l2.5 2"/>',
  telecharger: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14"/>',
  envoyer: '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 20h14"/>',
  feuille: '<path d="M5 19c0-8 5-13 14-14 0 9-5 14-13 14"/><path d="M5 19c3-4 6-7 10-9"/>',
  livre: '<path d="M4 5.5c2.5-1.5 5.5-1.5 8 0V20c-2.5-1.5-5.5-1.5-8 0z"/><path d="M20 5.5c-2.5-1.5-5.5-1.5-8 0V20c2.5-1.5 5.5-1.5 8 0z"/>',
  dupliquer: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M14 11v6M11 14h6"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
  calendrier: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  soleil: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  lune: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
  cadenas: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><path d="M12 14.5v1.5"/>',
  'cadenas-ouvert': '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 7.6-1.7"/><path d="M12 14.5v1.5"/>',
};

export function icone(nom, classe = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `icone ${classe}`.trim());
  svg.innerHTML = ICONES[nom] || '';
  return svg;
}

// --- Notifications ---------------------------------------------------------

const DUREE_TOAST = 1000;

function fermerToast(el) {
  el.classList.add('sortie');
  setTimeout(() => el.remove(), 260);
}

/** toast('Enregistré') ; toast('Oups', { type: 'erreur' }) ; toast('Relancé', { action: { libelle: 'Annuler', faire } })
 *  Un seul à la fois, une seconde, et il se ferme d'une touche. */
export function toast(message, { type = 'info', action = null } = {}) {
  const zone = document.getElementById('toasts');
  for (const ancien of zone.querySelectorAll('.toast:not(.sortie)')) fermerToast(ancien);
  const el = h('div', { class: ['toast', `toast-${type}`], role: type === 'erreur' ? 'alert' : 'status' },
    h('span', {}, message));
  const fermer = () => fermerToast(el);
  if (action) {
    el.append(h('button', { type: 'button', onclick: () => { fermer(); action.faire(); } }, action.libelle));
  }
  el.addEventListener('click', (e) => { if (!e.target.closest('button')) fermer(); });
  zone.append(el);
  setTimeout(fermer, DUREE_TOAST);
}

export const erreur = (e) => toast(e?.message || String(e), { type: 'erreur' });

// --- Fenêtres ---------------------------------------------------------------

/** Fenêtre modale. `contenu` peut être une fonction (fermer) → nœud. */
export function dialogue({ titre, contenu, actions = [], large = false, onFermer }) {
  const dlg = h('dialog', { class: ['dialogue', large && 'dialogue-large'], 'aria-label': titre });
  let resultat = '';
  const fermer = (valeur = '') => {
    resultat = valeur;
    if (dlg.open) dlg.close();
  };
  dlg.addEventListener('close', () => {
    dlg.remove();
    onFermer?.(resultat);
  });
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) fermer();
  });
  const corps = typeof contenu === 'function' ? contenu(fermer) : contenu;
  const boutons = actions.map((a) =>
    h('button', {
      type: 'button',
      class: ['btn', a.classe],
      onclick: () => (a.action ? a.action(fermer) : fermer(a.valeur ?? '')),
    }, a.icone ? icone(a.icone) : null, a.libelle)
  );
  dlg.append(h('div', { class: 'dialogue-cadre' },
    h('header', { class: 'dialogue-tete' },
      h('h2', {}, titre),
      h('button', { type: 'button', class: 'btn-icone', 'aria-label': 'Fermer', onclick: () => fermer() }, icone('croix'))),
    h('div', { class: 'dialogue-corps' }, corps),
    boutons.length ? h('footer', { class: 'dialogue-pied' }, boutons) : null,
  ));
  document.body.append(dlg);
  dlg.showModal();
  return { fermer, el: dlg };
}

export function confirmer(message, { titre = 'Confirmer', ok = 'Confirmer', danger = false } = {}) {
  return new Promise((resoudre) => {
    dialogue({
      titre,
      contenu: h('p', {}, message),
      actions: [
        { libelle: 'Annuler', valeur: 'non' },
        { libelle: ok, classe: danger ? 'btn-danger-plein' : 'btn-primaire', valeur: 'oui' },
      ],
      onFermer: (v) => resoudre(v === 'oui'),
    });
  });
}

// --- Menu « ⋯ » -------------------------------------------------------------

export function menu(libelle, elements) {
  const liste = h('div', { class: 'menu-liste', role: 'menu', hidden: true });
  const bouton = h('button', {
    type: 'button', class: 'btn-icone', 'aria-label': libelle, title: libelle,
    'aria-haspopup': 'menu', 'aria-expanded': 'false',
  }, icone('points'));
  const enveloppe = h('div', { class: 'menu' }, bouton, liste);

  const dehors = (e) => { if (!enveloppe.contains(e.target)) fermer(); };
  const clavier = (e) => {
    if (e.key === 'Escape') { fermer(); bouton.focus(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const items = [...liste.querySelectorAll('button')];
      const i = items.indexOf(document.activeElement);
      const suivant = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[suivant]?.focus();
    }
  };
  function fermer() {
    liste.hidden = true;
    bouton.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', dehors, true);
    document.removeEventListener('keydown', clavier);
  }
  // Sous le bouton, aligné sur sa droite, mais toujours en entier dans l'écran
  // (sur téléphone, le bouton peut se retrouver au bord gauche).
  function placer() {
    const marge = 8;
    const ancre = enveloppe.getBoundingClientRect();
    const largeur = liste.offsetWidth;
    const ecran = document.documentElement.clientWidth;
    const gauche = Math.max(marge, Math.min(ancre.right - largeur, ecran - marge - largeur));
    liste.style.left = `${Math.round(gauche - ancre.left)}px`;
  }
  bouton.addEventListener('click', () => {
    if (!liste.hidden) return fermer();
    liste.hidden = false;
    placer();
    bouton.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', dehors, true);
    document.addEventListener('keydown', clavier);
    liste.querySelector('button')?.focus();
  });
  for (const element of elements.filter(Boolean)) {
    liste.append(h('button', {
      type: 'button', role: 'menuitem', class: ['menu-item', element.danger && 'danger'],
      onclick: () => { fermer(); element.action(); },
    }, element.icone ? icone(element.icone) : null, element.libelle));
  }
  return enveloppe;
}

// --- Commandes ---------------------------------------------------------------

/** Puces à cocher. `selection` est un Set modifié sur place. */
export function puces(options, selection, onChange, { classe = '', libelle } = {}) {
  const groupe = h('div', { class: ['puces', classe], role: 'group', 'aria-label': libelle });
  const boutons = options.map((option) => {
    const bouton = h('button', {
      type: 'button', class: 'puce', 'aria-pressed': selection.has(option.valeur),
      title: option.titre,
      onclick: () => {
        if (selection.has(option.valeur)) selection.delete(option.valeur);
        else selection.add(option.valeur);
        bouton.setAttribute('aria-pressed', String(selection.has(option.valeur)));
        onChange(selection, option);
      },
    }, icone('coche', 'puce-coche'), h('span', {}, option.libelle), option.detail ? h('small', {}, option.detail) : null);
    return bouton;
  });
  groupe.append(...boutons);
  return groupe;
}

/** Choix unique sous forme de segments. */
export function segments(options, valeur, onChange, libelle) {
  const groupe = h('div', { class: 'segments', role: 'radiogroup', 'aria-label': libelle });
  const boutons = options.map((option) =>
    h('button', {
      type: 'button', role: 'radio', 'aria-checked': option.valeur === valeur, title: option.titre,
      onclick: () => {
        for (const b of boutons) b.setAttribute('aria-checked', String(b === boutonDe(option)));
        onChange(option.valeur);
      },
    }, option.libelle)
  );
  const boutonDe = (option) => boutons[options.indexOf(option)];
  groupe.append(...boutons);
  return groupe;
}

/** − n + */
export function compteur(valeur, { min = 1, max = 50, libelle, suffixe, icone: nomIcone, onChange }) {
  let actuelle = valeur;
  const affichage = h('output', { class: 'compteur-valeur' }, String(actuelle));
  const moins = h('button', { type: 'button', class: 'compteur-btn', 'aria-label': `Diminuer : ${libelle}` }, '−');
  const plus = h('button', { type: 'button', class: 'compteur-btn', 'aria-label': `Augmenter : ${libelle}` }, '+');
  const changer = (delta) => {
    const suivante = Math.min(max, Math.max(min, actuelle + delta));
    if (suivante === actuelle) return;
    actuelle = suivante;
    affichage.textContent = String(actuelle);
    majBornes();
    onChange(actuelle);
  };
  const majBornes = () => { moins.disabled = actuelle <= min; plus.disabled = actuelle >= max; };
  moins.addEventListener('click', () => changer(-1));
  plus.addEventListener('click', () => changer(1));
  majBornes();
  return h('div', { class: 'compteur', role: 'group', 'aria-label': libelle, title: libelle },
    moins, nomIcone ? icone(nomIcone, 'compteur-icone') : null, affichage,
    suffixe ? h('span', { class: 'compteur-suffixe' }, suffixe) : null, plus);
}

export function interrupteur(libelle, coche, onChange, aide) {
  const entree = h('input', { type: 'checkbox', role: 'switch', checked: coche, onchange: () => onChange(entree.checked) });
  return h('label', { class: 'interrupteur' }, entree,
    h('span', { class: 'interrupteur-texte' }, h('span', {}, libelle), aide ? h('span', { class: 'aide' }, aide) : null));
}

export function selecteur(options, valeur, onChange, attributs = {}) {
  const select = h('select', { class: 'saisie', ...attributs, onchange: () => onChange(select.value) },
    options.map((o) => h('option', { value: o.valeur, selected: String(o.valeur) === String(valeur) }, o.libelle)));
  return select;
}

/** Appelle `fonction` `delai` ms après le dernier appel ; `.maintenant()` fait tout
 * de suite l'appel en attente, s'il y en a un, et renvoie son résultat. */
export function retarder(fonction, delai = 400) {
  let minuterie;
  let enAttente = null;
  const retardee = (...args) => {
    clearTimeout(minuterie);
    enAttente = args;
    minuterie = setTimeout(retardee.maintenant, delai);
  };
  retardee.maintenant = () => {
    clearTimeout(minuterie);
    if (!enAttente) return undefined;
    const args = enAttente;
    enAttente = null;
    return fonction(...args);
  };
  return retardee;
}

export function vide(titre, texte, ...actions) {
  return h('div', { class: 'vide' }, h('h2', {}, titre), texte ? h('p', {}, texte) : null,
    actions.length ? h('div', { class: 'barre-actions' }, actions) : null);
}

export function note(contenu, { type = '', icone: nomIcone = 'attention', fermable = false } = {}) {
  const el = h('div', { class: ['note', type && `note-${type}`], role: type === 'erreur' ? 'alert' : null },
    icone(nomIcone), h('div', {}, contenu));
  if (fermable) {
    el.append(h('button', { type: 'button', class: 'btn-icone', 'aria-label': 'Masquer', onclick: () => el.remove() }, icone('croix')));
  }
  return el;
}

/** Copie un texte, y compris hors HTTPS (adresse locale du Raspberry Pi). */
export async function copier(texte) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(texte);
      return true;
    } catch {
      /* on tente l'ancienne méthode */
    }
  }
  const zone = h('textarea', { class: 'visuellement-cache', readonly: true });
  zone.value = texte;
  document.body.append(zone);
  zone.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  zone.remove();
  return ok;
}
