// Accès à l'API JSON du serveur Popote.

async function requete(methode, chemin, corps) {
  const options = { method: methode, headers: { Accept: 'application/json' } };
  if (corps !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(corps);
  }
  let reponse;
  try {
    reponse = await fetch(`/api${chemin}`, options);
  } catch {
    throw new Error(
      'Popote ne répond pas. Vérifiez que le Raspberry Pi est allumé et que vous êtes sur le réseau de la maison (ou sur le VPN).'
    );
  }
  if (reponse.status === 204) return null;
  let donnees = null;
  try {
    donnees = await reponse.json();
  } catch {
    /* réponse vide ou non JSON */
  }
  if (!reponse.ok) throw new Error(donnees?.erreur || `Erreur ${reponse.status}`);
  return donnees;
}

export const api = {
  get: (chemin) => requete('GET', chemin),
  post: (chemin, corps = {}) => requete('POST', chemin, corps),
  put: (chemin, corps = {}) => requete('PUT', chemin, corps),
  suppr: (chemin) => requete('DELETE', chemin),
};

/** { a: 1, b: '', c: [1, 2] } → « ?a=1&c=1,2 » (valeurs vides ignorées). */
export function qs(params) {
  const recherche = new URLSearchParams();
  for (const [cle, valeur] of Object.entries(params)) {
    if (valeur === undefined || valeur === null || valeur === '' || valeur === false) continue;
    if (Array.isArray(valeur)) {
      if (valeur.length) recherche.set(cle, valeur.join(','));
    } else {
      recherche.set(cle, valeur === true ? '1' : String(valeur));
    }
  }
  const texte = recherche.toString();
  return texte ? `?${texte}` : '';
}
