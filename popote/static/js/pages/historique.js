// Page « Historique » : toutes les semaines passées (et à venir), les plats
// les plus servis, et la possibilité de reprendre une semaine.

import { api } from '../api.js';
import { premierJour } from '../etat.js';
import * as f from '../format.js';
import { dialogue, erreur, h, icone, toast, vide } from '../ui.js';

export async function afficher(racine) {
  const donnees = await api.get('/historique');
  const aujourdhui = f.aujourdhui();
  const cetteSemaine = f.debutSemaine(aujourdhui, premierJour());

  function reprendre(semaine) {
    const cibles = [cetteSemaine, f.ajouterJours(cetteSemaine, 7)];
    const fenetre = dialogue({
      titre: 'Reprendre cette semaine',
      contenu: [
        h('p', {}, `Les recettes de la semaine ${f.periode(f.lireIso(semaine.semaine), f.lireIso(semaine.fin))} seront recopiées, jour pour jour, et épinglées.`),
        h('ul', { class: 'liste-recettes' }, cibles
          .filter((c) => f.dateIso(c) !== semaine.semaine)
          .map((cible, i) => h('li', {}, h('button', {
            type: 'button', class: 'ligne-recette',
            onclick: async () => {
              fenetre.fermer();
              try {
                const resultat = await api.post('/planning/copier', { source: semaine.semaine, cible: f.dateIso(cible) });
                toast(`${f.pluriel(resultat.copies, 'repas repris', 'repas repris')}.`);
                location.hash = `#/semaine?s=${resultat.semaine}`;
              } catch (e) {
                erreur(e);
              }
            },
          },
          h('span', { class: 'ligne-nom' }, f.dateIso(cible) === f.dateIso(cetteSemaine) ? 'Dans cette semaine' : 'Dans la semaine prochaine'),
          h('span', { class: 'ligne-meta' }, `Semaine ${f.periode(cible, f.ajouterJours(cible, 6))}${i === 0 ? '' : ''}`))))),
      ],
    });
  }

  function semaineEl(semaine) {
    const debut = f.lireIso(semaine.semaine);
    const fin = f.lireIso(semaine.fin);
    const statut = fin < aujourdhui ? null
      : debut > aujourdhui ? h('span', { class: 'badge badge-bleu' }, 'À venir')
        : h('span', { class: 'badge badge-vert' }, 'En cours');
    return h('section', { class: 'carte semaine-passee' },
      h('div', { class: 'section-tete' },
        h('h2', {}, `Semaine ${f.periode(debut, fin)} `, statut),
        h('div', { class: 'barre-actions' },
          h('a', { class: 'btn btn-petit', href: `#/semaine?s=${semaine.semaine}` }, 'Ouvrir'),
          h('button', { type: 'button', class: 'btn btn-petit', onclick: () => reprendre(semaine) }, icone('dupliquer'), 'Reprendre'))),
      h('ul', { class: 'repas-passes' }, semaine.repas.map((repas) => {
        const d = f.lireIso(repas.date);
        return h('li', {},
          h('span', { class: 'quand' }, f.majuscule(f.JOURS_COURTS[f.indiceJour(d)]), ' ', f.jourMoisCourt(d)),
          h('span', {}, repas.supprimee
            ? h('span', {}, repas.nom, ' ', h('span', { class: 'badge' }, 'Supprimée'))
            : h('a', { href: `#/recette/${repas.recette_id}?personnes=${repas.personnes}` }, repas.nom)));
      })));
  }

  racine.append(
    h('p', { class: 'fil' }, h('a', { href: '#/semaine' }, icone('gauche'), 'Semaine')),
    h('header', { class: 'page-tete' },
      h('div', {},
        h('h1', {}, 'Historique des semaines'),
        h('p', {}, donnees.total_semaines ? f.pluriel(donnees.total_semaines, 'semaine gardée', 'semaines gardées') : ''))));

  if (!donnees.semaines.length) {
    racine.append(vide('Pas encore d’historique', 'Chaque semaine planifiée est gardée ici.',
      h('a', { class: 'btn btn-primaire', href: '#/semaine' }, 'Planifier la semaine')));
    return;
  }

  if (donnees.plus_servies.length) {
    racine.append(h('section', { class: 'carte' },
      h('h2', {}, 'Les plus servies'),
      h('ol', { class: 'classement' }, donnees.plus_servies.map((r) =>
        h('li', {}, h('a', { href: `#/recette/${r.id}` }, r.nom),
          h('span', {}, `${f.pluriel(r.fois, 'fois', 'fois')}, la dernière ${f.depuis(r.derniere)}`))))));
  }
  racine.append(h('div', { class: 'semaines-passees section' }, donnees.semaines.map(semaineEl)));
}
