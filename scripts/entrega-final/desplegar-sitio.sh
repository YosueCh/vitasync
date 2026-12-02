#!/bin/bash
# Publica el sitio y la PWA (/movil/) en Firebase Hosting (HTTPS). Requiere: haber iniciado sesión (npx firebase-tools login) y que el backend
# ya esté desplegado con HTTPS (su URL termina en /api).
#   bash scripts/entrega-final/desplegar-sitio.sh https://vitasync-api.onrender.com/api <CLAVE_API_WEB>
set -e
API="${1:?Falta la URL del backend, p. ej. https://vitasync-api.onrender.com/api}"
KEY="${2:?Falta la clave de API web de Firebase (no es secreta)}"
case "$API" in https://*) ;; *) echo "El backend debe ser https:// (el navegador bloquea http desde un sitio seguro)"; exit 1;; esac
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$RAIZ"
# 1) La vista móvil (PWA) con la dirección del backend y de Firebase Authentication de la nube
bash scripts/entrega-final/construir-movil.sh --dart-define=API_URL="$API" --dart-define=AUTH_BASE=https://identitytoolkit.googleapis.com --dart-define=FIREBASE_API_KEY="$KEY"
# 2) El sitio de escritorio (incluye /movil/)
cd vitasync-frontend
npx ng build
# 3) Configuración de ejecución del sitio publicado
cat > dist/vitasync-web/browser/config.js <<CONF
window.VITASYNC_API = '$API';
window.VITASYNC_AUTH_BASE = 'https://identitytoolkit.googleapis.com';
window.VITASYNC_API_KEY = '$KEY';
CONF
# 4) Publicar
npx firebase-tools deploy --only hosting
