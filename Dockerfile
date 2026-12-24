# syntax=docker/dockerfile:1
#
# LocalPrivacy als Container.
#
# Der Container ist ein reiner Dateiserver: Die Erkennung läuft im Browser des
# Nutzers (WASM), nicht hier. Es gibt kein Backend, das Texte sieht oder
# speichert — der Datenschutz-Eigenschaft des Werkzeugs ändert der Container
# nichts.
#
#   docker build -t localprivacy .
#   docker run --rm -p 127.0.0.1:4173:4173 localprivacy
#
# Ohne Modellgewichte (kleineres Image, Modell als Volume):
#   docker build --build-arg BAKE_MODEL=false -t localprivacy:slim .
#   mkdir -p data/models
#   docker run --rm --userns=keep-id \
#     -v "$PWD/data/models:/app/data/models" localprivacy:slim model:fetch
#   docker run -p 127.0.0.1:4173:4173 --userns=keep-id \
#     -v "$PWD/data/models:/app/data/models" localprivacy:slim
#
# Wichtig: nur data/models einhängen. Ein Mount auf /app/data würde die
# gebackenen Assets data/ort und data/pdfjs verdecken — dann schlagen
# ONNX-WASM und der PDF-Import fehl (404).
# Schreibrechte im Volume: `--userns=keep-id` (Podman rootless) bildet den
# Container-Benutzer auf den Host-Benutzer ab; Dateien bleiben danach dem eigenen
# Konto zugeordnet. `:U` chownt das Verzeichnis stattdessen auf die Sub-UID —
# danach kommt der Host-Benutzer nicht mehr ohne `podman unshare` heran.
#
# Hinweis: HEALTHCHECK wertet Docker aus; Podman ignoriert ihn im OCI-Format.
# Mit `podman build --format docker` greift er auch dort.

# ---------------------------------------------------------------- Oberfläche bauen
FROM node:22-alpine AS build
WORKDIR /app

# Nur die Manifeste kopieren: dieser Layer bleibt im Cache, solange sich die
# Abhängigkeiten nicht ändern.
COPY package.json package-lock.json ./
RUN npm ci

COPY index.html vite.config.js ./
COPY src ./src
RUN npm run build

# ------------------------------------------------------------------- Laufzeit-Assets
# Getrennte Stufe, damit der Cache erhalten bleibt, wenn sich nur Code ändert.
FROM node:22-alpine AS assets
WORKDIR /app

ARG MODEL=gliner_multi_pii-v1
ARG BAKE_MODEL=true

# copy-assets.mjs liest die Binärdateien aus den Paketen — gezielt kopieren statt
# des ganzen (1,1 GB) node_modules-Baums der Build-Stufe.
COPY --from=build /app/node_modules/onnxruntime-web ./node_modules/onnxruntime-web
COPY --from=build /app/node_modules/pdfjs-dist ./node_modules/pdfjs-dist
COPY scripts ./scripts
# ONNX-WASM und PDF.js-Worker immer backen: sie sind klein (37 MB) und müssen zur
# Bibliotheksversion passen. Nur die Modellgewichte (349 MB) sind optional.
RUN node scripts/copy-assets.mjs
RUN if [ "$BAKE_MODEL" = "true" ]; then \
      node scripts/fetch-model.mjs --model=${MODEL}; \
    else \
      mkdir -p data/models && echo '{"models":[]}' > data/models/index.json; \
    fi

# ------------------------------------------------------------------------ Laufzeit
FROM node:22-alpine AS runtime
WORKDIR /app

# Keine Laufzeit-Abhängigkeiten: der Server nutzt ausschließlich node:-Module.
ENV NODE_ENV=production

COPY --from=build  /app/dist ./dist
COPY --chown=node:node bin ./bin
# Der Server braucht nur die Pfad-Auflösung aus dem Kern (gemeinsame Grenze mit
# dem Vite-Plugin), nicht die Detektor-Module.
COPY --chown=node:node src/core/paths.js ./src/core/paths.js
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node package.json License THIRD_PARTY-NOTICES.md ./
COPY --chown=node:node --from=assets /app/data ./data

USER node
EXPOSE 4173

# Prüft, dass die Oberfläche ausgeliefert wird. Der Port ist fest, weil er im
# CMD steht — wer ihn überschreibt, muss den Healthcheck mit anpassen.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4173/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["node", "bin/localprivacy.mjs"]
# --host=0.0.0.0 ist im Container nötig, sonst ist der Port von außen nicht
# erreichbar. Nur auf 127.0.0.1 veröffentlichen, wenn das Gerät mehrsprachig ist:
#   -p 127.0.0.1:4173:4173
CMD ["serve", "--host=0.0.0.0", "--port=4173", "--no-open"]
