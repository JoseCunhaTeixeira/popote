// État partagé entre les pages : données de référence, semaine affichée,
// produits de saison choisis, filtres du tirage.

import { api } from './api.js';
import { aujourdhui, dateIso, debutSemaine, lireIso } from './format.js';

let meta = null;

export async function chargerMeta(forcer = false) {
  if (!meta || forcer) meta = await api.get('/meta');
  return meta;
}

export const getMeta = () => meta;

// --- Stockage local (par appareil) ---------------------------------------

export const stock = {
  lire(cle, defaut) {
    try {
      const valeur = localStorage.getItem(`popote.${cle}`);
      return valeur === null ? defaut : JSON.parse(valeur);
    } catch {
      return defaut;
    }
  },
  ecrire(cle, valeur) {
    try {
      localStorage.setItem(`popote.${cle}`, JSON.stringify(valeur));
    } catch {
      /* stockage plein ou désactivé : tant pis */
    }
  },
};

// --- Semaine affichée ----------------------------------------------------------

export function premierJour() {
  return meta?.reglages?.premier_jour ?? 0;
}

export function semaineCourante() {
  const memorisee = sessionStorage.getItem('popote.semaine');
  const base = memorisee && /^\d{4}-\d{2}-\d{2}$/.test(memorisee) ? lireIso(memorisee) : aujourdhui();
  return debutSemaine(base, premierJour());
}

export function choisirSemaine(debut) {
  sessionStorage.setItem('popote.semaine', dateIso(debut));
}

export function semaineDepuisParams(params) {
  const s = params.get('s');
  const debut = s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? debutSemaine(lireIso(s), premierJour()) : semaineCourante();
  choisirSemaine(debut);
  return debut;
}

// --- Fruits et légumes choisis (« à cuisiner ») ------------------------------

export const produitsChoisis = () => new Set(stock.lire('produits', []));
export const enregistrerProduits = (ensemble) => stock.ecrire('produits', [...ensemble]);

// --- Filtres du tirage -------------------------------------------------------

export function filtresTirage() {
  const f = stock.lire('filtres', {});
  return { types: new Set(f.types || []), saison: f.saison || null };
}

export function enregistrerFiltres(filtres) {
  stock.ecrire('filtres', { types: [...filtres.types], saison: filtres.saison });
}
