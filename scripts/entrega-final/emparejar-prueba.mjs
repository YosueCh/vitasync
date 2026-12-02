// Prueba real del emparejamiento por código con la seguridad ENCENDIDA y Firebase real: crea una persona de prueba («zz-prueba-reloj-…»)
// y su cuenta VitaSync, pide un código (lo que haría la app del celular) y, al final, verifica lo que llegó y lo borra todo.
//   node scripts/entrega-final/emparejar-prueba.mjs crear   <API> <CLAVE_API_WEB> <estado.json>
//   node scripts/entrega-final/emparejar-prueba.mjs codigo  <estado.json>        (imprime un código nuevo de 6 dígitos)
//   node scripts/entrega-final/emparejar-prueba.mjs ver     <estado.json>        (lo que llegó del reloj, leído CON la sesión de la persona)
//   node scripts/entrega-final/emparejar-prueba.mjs limpiar <estado.json>
import fs from 'node:fs';

const [modo, a, b, c] = process.argv.slice(2);
const AUTH = 'https://identitytoolkit.googleapis.com/v1';
const llamar = async (api, metodo, ruta, token, cuerpo) => {
  const r = await fetch(api + ruta, { method: metodo, headers: { 'content-type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  const t = await r.text(); let json = null; try { json = JSON.parse(t); } catch { /* */ }
  return { estado: r.status, json };
};
if (modo === 'crear') {
  const [api, key, archivo] = [a, b, c];
  const suf = Date.now().toString(36);
  const reg = await (await fetch(`${AUTH}/accounts:signUp?key=${key}`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: `zz-prueba-reloj-${suf}@uteq.test`, password: 'Clave-Segura-9', returnSecureToken: true }) })).json();
  const cuenta = await llamar(api, 'POST', '/usuarios', reg.idToken, { nombreCompleto: 'Reloj Pixel (prueba)', username: 'zzpixel' + suf, grupos: [] });
  fs.writeFileSync(archivo, JSON.stringify({ api, key, idToken: reg.idToken, uid: reg.localId, cuentaId: cuenta.json?.id, estadoCuenta: cuenta.estado }, null, 2));
  console.log('persona y cuenta creadas:', cuenta.estado, cuenta.json?.id);
} else {
  const e = JSON.parse(fs.readFileSync(a, 'utf8'));
  if (modo === 'codigo') {
    const r = await llamar(e.api, 'POST', `/smartwatch/emparejar?usuarioId=${e.cuentaId}`, e.idToken);
    console.log(r.estado === 200 ? `CODIGO ${r.json.codigo} (vale ${r.json.venceEnSeg / 60} min)` : `FALLO ${r.estado} ${JSON.stringify(r.json)}`);
  } else if (modo === 'ver') {
    const m = await llamar(e.api, 'GET', `/smartwatch/metrics?usuarioId=${e.cuentaId}`, e.idToken);
    const h = await llamar(e.api, 'GET', `/smartwatch/historial?usuarioId=${e.cuentaId}&limite=5`, e.idToken);
    console.log('última lectura:', m.estado, JSON.stringify(m.json));
    console.log('historial:', h.estado, (h.json || []).length, 'lecturas');
    for (const x of h.json || []) console.log('  ', x.timestamp, 'FC', x.frecuenciaCardiaca, 'pasos', x.pasos, 'bat', x.bateria);
  } else if (modo === 'limpiar') {
    if (e.cuentaId) await llamar(e.api, 'DELETE', `/usuarios/${e.cuentaId}`, e.idToken);
    await fetch(`${AUTH}/accounts:delete?key=${e.key}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken: e.idToken }) });
    console.log('persona y cuenta de prueba borradas');
  }
}
