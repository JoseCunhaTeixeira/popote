// Ajouter ou modifier une recette.

import { api } from '../api.js';
import { chargerMeta, getMeta } from '../etat.js';
import * as f from '../format.js';
import { dialogue, erreur, h, icone, note, puces, segments, selecteur, toast } from '../ui.js';

export async function afficher(racine, params, id) {
  const meta = getMeta();
  const [recette, ingredients] = await Promise.all([
    id ? api.get(`/recettes/${id}`) : Promise.resolve(null),
    api.get('/ingredients'),
  ]);

  // Rapprochement des noms saisis avec les ingrédients connus (comme le serveur).
  const parCle = new Map();
  for (const ing of ingredients) {
    ing.norm = f.normaliser(ing.nom);
    const cle = f.cleIngredient(ing.nom);
    parCle.set(cle, parCle.has(cle) ? null : ing);
  }
  const connu = (nom) => (nom.trim() ? parCle.get(f.cleIngredient(nom)) || null : null);

  const modele = {
    nom: recette?.nom ?? '',
    categorie: recette?.categorie ?? 'Plat principal',
    description: recette?.description ?? '',
    portions: recette?.portions ?? 4,
    temps_preparation: recette?.temps_preparation ?? '',
    temps_cuisson: recette?.temps_cuisson ?? '',
    etapes: recette?.etapes ?? '',
    notes: recette?.notes ?? '',
    frequence: recette?.frequence ?? 'normal',
    types: new Set((recette?.types ?? []).map((t) => t.id)),
    lignes: (recette?.ingredients ?? []).map((i) => ({
      quantite: i.quantite === null ? '' : f.nombre(i.quantite),
      unite: i.unite,
      nom: i.nom,
      precision: i.precision,
      rayon: null,
    })),
  };
  if (!modele.lignes.length) modele.lignes.push(ligneVide());

  function ligneVide() {
    return { quantite: '', unite: '', nom: '', precision: '', rayon: null };
  }

  // --- Champs simples -------------------------------------------------------

  const champ = (libelle, element, aide) =>
    h('label', { class: 'champ' }, h('span', {}, libelle), element, aide ? h('span', { class: 'aide' }, aide) : null);
  const texte = (cle, attributs = {}) => {
    const el = h(attributs.multiligne ? 'textarea' : 'input', {
      class: 'saisie', ...(attributs.multiligne ? { rows: attributs.rows || 6 } : { type: attributs.type || 'text' }),
      placeholder: attributs.placeholder, inputmode: attributs.inputmode, required: attributs.required,
      min: attributs.min, max: attributs.max,
      value: String(modele[cle] ?? ''),
    });
    el.addEventListener('input', () => { modele[cle] = el.value; });
    return el;
  };

  // --- Types ----------------------------------------------------------------

  const zoneTypes = h('div', {});
  function rendreTypes() {
    zoneTypes.replaceChildren(puces(getMeta().types.map((t) => ({ valeur: t.id, libelle: t.nom })), modele.types, () => {},
      { libelle: 'Types de la recette' }));
  }
  const nouveauType = h('input', { class: 'saisie', type: 'text', placeholder: 'Nouveau type (ex. Plancha)', 'aria-label': 'Nouveau type' });
  async function ajouterType() {
    const nom = nouveauType.value.trim();
    if (!nom) return;
    try {
      const cree = await api.post('/types', { nom });
      await chargerMeta(true);
      modele.types.add(cree.id);
      nouveauType.value = '';
      rendreTypes();
    } catch (e) {
      erreur(e);
    }
  }
  nouveauType.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ajouterType(); } });

  // --- Ingrédients ------------------------------------------------------------

  const listeLignes = h('div', { class: 'lignes-ingredients' });
  const optionsUnites = meta.unites.map((u) => ({ valeur: u.code, libelle: u.code === '' ? 'pièce(s)' : u.singulier }));
  const optionsRayons = meta.rayons.map((r) => ({ valeur: r, libelle: r }));

  function champIngredient(ligne, onChange) {
    const saisie = h('input', {
      class: 'saisie', type: 'text', value: ligne.nom, placeholder: 'Ingrédient', autocomplete: 'off',
      role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-label': 'Ingrédient',
    });
    const liste = h('ul', { class: 'suggestions', role: 'listbox', hidden: true });
    let propositions = [];
    let actif = -1;

    const fermer = () => { liste.hidden = true; saisie.setAttribute('aria-expanded', 'false'); actif = -1; };
    const choisir = (ing) => { saisie.value = ing.nom; fermer(); onChange(ing.nom); };
    const marquer = () => [...liste.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === actif)));

    function proposer() {
      const q = f.normaliser(saisie.value);
      if (!q) return fermer();
      propositions = ingredients
        .filter((i) => i.norm.includes(q))
        .sort((a, b) => (b.norm.startsWith(q) - a.norm.startsWith(q)) || a.norm.localeCompare(b.norm))
        .slice(0, 8);
      if (!propositions.length || (propositions.length === 1 && propositions[0].norm === q)) return fermer();
      liste.replaceChildren(...propositions.map((ing) => h('li', {
        role: 'option', 'aria-selected': 'false',
        onmousedown: (e) => { e.preventDefault(); choisir(ing); },
      }, h('span', {}, ing.nom), h('small', {}, ing.rayon))));
      actif = -1;
      liste.hidden = false;
      saisie.setAttribute('aria-expanded', 'true');
    }

    saisie.addEventListener('input', () => { proposer(); onChange(saisie.value); });
    saisie.addEventListener('blur', () => setTimeout(fermer, 120));
    saisie.addEventListener('keydown', (e) => {
      if (liste.hidden) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); actif = (actif + 1) % propositions.length; marquer(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); actif = (actif - 1 + propositions.length) % propositions.length; marquer(); }
      else if (e.key === 'Enter' && actif >= 0) { e.preventDefault(); choisir(propositions[actif]); }
      else if (e.key === 'Escape') fermer();
    });
    return h('div', { class: 'autocomplete' }, saisie, liste);
  }

  function ligneEl(ligne) {
    const quantite = h('input', {
      class: 'saisie', type: 'text', inputmode: 'decimal', value: ligne.quantite, placeholder: 'Qté',
      'aria-label': 'Quantité', title: 'Exemples : 200, 1,5, 1/2 (vide : selon le goût)',
    });
    quantite.addEventListener('input', () => {
      ligne.quantite = quantite.value;
      quantite.setCustomValidity(Number.isNaN(f.lireQuantite(quantite.value)) ? 'Quantité illisible (ex. 200, 1,5 ou 1/2)' : '');
    });
    const precision = h('input', {
      class: 'saisie col-precision', type: 'text', value: ligne.precision, placeholder: 'Précision (émincé…)', 'aria-label': 'Précision',
    });
    precision.addEventListener('input', () => { ligne.precision = precision.value; });
    const nouveau = h('div', { class: 'nouveau' },
      h('span', { class: 'badge badge-bleu' }, 'Nouvel ingrédient'),
      h('span', {}, 'rayon :'),
      selecteur(optionsRayons, ligne.rayon || 'Autres', (v) => { ligne.rayon = v; }, { 'aria-label': 'Rayon du nouvel ingrédient' }));
    const majNouveau = () => { nouveau.hidden = !ligne.nom.trim() || Boolean(connu(ligne.nom)); };
    const el = h('div', { class: 'ligne-ingredient' },
      quantite,
      selecteur(optionsUnites, ligne.unite, (v) => { ligne.unite = v; }, { 'aria-label': 'Unité' }),
      champIngredient(ligne, (v) => { ligne.nom = v; majNouveau(); }),
      precision,
      h('button', {
        type: 'button', class: 'btn-icone', 'aria-label': 'Retirer cet ingrédient',
        onclick: () => {
          modele.lignes.splice(modele.lignes.indexOf(ligne), 1);
          el.remove();
        },
      }, icone('croix')),
      nouveau);
    majNouveau();
    return el;
  }

  function ajouterLigne(ligne = ligneVide(), focus = true) {
    modele.lignes.push(ligne);
    const el = ligneEl(ligne);
    listeLignes.append(el);
    if (focus) el.querySelector('input[role="combobox"]')?.focus();
  }

  function collerListe() {
    const zone = h('textarea', {
      class: 'saisie', rows: 10,
      placeholder: '200 g de farine\n3 œufs\n2 gousses d’ail, hachées\n1 c. à soupe d’huile d’olive\nSel, poivre',
      'aria-label': 'Liste d’ingrédients',
    });
    dialogue({
      titre: 'Coller une liste d’ingrédients',
      contenu: [h('p', {}, 'Une ligne par ingrédient, comme dans un livre de cuisine. Les quantités et les unités sont reconnues.'), zone],
      actions: [
        { libelle: 'Annuler' },
        {
          libelle: 'Ajouter ces ingrédients', classe: 'btn-primaire',
          action: async (fermer) => {
            try {
              const { lignes } = await api.post('/analyse-ingredients', { texte: zone.value });
              // Retire la ligne vide de départ s'il n'y a qu'elle.
              if (modele.lignes.length === 1 && !modele.lignes[0].nom.trim()) {
                modele.lignes = [];
                listeLignes.replaceChildren();
              }
              for (const l of lignes) {
                ajouterLigne({ quantite: l.quantite, unite: l.unite, nom: l.nom, precision: l.precision, rayon: null }, false);
              }
              fermer();
              toast(`${f.pluriel(lignes.length, 'ingrédient ajouté', 'ingrédients ajoutés')} : vérifiez-les.`);
            } catch (e) {
              erreur(e);
            }
          },
        },
      ],
    });
    setTimeout(() => zone.focus(), 50);
  }

  // --- Enregistrement -------------------------------------------------------

  const erreurs = h('div', { class: 'erreurs-formulaire', 'aria-live': 'assertive' });
  const boutonEnregistrer = h('button', { type: 'submit', class: 'btn btn-primaire' }, icone('coche'), 'Enregistrer la recette');

  async function enregistrer(e) {
    e.preventDefault();
    erreurs.replaceChildren();
    const lignes = modele.lignes.filter((l) => l.nom.trim() || String(l.quantite).trim());
    const illisible = lignes.find((l) => Number.isNaN(f.lireQuantite(l.quantite)));
    if (illisible) {
      erreurs.replaceChildren(note(`Quantité illisible pour « ${illisible.nom || '?'} » : « ${illisible.quantite} ». Exemples : 200, 1,5 ou 1/2.`, { type: 'erreur' }));
      return;
    }
    const donnees = {
      nom: modele.nom,
      categorie: modele.categorie,
      description: modele.description,
      portions: modele.portions,
      temps_preparation: modele.temps_preparation,
      temps_cuisson: modele.temps_cuisson,
      etapes: modele.etapes,
      notes: modele.notes,
      frequence: modele.frequence,
      types: [...modele.types],
      ingredients: lignes.map((l) => ({
        nom: l.nom, quantite: String(l.quantite).trim(), unite: l.unite, precision: l.precision, rayon: l.rayon,
      })),
    };
    boutonEnregistrer.disabled = true;
    try {
      const enregistree = id ? await api.put(`/recettes/${id}`, donnees) : await api.post('/recettes', donnees);
      await chargerMeta(true);
      toast('Recette enregistrée.');
      location.hash = `#/recette/${enregistree.id}`;
    } catch (err) {
      erreurs.replaceChildren(note(err.message, { type: 'erreur' }));
      erreurs.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } finally {
      boutonEnregistrer.disabled = false;
    }
  }

  // --- Mise en page -------------------------------------------------------------

  rendreTypes();
  for (const ligne of modele.lignes) listeLignes.append(ligneEl(ligne));

  racine.append(
    h('p', { class: 'fil' }, h('a', { href: id ? `#/recette/${id}` : '#/recettes' }, icone('gauche'), id ? recette.nom : 'Recettes')),
    h('header', { class: 'page-tete' }, h('h1', {}, id ? 'Modifier la recette' : 'Nouvelle recette')),
    h('form', { class: 'formulaire', onsubmit: enregistrer, novalidate: true },
      erreurs,
      champ('Nom de la recette', texte('nom', { required: true, placeholder: 'Soupe de potimarron' })),
      champ('En une phrase', texte('description', { placeholder: 'Douce et veloutée, prête en 45 minutes.' })),
      h('div', { class: 'grille-champs' },
        champ('Catégorie', selecteur(meta.categories.map((c) => ({ valeur: c, libelle: c })), modele.categorie, (v) => { modele.categorie = v; })),
        champ('Pour combien de personnes', texte('portions', { type: 'number', min: 1, max: 100, inputmode: 'numeric' })),
        champ('Préparation (min)', texte('temps_preparation', { type: 'number', min: 0, inputmode: 'numeric', placeholder: '15' })),
        champ('Cuisson (min)', texte('temps_cuisson', { type: 'number', min: 0, inputmode: 'numeric', placeholder: '30' }))),
      h('div', { class: 'champ' }, h('span', {}, 'Types'), zoneTypes,
        h('div', { class: 'ajout-article' }, nouveauType,
          h('button', { type: 'button', class: 'btn', onclick: ajouterType }, icone('plus'), 'Créer ce type'))),
      h('div', { class: 'champ' },
        h('span', {}, 'Ingrédients'),
        h('span', { class: 'aide' }, 'Quantité vide : selon le goût. Un ingrédient inconnu est créé dans le rayon choisi.'),
        listeLignes,
        h('div', { class: 'barre-actions' },
          h('button', { type: 'button', class: 'btn', onclick: () => ajouterLigne() }, icone('plus'), 'Ajouter un ingrédient'),
          h('button', { type: 'button', class: 'btn btn-discret', onclick: collerListe }, icone('copier'), 'Coller une liste'))),
      champ('Préparation', texte('etapes', { multiligne: true, rows: 8, placeholder: 'Une étape par ligne.' }), 'Une étape par ligne.'),
      champ('Notes', texte('notes', { multiligne: true, rows: 3, placeholder: 'Astuces, variantes, accompagnements…' })),
      h('div', { class: 'champ' }, h('span', {}, 'Dans le tirage au sort'),
        segments([
          { valeur: 'souvent', libelle: 'Souvent' },
          { valeur: 'normal', libelle: 'Normal' },
          { valeur: 'rarement', libelle: 'Rarement' },
          { valeur: 'jamais', libelle: 'Jamais' },
        ], modele.frequence, (v) => { modele.frequence = v; }, 'Fréquence dans le tirage au sort')),
      h('div', { class: 'pied-formulaire' },
        h('a', { class: 'btn', href: id ? `#/recette/${id}` : '#/recettes' }, 'Annuler'),
        boutonEnregistrer)),
  );
}
