// Fiche d'une recette : ingrédients (ajustables au nombre de personnes),
// préparation, saison, fréquence dans le tirage, historique.

import { api } from '../api.js';
import { getMeta, premierJour } from '../etat.js';
import * as f from '../format.js';
import { adressePrecedente, revenir } from '../nav.js';
import { compteur, confirmer, dialogue, erreur, h, icone, menu, segments, toast } from '../ui.js';
import { badgesRecette, calendrierMois, plageMois } from '../composants.js';

// Pages d'où l'on ouvre une recette : le lien « ← » y ramène.
const ORIGINES = [
  [/^#\/semaine(\?|$)/, 'Semaine'],
  [/^#\/courses(\?|$)/, 'Courses'],
  [/^#\/historique(\?|$)/, 'Historique'],
  [/^#\/recettes(\?|$)/, 'Recettes'],
];

/** D'où l'on vient : la semaine, les courses, l'historique ou la liste des recettes (avec ses
 *  filtres), même après un passage par « Modifier » ; la liste des recettes à défaut. */
function retour(id) {
  const precedente = adressePrecedente();
  const origine = ORIGINES.find(([motif]) => motif.test(precedente));
  if (origine) {
    sessionStorage.setItem('popote.retour', JSON.stringify({ recette: id, adresse: precedente, libelle: origine[1] }));
    return { adresse: precedente, libelle: origine[1], arriere: true };
  }
  if (precedente.startsWith(`#/recette/${id}/`)) {
    try {
      const memo = JSON.parse(sessionStorage.getItem('popote.retour'));
      if (memo?.recette === id) return { adresse: memo.adresse, libelle: memo.libelle, arriere: false };
    } catch {
      /* rien de mémorisé */
    }
  }
  return { adresse: '#/recettes', libelle: 'Recettes', arriere: false };
}

export async function afficher(racine, params, id) {
  const r = await api.get(`/recettes/${id}`);
  const meta = getMeta();
  const moisCourant = new Date().getMonth() + 1;
  const unites = new Map(meta.unites.map((u) => [u.code, u]));
  // Depuis un repas prévu, le lien donne son nombre de personnes ; sinon, celui des réglages.
  const demandees = Number(params.get('personnes'));
  let personnes = Number.isInteger(demandees) && demandees >= 1 && demandees <= 50 ? demandees : meta.reglages.personnes;
  document.title = `${r.nom} – Popote`;

  const corpsIngredients = h('tbody', {});
  function rendreIngredients() {
    const facteur = personnes / r.portions;
    corpsIngredients.replaceChildren(...r.ingredients.map((ing) => {
      let quantite = '';
      if (ing.quantite !== null) {
        const q = ing.quantite * facteur;
        const unite = unites.get(ing.unite);
        quantite = `${f.quantiteAjustee(q)}${ing.unite ? ` ${q >= 2 ? unite?.pluriel ?? ing.unite : unite?.singulier ?? ing.unite}` : ''}`;
      }
      const hors = ing.mois.length && !ing.mois.includes(moisCourant);
      return h('tr', {},
        h('td', { class: 'qte' }, quantite),
        h('td', {},
          h('span', {}, ing.nom),
          ing.precision ? h('span', { class: 'precision' }, `, ${ing.precision}`) : null,
          hors ? h('span', { class: 'badge badge-ambre', title: `De saison ${plageMois(ing.mois)}` }, 'Hors saison') : null));
    }));
  }

  const etapes = r.etapes.split('\n')
    .map((e) => e.replace(/^\s*(?:étape\s*)?\d+\s*[.):-]\s*|^\s*[-•*]\s*/i, '').trim())
    .filter(Boolean);

  const horsSaison = r.ingredients.filter((i) => i.mois.length && !i.mois.includes(moisCourant)).map((i) => i.nom);
  const phraseSaison = r.mois_ideaux === null
    ? 'Aucun fruit ou légume saisonnier : de saison toute l’année.'
    : r.mois_ideaux.length === 0
      ? 'Ses fruits et légumes ne sont jamais de saison en même temps.'
      : `Idéale ${plageMois(r.mois_ideaux)}.`;

  async function changerFrequence(frequence) {
    try {
      await api.put(`/recettes/${r.id}/frequence`, { frequence });
      r.frequence = frequence;
      toast(frequence === 'jamais'
        ? 'Recette bloquée : elle ne sera plus tirée au sort.'
        : 'Fréquence enregistrée.');
    } catch (e) {
      erreur(e);
    }
  }

  async function supprimer() {
    const ok = await confirmer(
      `« ${r.nom} » sera supprimée, et son fichier mis dans data/recettes/corbeille. Les jours où elle était prévue redeviennent vides.`,
      { titre: 'Supprimer la recette', ok: 'Supprimer la recette', danger: true });
    if (!ok) return;
    try {
      await api.suppr(`/recettes/${r.id}`);
      toast('Recette supprimée.');
      location.hash = '#/recettes';
    } catch (e) {
      erreur(e);
    }
  }

  async function dupliquer() {
    try {
      const copie = await api.post(`/recettes/${r.id}/dupliquer`);
      toast('Copie créée : modifiez-la.');
      location.hash = `#/recette/${copie.id}/modifier`;
    } catch (e) {
      erreur(e);
    }
  }

  async function planifier() {
    const debut = f.debutSemaine(f.aujourdhui(), premierJour());
    const [cette, suivante] = await Promise.all([
      api.get(`/planning?semaine=${f.dateIso(debut)}`),
      api.get(`/planning?semaine=${f.dateIso(f.ajouterJours(debut, 7))}`),
    ]);
    const fenetre = dialogue({
      titre: `Prévoir « ${r.nom} »`,
      large: true,
      contenu: [cette, suivante].map((semaine, i) => h('section', {},
        h('h3', { class: 'titre-badge' }, i === 0 ? 'Cette semaine' : 'La semaine prochaine',
          semaine.verrouillee ? h('span', { class: 'badge badge-bleu' }, icone('cadenas'), 'Verrouillée') : null),
        h('ul', { class: 'liste-recettes' }, semaine.jours.map((jour) => {
          const d = f.lireIso(jour.date);
          return h('li', {}, h('button', {
            type: 'button', class: 'ligne-recette', disabled: semaine.verrouillee,
            onclick: async () => {
              fenetre.fermer();
              try {
                await api.put(`/planning/${jour.date}`, { recette_id: r.id, fixe: true });
                toast(`Prévue ${f.dateLongue(d)}.`, {
                  action: { libelle: 'Voir la semaine', faire: () => { location.hash = `#/semaine?s=${semaine.semaine}`; } },
                });
              } catch (e) {
                erreur(e);
              }
            },
          },
          h('span', { class: 'ligne-nom' }, f.majuscule(f.dateLongue(d))),
          h('span', { class: 'ligne-meta' }, !jour.actif ? 'Pas de repas prévu' : jour.recette ? `À la place de : ${jour.recette.nom}` : 'Libre')));
        })))),
    });
  }

  rendreIngredients();
  const passees = r.historique.filter((d) => d <= f.dateIso(f.aujourdhui()));
  const futures = r.historique.filter((d) => d > f.dateIso(f.aujourdhui())).reverse();

  const origine = retour(id);
  racine.append(
    h('p', { class: 'fil' }, h('a', {
      href: origine.adresse,
      // Juste après la page d'origine : un vrai retour en arrière, à la même hauteur.
      onclick: origine.arriere ? (e) => { e.preventDefault(); revenir(); } : null,
    }, icone('gauche'), origine.libelle)),
    h('div', { class: 'fiche' },
      h('header', { class: 'fiche-tete' },
        h('h1', {}, r.nom),
        r.description ? h('p', { class: 'fiche-description' }, r.description) : null,
        h('div', { class: 'fiche-infos' },
          h('span', {}, h('strong', {}, r.categorie)),
          r.temps_preparation ? h('span', {}, icone('horloge'), 'Préparation ', h('strong', {}, f.duree(r.temps_preparation))) : null,
          r.temps_cuisson ? h('span', {}, 'Cuisson ', h('strong', {}, f.duree(r.temps_cuisson))) : null,
          r.types.length ? h('span', {}, r.types.map((t) => t.nom).join(', ')) : null,
          badgesRecette({ ...r, hors_saison: horsSaison })),
        h('div', { class: 'fiche-actions' },
          h('button', { type: 'button', class: 'btn btn-primaire', onclick: () => planifier().catch(erreur) }, icone('calendrier'), 'Prévoir un jour'),
          h('a', { class: 'btn', href: `#/recette/${r.id}/modifier` }, icone('crayon'), 'Modifier'),
          menu('Autres actions', [
            { libelle: 'Dupliquer', icone: 'dupliquer', action: dupliquer },
            { libelle: 'Supprimer la recette', icone: 'poubelle', danger: true, action: supprimer },
          ]))),
      h('div', { class: 'colonne' },
        h('section', { class: 'carte' },
          h('div', { class: 'section-tete' },
            h('h2', {}, 'Ingrédients'),
            compteur(personnes, {
              min: 1, max: 50, libelle: 'Nombre de personnes', suffixe: 'pers.',
              onChange: (n) => { personnes = n; rendreIngredients(); },
            })),
          r.ingredients.length
            ? h('table', { class: 'table-ingredients' }, corpsIngredients)
            : h('p', { class: 'aide' }, 'Aucun ingrédient.'),
          h('p', { class: 'aide' }, `Recette écrite pour ${f.pluriel(r.portions, 'personne')} : les quantités suivent le nombre choisi.`)),
        h('section', { class: 'carte section-espacee' },
          h('h2', {}, 'Saison'),
          calendrierMois(r.mois_ideaux ?? f.MOIS.map((_, i) => i + 1), moisCourant),
          h('p', { class: 'aide' }, phraseSaison, horsSaison.length ? ` Hors saison en ${f.MOIS[moisCourant - 1]} : ${horsSaison.join(', ')}.` : '')),
        h('section', { class: 'carte section-espacee frequence' },
          h('h2', {}, 'Dans le tirage au sort'),
          segments([
            { valeur: 'souvent', libelle: 'Souvent' },
            { valeur: 'normal', libelle: 'Normal' },
            { valeur: 'rarement', libelle: 'Rarement' },
            { valeur: 'jamais', libelle: 'Jamais' },
          ], r.frequence, changerFrequence, 'Fréquence dans le tirage au sort'),
          h('p', { class: 'aide' }, '« Jamais » bloque la recette : elle n’est plus tirée au sort, mais reste possible à choisir à la main.'))),
      h('div', { class: 'colonne' },
        h('section', { class: 'carte' },
          h('h2', {}, 'Préparation'),
          etapes.length ? h('ol', { class: 'etapes' }, etapes.map((e) => h('li', {}, h('span', {}, e)))) : h('p', { class: 'aide' }, 'Pas encore d’étapes.')),
        r.notes ? h('section', { class: 'carte section-espacee' }, h('h2', {}, 'Notes'), h('p', { class: 'texte-libre' }, r.notes)) : null,
        h('section', { class: 'carte section-espacee' },
          h('h2', {}, 'Historique'),
          h('p', {}, passees.length
            ? `Au menu ${f.pluriel(passees.length, 'fois', 'fois')}, la dernière ${f.depuis(passees[0])}.`
            : 'Jamais encore au menu.'),
          futures.length ? h('p', {}, 'Prévue ', futures.map((d) => f.dateLongue(f.lireIso(d))).join(', '), '.') : null,
          r.fichier ? h('p', { class: 'aide' }, `Fichier : data/recettes/${r.fichier}`) : null))),
  );
}
