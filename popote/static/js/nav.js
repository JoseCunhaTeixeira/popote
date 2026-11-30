// Adresse courante (#/chemin?params) et réaffichage de la page.

let routeur = () => {};

export function definirRouteur(fonction) {
  routeur = fonction;
}

/** Réaffiche la page courante (après une modification). */
export const rafraichir = () => routeur();

export function lireAdresse() {
  const brut = location.hash.replace(/^#/, '') || '/semaine';
  const [chemin, requete = ''] = brut.split('?');
  return { chemin, params: new URLSearchParams(requete) };
}

// --- Page d'avant ---------------------------------------------------------------
// Pour qu'un lien « ← » ramène là d'où l'on vient, à l'endroit où on l'avait laissé.

let precedente = '';
let restaurer = false;
const positions = new Map();

/** Appelé à chaque changement d'adresse, avant d'afficher la nouvelle page. */
export function memoriserPrecedente(adresse, defilement) {
  precedente = adresse;
  positions.set(adresse, defilement);
}

/** Adresse de la page d'avant (« #/semaine?s=… »), vide au premier affichage. */
export const adressePrecedente = () => precedente;

/** Revient à la page d'avant, comme le bouton Retour du navigateur, à la même hauteur. */
export function revenir() {
  restaurer = true;
  history.back();
}

/** Hauteur où reprendre la page affichée si l'on vient d'y revenir (sinon undefined). */
export function positionARestaurer(adresse) {
  const position = restaurer ? positions.get(adresse) : undefined;
  restaurer = false;
  return position;
}

/** Met à jour les paramètres de l'adresse sans recharger la page. */
export function majParams(params) {
  const { chemin } = lireAdresse();
  const texte = params.toString();
  history.replaceState(null, '', `#${chemin}${texte ? `?${texte}` : ''}`);
}
