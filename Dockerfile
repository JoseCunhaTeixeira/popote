# Popote : recettes, menus de la semaine et liste de courses.
# Image légère, sans dépendance Python : fonctionne sur Raspberry Pi (arm64, armv7) comme sur PC.
FROM python:3.13-alpine

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    POPOTE_DB=/data/popote.db \
    POPOTE_PORT=8080 \
    TZ=Europe/Paris

RUN apk add --no-cache su-exec tzdata

WORKDIR /app
COPY popote/ ./popote/
# Recettes copiées dans /data/recettes au premier lancement si ce dossier n'existe pas encore.
COPY data/recettes/ ./recettes-initiales/
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

VOLUME /data
EXPOSE 8080

HEALTHCHECK --interval=60s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:%s/api/sante' % os.environ.get('POPOTE_PORT', '8080'), timeout=4)" || exit 1

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["python", "-m", "popote"]
