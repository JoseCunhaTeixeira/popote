"""Socle HTTP minimal : requête, réponse JSON, routage par motifs."""

import json
import re


class ErreurHttp(Exception):
    def __init__(self, statut, message):
        super().__init__(message)
        self.statut = statut
        self.message = message


class Requete:
    def __init__(self, methode, chemin, query, entetes, corps):
        self.methode = methode
        self.chemin = chemin
        self.query = query
        self.entetes = entetes
        self.corps = corps

    def json(self):
        if not self.corps:
            return {}
        try:
            return json.loads(self.corps.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ErreurHttp(400, "Le contenu envoyé n'est pas du JSON valide.") from None

    def objet(self):
        donnees = self.json()
        if not isinstance(donnees, dict):
            raise ErreurHttp(400, "Un objet JSON est attendu.")
        return donnees

    def arg(self, nom, defaut=None):
        valeurs = self.query.get(nom)
        return valeurs[0] if valeurs else defaut

    def arg_entier(self, nom, defaut=None):
        valeur = self.arg(nom)
        if valeur in (None, ""):
            return defaut
        try:
            return int(valeur)
        except ValueError:
            raise ErreurHttp(400, f"Paramètre « {nom} » invalide : un nombre entier est attendu.") from None

    def arg_entiers(self, nom):
        valeur = self.arg(nom, "")
        try:
            return [int(v) for v in valeur.split(",") if v.strip()]
        except ValueError:
            raise ErreurHttp(400, f"Paramètre « {nom} » invalide : une liste de nombres est attendue.") from None

    def arg_booleen(self, nom):
        return (self.arg(nom) or "").lower() in ("1", "true", "oui")


class Reponse:
    def __init__(self, corps=b"", statut=200, type_contenu="application/json; charset=utf-8", entetes=None):
        self.corps = corps
        self.statut = statut
        self.type_contenu = type_contenu
        self.entetes = dict(entetes or {})

    @classmethod
    def json(cls, donnees, statut=200, entetes=None):
        entetes = {"Cache-Control": "no-store", **(entetes or {})}
        return cls(json.dumps(donnees, ensure_ascii=False).encode("utf-8"), statut, entetes=entetes)


class Routeur:
    """Associe « MÉTHODE /chemin/{id} » à une fonction.

    Les paramètres nommés « id » ou finissant par « _id » sont des entiers.
    """

    def __init__(self):
        self._routes = []

    @staticmethod
    def _compiler(motif):
        morceaux = re.split(r"\{(\w+)\}", motif)
        regex = ""
        for i, morceau in enumerate(morceaux):
            if i % 2 == 0:
                regex += re.escape(morceau)
            else:
                entier = morceau == "id" or morceau.endswith("_id")
                regex += f"(?P<{morceau}>\\d+)" if entier else f"(?P<{morceau}>[^/]+)"
        return re.compile(f"^{regex}$")

    def route(self, methode, motif):
        regex = self._compiler(motif)

        def decorer(fonction):
            self._routes.append((methode, regex, fonction))
            return fonction

        return decorer

    def resoudre(self, methode, chemin):
        chemin_connu = False
        for methode_route, regex, fonction in self._routes:
            correspondance = regex.match(chemin)
            if not correspondance:
                continue
            chemin_connu = True
            if methode_route == methode:
                params = {
                    cle: int(valeur) if cle == "id" or cle.endswith("_id") else valeur
                    for cle, valeur in correspondance.groupdict().items()
                }
                return fonction, params
        if chemin_connu:
            raise ErreurHttp(405, "Méthode non autorisée pour cette adresse.")
        raise ErreurHttp(404, "Adresse inconnue.")
