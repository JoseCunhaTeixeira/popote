// Dates, durées, nombres et textes à la française.

export const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
export const JOURS_COURTS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
export const MOIS = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
];
export const MOIS_COURTS = [
  'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.',
];
export const INITIALES_MOIS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

const deux = (n) => String(n).padStart(2, '0');

export function dateIso(d) {
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

export function lireIso(texte) {
  const [a, m, j] = texte.split('-').map(Number);
  return new Date(a, m - 1, j);
}

export function aujourdhui() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export function ajouterJours(d, n) {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

/** Indice du jour : 0 = lundi … 6 = dimanche. */
export const indiceJour = (d) => (d.getDay() + 6) % 7;

export function debutSemaine(d, premierJour = 0) {
  return ajouterJours(d, -((indiceJour(d) - premierJour + 7) % 7));
}

export const majuscule = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const nomJour = (d) => JOURS[indiceJour(d)];
const numeroJour = (d) => (d.getDate() === 1 ? '1er' : String(d.getDate()));

/** « 30 novembre », « 1er décembre » (avec l'année si elle diffère de l'année en cours). */
export function jourMois(d, { annee = 'auto' } = {}) {
  const avecAnnee = annee === true || (annee === 'auto' && d.getFullYear() !== new Date().getFullYear());
  return `${numeroJour(d)} ${MOIS[d.getMonth()]}${avecAnnee ? ` ${d.getFullYear()}` : ''}`;
}

export function jourMoisCourt(d) {
  return `${numeroJour(d)} ${MOIS_COURTS[d.getMonth()]}`;
}

/** « lundi 30 novembre » */
export function dateLongue(d) {
  return `${nomJour(d)} ${jourMois(d)}`;
}

/** « du 7 au 13 décembre », « du 30 novembre au 6 décembre » */
export function periode(debut, fin) {
  const memeAnnee = debut.getFullYear() === fin.getFullYear();
  const annee = memeAnnee ? 'auto' : true;
  if (memeAnnee && debut.getMonth() === fin.getMonth()) return `du ${numeroJour(debut)} au ${jourMois(fin, { annee })}`;
  return `du ${jourMois(debut, { annee })} au ${jourMois(fin, { annee })}`;
}

/** Une semaine sur une ligne : « 7 – 13 décembre », « 30 nov. – 6 déc. », « 28 déc. – 3 janv. 2027 ». */
export function periodeCourte(debut, fin) {
  const autreAnnee = debut.getFullYear() !== fin.getFullYear() || fin.getFullYear() !== new Date().getFullYear();
  const annee = autreAnnee ? ` ${fin.getFullYear()}` : '';
  if (debut.getMonth() === fin.getMonth() && debut.getFullYear() === fin.getFullYear()) {
    return `${numeroJour(debut)} – ${numeroJour(fin)} ${MOIS[fin.getMonth()]}${annee}`;
  }
  return `${numeroJour(debut)} ${MOIS_COURTS[debut.getMonth()]} – ${numeroJour(fin)} ${MOIS_COURTS[fin.getMonth()]}${annee}`;
}

/** Nombre de semaines entre deux débuts de semaine (négatif si `debut` est avant `reference`). */
export const ecartSemaines = (debut, reference) => Math.round((debut - reference) / (7 * 86400000));

/** Position d'une semaine par rapport à celle en cours : « Cette semaine », « Semaine prochaine »,
 *  « Il y a 3 semaines »… ; en court : « Prochaine », « Dans 3 sem. »… */
export function semaineRelative(debut, enCours, { court = false } = {}) {
  const ecart = ecartSemaines(debut, enCours);
  if (ecart === 0) return 'Cette semaine';
  if (ecart === 1) return court ? 'Prochaine' : 'Semaine prochaine';
  if (ecart === -1) return court ? 'Dernière' : 'Semaine dernière';
  const n = Math.abs(ecart);
  const duree = court ? `${n} sem.` : `${n} semaines`;
  return ecart > 0 ? `Dans ${duree}` : `Il y a ${duree}`;
}

/** Dates d'une semaine en très court, pour la frise : « 7–13 déc. », « 30 nov. – 6 déc. ». */
export function periodeMini(debut, fin) {
  if (debut.getMonth() === fin.getMonth()) return `${numeroJour(debut)}–${numeroJour(fin)} ${MOIS_COURTS[fin.getMonth()]}`;
  return `${numeroJour(debut)} ${MOIS_COURTS[debut.getMonth()]} – ${numeroJour(fin)} ${MOIS_COURTS[fin.getMonth()]}`;
}

export function duree(minutes) {
  if (!minutes) return '';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${deux(m)}` : `${h} h`;
}

const nombreFr = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
export const nombre = (n) => nombreFr.format(n);

export const pluriel = (n, singulier, plurielForme = `${singulier}s`) =>
  `${nombre(n)} ${Math.abs(n) >= 2 ? plurielForme : singulier}`;

/** « aujourd'hui », « hier », « il y a 5 jours », « il y a 3 semaines », « le 12 mars 2025 ». */
export function depuis(iso) {
  if (!iso) return '';
  const jours = Math.round((aujourdhui() - lireIso(iso)) / 86400000);
  if (jours <= 0) return jours === 0 ? "aujourd'hui" : `le ${jourMois(lireIso(iso))}`;
  if (jours === 1) return 'hier';
  if (jours < 14) return `il y a ${jours} jours`;
  if (jours < 70) return `il y a ${Math.round(jours / 7)} semaines`;
  return `le ${jourMois(lireIso(iso), { annee: true })}`;
}

/** Minuscules, sans accents : pour comparer ce qu'on tape à ce qui existe. */
export function normaliser(texte) {
  return (texte || '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/’/g, "'")
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Clé d'ingrédient tolérante (pluriels simples, accents) — comme côté serveur. */
export function cleIngredient(nom) {
  return normaliser(nom)
    .split(' ')
    .map((mot) =>
      mot
        .split('-')
        .map((m) => (m.length > 3 && /[sx]$/.test(m) ? m.slice(0, -1) : m))
        .join('-')
    )
    .join(' ');
}

/** Quantité saisie → nombre (« 1,5 », « 1/2 », « 1 1/2 »), ou null. */
export function lireQuantite(texte) {
  if (texte === null || texte === undefined) return null;
  if (typeof texte === 'number') return texte > 0 ? texte : null;
  const t = String(texte).trim().replace(',', '.');
  if (!t) return null;
  let total = 0;
  for (const morceau of t.split(/\s+/)) {
    const fraction = morceau.match(/^(\d+)\/(\d+)$/);
    if (fraction) total += Number(fraction[1]) / Number(fraction[2]);
    else if (/^\d+(\.\d+)?$/.test(morceau)) total += Number(morceau);
    else return NaN;
  }
  return total || null;
}

/** Quantité ajustée pour l'affichage d'une recette : 0,5 ; 1,33 → 1,3 ; 187,5 → 190. */
export function quantiteAjustee(q) {
  if (q >= 100) return nombre(Math.round(q / 5) * 5);
  if (q >= 10) return nombre(Math.round(q));
  return nombre(Math.round(q * 10) / 10);
}
