// Page « Ingrédients » : rayon, saison, placard, recherche Auchan, doublons.

import { api } from '../api.js';
import { getMeta } from '../etat.js';
import * as f from '../format.js';
import { majParams } from '../nav.js';
import { ajouterA, confirmer, dialogue, erreur, h, icone, interrupteur, puces, retarder, selecteur, toast } from '../ui.js';
import { plageMois } from '../composants.js';

export async function afficher(racine, params) {
  const meta = getMeta();
  let ingredients = await api.get('/ingredients');
  const filtre = { q: params.get('q') || '', rayon: params.get('rayon') || '' };
  let ouvert = null;
  const liste = h('ul', { class: 'liste-ingredients' });
  const compte = h('p', { class: 'compte', 'aria-live': 'polite' });

  const recharger = async () => {
    ingredients = await api.get('/ingredients');
    rendre();
  };

  function resume(ing) {
    return [
      ing.rayon,
      ing.mois.length ? `de saison ${plageMois(ing.mois)}` : null,
      ing.placard ? 'toujours à la maison' : null,
      ing.recherche ? `Auchan : « ${ing.recherche} »` : null,
      ing.nb_recettes ? f.pluriel(ing.nb_recettes, 'recette') : 'aucune recette',
    ].filter(Boolean).join(', ');
  }

  function editeur(ing) {
    const v = { nom: ing.nom, rayon: ing.rayon, mois: new Set(ing.mois), placard: ing.placard, recherche: ing.recherche };
    const nom = h('input', { class: 'saisie', type: 'text', value: v.nom, 'aria-label': 'Nom' });
    nom.addEventListener('input', () => { v.nom = nom.value; });
    const recherche = h('input', { class: 'saisie', type: 'text', value: v.recherche, placeholder: ing.nom, 'aria-label': 'Recherche Auchan' });
    recherche.addEventListener('input', () => { v.recherche = recherche.value; });

    async function enregistrer() {
      try {
        await api.put(`/ingredients/${ing.id}`, { ...v, mois: [...v.mois].sort((a, b) => a - b) });
        toast('Ingrédient enregistré.');
        await recharger();
      } catch (e) {
        erreur(e);
      }
    }

    async function supprimer() {
      if (!(await confirmer(`Supprimer « ${ing.nom} » ?`, { titre: 'Supprimer l’ingrédient', ok: 'Supprimer', danger: true }))) return;
      try {
        await api.suppr(`/ingredients/${ing.id}`);
        ouvert = null;
        toast('Ingrédient supprimé.');
        await recharger();
      } catch (e) {
        erreur(e);
      }
    }

    function fusionner() {
      const saisie = h('input', { class: 'saisie', type: 'search', placeholder: 'Chercher l’ingrédient à garder', 'aria-label': 'Ingrédient à garder' });
      const choix = h('ul', { class: 'liste-recettes' });
      let fenetre;
      const majChoix = () => {
        const q = f.normaliser(saisie.value);
        choix.replaceChildren(...ingredients
          .filter((autre) => autre.id !== ing.id && (!q || f.normaliser(autre.nom).includes(q)))
          .slice(0, 30)
          .map((autre) => h('li', {}, h('button', {
            type: 'button', class: 'ligne-recette',
            onclick: async () => {
              fenetre.fermer();
              try {
                await api.post(`/ingredients/${ing.id}/fusionner`, { cible_id: autre.id });
                ouvert = autre.id;
                toast(`« ${ing.nom} » est fusionné dans « ${autre.nom} ».`);
                await recharger();
              } catch (e) {
                erreur(e);
              }
            },
          }, h('span', { class: 'ligne-nom' }, autre.nom), h('span', { class: 'ligne-meta' }, resume(autre))))));
      };
      saisie.addEventListener('input', retarder(majChoix, 120));
      fenetre = dialogue({
        titre: `Fusionner « ${ing.nom} »`,
        contenu: [h('p', {}, `Les recettes qui utilisent « ${ing.nom} » utiliseront l’ingrédient choisi, puis « ${ing.nom} » disparaîtra.`), saisie, choix],
      });
      majChoix();
      setTimeout(() => saisie.focus(), 50);
    }

    return h('div', { class: 'editeur-ingredient' },
      h('div', { class: 'grille-champs' },
        h('label', { class: 'champ' }, h('span', {}, 'Nom'), nom),
        h('label', { class: 'champ' }, h('span', {}, 'Rayon'),
          selecteur(meta.rayons.map((r) => ({ valeur: r, libelle: r })), v.rayon, (val) => { v.rayon = val; }))),
      h('div', { class: 'champ' }, h('span', {}, 'Mois de saison'),
        puces(f.MOIS_COURTS.map((m, i) => ({ valeur: i + 1, libelle: m, titre: f.MOIS[i] })), v.mois, () => {},
          { classe: 'mois-saison', libelle: 'Mois de saison' }),
        h('span', { class: 'aide' }, 'Aucun mois : pas de saison suivie (toujours disponible).')),
      interrupteur('Toujours à la maison (placard)', v.placard, (val) => { v.placard = val; },
        'Rangé à part dans la liste de courses, pour vérifier qu’il en reste.'),
      h('label', { class: 'champ' }, h('span', {}, 'Recherche sur Auchan'), recherche,
        h('span', { class: 'aide' }, 'Ce que le script tape dans la recherche d’Auchan. Vide : le nom de l’ingrédient.')),
      h('div', { class: 'barre-actions' },
        h('button', { type: 'button', class: 'btn btn-primaire', onclick: enregistrer }, icone('coche'), 'Enregistrer'),
        h('button', { type: 'button', class: 'btn', onclick: fusionner }, 'Fusionner avec…'),
        h('button', { type: 'button', class: 'btn btn-danger', onclick: supprimer, disabled: ing.nb_recettes > 0,
          title: ing.nb_recettes ? 'Utilisé dans des recettes : fusionnez-le plutôt' : null }, icone('poubelle'), 'Supprimer')));
  }

  function rendre() {
    const q = f.normaliser(filtre.q);
    const visibles = ingredients.filter((i) =>
      (!q || f.normaliser(i.nom).includes(q)) && (!filtre.rayon || i.rayon === filtre.rayon));
    compte.textContent = f.pluriel(visibles.length, 'ingrédient');
    liste.replaceChildren(...visibles.map((ing) => {
      const li = h('li', {},
        h('div', { class: 'ingredient-ligne' },
          h('div', {}, h('strong', {}, ing.nom), h('div', { class: 'meta' }, resume(ing))),
          h('button', {
            type: 'button', class: 'btn btn-petit', 'aria-expanded': ouvert === ing.id,
            onclick: () => { ouvert = ouvert === ing.id ? null : ing.id; rendre(); },
          }, ouvert === ing.id ? 'Fermer' : 'Modifier')));
      if (ouvert === ing.id) li.append(editeur(ing));
      return li;
    }));
    const p = new URLSearchParams();
    if (filtre.q) p.set('q', filtre.q);
    if (filtre.rayon) p.set('rayon', filtre.rayon);
    majParams(p);
  }

  const recherche = h('input', { type: 'search', class: 'saisie', value: filtre.q, placeholder: 'Chercher un ingrédient', 'aria-label': 'Chercher un ingrédient' });
  recherche.addEventListener('input', retarder(() => { filtre.q = recherche.value; rendre(); }, 150));

  const nouveauNom = h('input', { class: 'saisie', type: 'text', placeholder: 'Nouvel ingrédient', 'aria-label': 'Nouvel ingrédient' });
  let nouveauRayon = 'Autres';
  const nbAutres = ingredients.filter((i) => i.rayon === 'Autres').length;

  ajouterA(racine,
    h('p', { class: 'fil' }, h('a', { href: '#/reglages' }, icone('gauche'), 'Réglages')),
    h('header', { class: 'page-tete' }, h('div', {}, h('h1', {}, 'Ingrédients'),
      h('p', {}, 'Le rayon range la liste de courses ; les mois de saison guident le tirage.'))),
    nbAutres ? h('p', { class: 'note note-info' }, icone('info'),
      h('span', {}, `${f.pluriel(nbAutres, 'ingrédient')} dans « Autres » : `,
        h('a', { href: '#/ingredients?rayon=Autres' }, 'rangez-les dans un rayon'), '.')) : null,
    h('form', {
      class: 'ajout-article',
      onsubmit: async (e) => {
        e.preventDefault();
        try {
          const cree = await api.post('/ingredients', { nom: nouveauNom.value, rayon: nouveauRayon });
          nouveauNom.value = '';
          ouvert = cree.id;
          await recharger();
        } catch (err) {
          erreur(err);
        }
      },
    }, nouveauNom,
    selecteur(meta.rayons.map((r) => ({ valeur: r, libelle: r })), nouveauRayon, (v) => { nouveauRayon = v; }, { 'aria-label': 'Rayon' }),
    h('button', { type: 'submit', class: 'btn' }, icone('plus'), 'Ajouter')),
    h('div', { class: 'filtres-ligne' }, h('div', { class: 'recherche' }, icone('loupe'), recherche),
      selecteur([{ valeur: '', libelle: 'Tous les rayons' }, ...meta.rayons.map((r) => ({ valeur: r, libelle: r }))], filtre.rayon,
        (v) => { filtre.rayon = v; rendre(); }, { 'aria-label': 'Rayon' })),
    compte,
    liste,
  );
  rendre();
}
