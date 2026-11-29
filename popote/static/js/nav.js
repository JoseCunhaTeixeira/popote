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

/** Met à jour les paramètres de l'adresse sans recharger la page. */
export function majParams(params) {
  const { chemin } = lireAdresse();
  const texte = params.toString();
  history.replaceState(null, '', `#${chemin}${texte ? `?${texte}` : ''}`);
}
