# Publicar VitaSync en internet (para que cualquiera instale la PWA)

Dos piezas, las dos con **HTTPS**: el **backend** (Render) y el **sitio + PWA** (Firebase Hosting).

## 1. Backend en Render (plan gratuito, sin tarjeta)
1. Cuenta en https://render.com (entra con GitHub) y autoriza el repositorio `YosueCh/vitasync`.
2. **New → Blueprint** → elige el repositorio: Render lee `render.yaml` (servicio `vitasync-api`, Docker, plan gratuito).
3. En el servicio → **Environment → Secret Files → Add**: nombre `serviceAccountKey.json`, contenido = el JSON de la cuenta de servicio de
   Firebase (Consola de Firebase → Configuración del proyecto → Cuentas de servicio → Generar clave nueva). **Nunca** lo subas a git.
4. Espera a que diga *Live*. La URL es `https://vitasync-api.onrender.com` (el nombre puede variar). Prueba `https://<url>/api/firmware/ultima` (200).
5. Si la URL no es la de arriba, ajusta `CORS_ORIGENES` (variable de entorno) para que incluya la dirección de tu sitio de Firebase Hosting.

Notas del plan gratuito: el servicio **se duerme tras ~15 min sin uso** y la primera petición tarda cerca de un minuto; la memoria es de 512 MB (la JVM
está acotada a 300 MB en el Dockerfile). Es suficiente para una demostración, no para producción.

## 2. Sitio y PWA en Firebase Hosting
```bash
npx firebase-tools login                       # una vez
bash scripts/entrega-final/desplegar-sitio.sh https://vitasync-api.onrender.com/api <CLAVE_API_WEB>
```
Publica en `https://vitasync-257d9.web.app`: el sitio de escritorio en `/` y la PWA en `/movil/` (los teléfonos llegan solos a `/movil/`).

## 3. Instalar la PWA (cualquier persona)
Abrir `https://vitasync-257d9.web.app` en Chrome (Android) → menú ⋮ → **Instalar aplicación** (en iPhone: Safari → Compartir → Agregar a pantalla de inicio).
Con HTTPS real no hace falta ninguna bandera especial.

## Seguridad de lo publicado
- La llave de Firebase vive solo en el panel de Render (archivo secreto); no está en el repositorio ni en la imagen.
- La seguridad del backend está **encendida** (inicio de sesión obligatorio); CORS solo acepta el sitio configurado y las redes locales de desarrollo.
- El emparejamiento del reloj limita los intentos fallidos por IP real (el servidor lee `X-Forwarded-For` detrás del proxy).
