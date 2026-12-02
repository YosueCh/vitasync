/* Configuración de ejecución del sitio (se carga antes que la app). En desarrollo se deja vacía: el sitio usa localhost.
 * El script de despliegue (scripts/entrega-final/desplegar-sitio.sh) la REEMPLAZA en el paquete publicado con:
 *   window.VITASYNC_API       = 'https://<tu-backend>/api';
 *   window.VITASYNC_AUTH_BASE = 'https://identitytoolkit.googleapis.com';
 *   window.VITASYNC_API_KEY   = '<clave de API web de Firebase>';   // no es secreta
 */
