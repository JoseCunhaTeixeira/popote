"""Serveur HTTP de Popote : API JSON + fichiers de l'interface.

Uniquement la bibliothèque standard de Python : rien à installer, ce qui
convient bien à un Raspberry Pi.
"""

import argparse
import os
import signal
import socket
import sqlite3
import sys
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from . import __version__
from .api import routeur
from .db import connecter, initialiser
from .depot import ErreurDonnees
from .http_outils import ErreurHttp, Reponse, Requete

DOSSIER_STATIQUE = (Path(__file__).resolve().parent / "static").resolve()
TAILLE_MAX_CORPS = 20 * 1024 * 1024

TYPES_MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
}

POLITIQUE_CONTENU = (
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; "
    "connect-src 'self'; font-src 'self'; manifest-src 'self'; frame-ancestors 'none'; "
    "base-uri 'none'; form-action 'self'"
)


class Gestionnaire(BaseHTTPRequestHandler):
    server_version = f"Popote/{__version__}"
    sys_version = ""
    protocol_version = "HTTP/1.1"
    chemin_db = None
    journal = True

    def do_GET(self):
        self._traiter("GET")

    def do_HEAD(self):
        self._traiter("HEAD")

    def do_POST(self):
        self._traiter("POST")

    def do_PUT(self):
        self._traiter("PUT")

    def do_DELETE(self):
        self._traiter("DELETE")

    # --- Traitement --------------------------------------------------------

    def _traiter(self, methode):
        debut = time.monotonic()
        url = urlsplit(self.path)
        chemin = url.path
        try:
            if chemin.startswith("/api/"):
                reponse = self._api("GET" if methode == "HEAD" else methode, chemin, url.query)
            elif methode in ("GET", "HEAD"):
                reponse = self._statique(chemin)
            else:
                raise ErreurHttp(405, "Méthode non autorisée.")
        except ErreurHttp as erreur:
            reponse = Reponse.json({"erreur": erreur.message}, erreur.statut)
        except Exception:
            traceback.print_exc()
            reponse = Reponse.json({"erreur": "Erreur interne du serveur : consultez le journal."}, 500)
        try:
            self._envoyer(reponse, avec_corps=methode != "HEAD")
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
            return
        self._journaliser(methode, chemin, reponse.statut, debut)

    def _api(self, methode, chemin, query):
        fonction, params = routeur.resoudre(methode, chemin)
        corps = b""
        if methode in ("POST", "PUT", "DELETE"):
            self._verifier_provenance()
            corps = self._lire_corps()
            if methode != "DELETE":
                type_contenu = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
                if type_contenu != "application/json":
                    raise ErreurHttp(415, "Les données doivent être envoyées en JSON.")
        requete = Requete(methode, chemin, parse_qs(query), self.headers, corps)
        conn = connecter(self.chemin_db)
        try:
            resultat = fonction(requete, conn, **params)
            conn.valider()
        except ErreurDonnees as erreur:
            conn.annuler()
            raise ErreurHttp(erreur.statut, erreur.message) from None
        except sqlite3.IntegrityError:
            conn.annuler()
            traceback.print_exc()
            raise ErreurHttp(409, "Opération refusée : elle rendrait les données incohérentes.") from None
        except BaseException:
            conn.annuler()
            raise
        finally:
            conn.close()
        if isinstance(resultat, Reponse):
            return resultat
        if resultat is None:
            return Reponse(b"", 204, None)
        return Reponse.json(resultat)

    def _verifier_provenance(self):
        # Les navigateurs indiquent d'où vient une requête : on refuse qu'un
        # autre site, ouvert dans le même navigateur, modifie les données.
        provenance = self.headers.get("Sec-Fetch-Site")
        if provenance and provenance not in ("same-origin", "none"):
            raise ErreurHttp(403, "Requête refusée : elle ne vient pas de Popote.")

    def _lire_corps(self):
        if self.headers.get("Transfer-Encoding"):
            self.close_connection = True
            raise ErreurHttp(411, "La longueur du contenu doit être indiquée.")
        longueur = self.headers.get("Content-Length")
        if not longueur:
            return b""
        try:
            taille = int(longueur)
        except ValueError:
            self.close_connection = True
            raise ErreurHttp(400, "Longueur de contenu invalide.") from None
        if taille < 0 or taille > TAILLE_MAX_CORPS:
            self.close_connection = True
            raise ErreurHttp(413, "Envoi trop volumineux (20 Mo au plus).")
        return self.rfile.read(taille)

    def _statique(self, chemin):
        chemin = unquote(chemin)
        if chemin in ("", "/"):
            chemin = "/index.html"
        fichier = (DOSSIER_STATIQUE / chemin.lstrip("/")).resolve()
        if DOSSIER_STATIQUE not in fichier.parents or not fichier.is_file():
            raise ErreurHttp(404, "Page introuvable.")
        etat = fichier.stat()
        etag = f'"{etat.st_mtime_ns:x}-{etat.st_size:x}"'
        cache = "public, max-age=2592000" if fichier.suffix == ".woff2" else "no-cache"
        entetes = {"ETag": etag, "Cache-Control": cache}
        if self.headers.get("If-None-Match") == etag:
            return Reponse(b"", 304, None, entetes)
        type_contenu = TYPES_MIME.get(fichier.suffix.lower(), "application/octet-stream")
        return Reponse(fichier.read_bytes(), 200, type_contenu, entetes)

    def _envoyer(self, reponse, avec_corps=True):
        self.send_response(reponse.statut)
        if reponse.type_contenu:
            self.send_header("Content-Type", reponse.type_contenu)
        if reponse.statut not in (204, 304):
            self.send_header("Content-Length", str(len(reponse.corps)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "same-origin")
        if (reponse.type_contenu or "").startswith("text/html"):
            self.send_header("Content-Security-Policy", POLITIQUE_CONTENU)
            self.send_header("X-Frame-Options", "DENY")
        for cle, valeur in reponse.entetes.items():
            self.send_header(cle, valeur)
        if self.close_connection:
            self.send_header("Connection", "close")
        self.end_headers()
        if avec_corps and reponse.corps and reponse.statut not in (204, 304):
            self.wfile.write(reponse.corps)

    # --- Journal -----------------------------------------------------------

    def _journaliser(self, methode, chemin, statut, debut):
        if not self.journal or (not chemin.startswith("/api/") and statut in (200, 304)):
            return
        duree = (time.monotonic() - debut) * 1000
        sys.stderr.write(
            f"{time.strftime('%Y-%m-%d %H:%M:%S')} {self.client_address[0]} "
            f"{methode} {chemin} → {statut} ({duree:.0f} ms)\n"
        )

    def log_message(self, format, *args):  # journal par défaut remplacé par _journaliser
        pass

    def log_error(self, format, *args):
        sys.stderr.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {self.client_address[0]} {format % args}\n")


class Serveur(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class ServeurIPv6(Serveur):
    address_family = socket.AF_INET6


def adresses_reseau():
    """Adresses IPv4 de la machine (hors boucle locale), pour l'affichage au démarrage."""
    adresses = set()
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))  # aucun paquet n'est envoyé
            adresses.add(s.getsockname()[0])
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            adresses.add(info[4][0])
    except OSError:
        pass
    return sorted(a for a in adresses if not a.startswith("127."))


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="python -m popote",
        description="Popote : recettes, menus de la semaine et liste de courses.",
    )
    parser.add_argument(
        "--hote", default=os.environ.get("POPOTE_HOTE", "0.0.0.0"),
        help="adresse d'écoute (défaut : 0.0.0.0, accessible depuis le réseau local et le VPN)",
    )
    parser.add_argument(
        "--port", type=int, default=int(os.environ.get("POPOTE_PORT", "8080")),
        help="port d'écoute (défaut : 8080)",
    )
    parser.add_argument(
        "--db", default=os.environ.get("POPOTE_DB", os.path.join("data", "popote.db")),
        help="fichier de la base SQLite (défaut : data/popote.db)",
    )
    parser.add_argument(
        "--recettes", default=os.environ.get("POPOTE_RECETTES"),
        help="dossier des fichiers de recettes (défaut : « recettes » à côté de la base)",
    )
    args = parser.parse_args(argv)

    chemin_db = os.path.abspath(args.db)
    dossier_recettes = os.path.abspath(args.recettes or os.path.join(os.path.dirname(chemin_db), "recettes"))
    bilan = initialiser(chemin_db, dossier_recettes)
    Gestionnaire.chemin_db = chemin_db

    classe = ServeurIPv6 if ":" in args.hote else Serveur
    serveur = classe((args.hote, args.port), Gestionnaire)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))

    print(f"Popote {__version__} — base : {chemin_db}", flush=True)
    print(
        f"  Recettes : {dossier_recettes} ({len(bilan['ajoutees'])} ajoutée(s), "
        f"{len(bilan['modifiees'])} mise(s) à jour depuis les fichiers)",
        flush=True,
    )
    for erreur in bilan["erreurs"]:
        print(f"  ⚠ {erreur['fichier']} : {erreur['message']}", flush=True)
    if args.hote in ("0.0.0.0", "::"):
        print(f"  Sur cette machine : http://localhost:{args.port}", flush=True)
        if not os.path.exists("/.dockerenv"):
            for adresse in adresses_reseau():
                print(f"  Sur le réseau     : http://{adresse}:{args.port}", flush=True)
    else:
        print(f"  Adresse : http://{args.hote}:{args.port}", flush=True)
    try:
        serveur.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        serveur.server_close()
        print("Popote arrêté.", flush=True)
    return 0
