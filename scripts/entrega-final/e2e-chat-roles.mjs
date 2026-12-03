// Prueba real (Firebase y backend desplegados) del chat médico-paciente con ROLES: un paciente de prueba escribe, el médico lo ve en su
// lista, lee y responde; un paciente ajeno no puede leer esa conversación; solo el administrador usa /api/admin. Crea y BORRA un paciente temporal.
//   node scripts/entrega-final/e2e-chat-roles.mjs <API> <CLAVE_API_WEB> <credenciales.json>
import fs from 'node:fs';
const [API, KEY, CRED] = process.argv.slice(2);
const cred = JSON.parse(fs.readFileSync(CRED, 'utf8'));
const AUTH = 'https://identitytoolkit.googleapis.com/v1';
const http = async (m, ruta, token, cuerpo) => {
  const r = await fetch(API + ruta, { method: m, headers: { 'content-type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  let j = null; try { j = await r.json(); } catch { /* sin cuerpo */ } return { s: r.status, j };
};
const entrar = async (correo, pw) => (await (await fetch(`${AUTH}/accounts:signInWithPassword?key=${KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: correo, password: pw, returnSecureToken: true }) })).json());
const rol = (t) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()).rol ?? 'paciente';
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) process.exitCode = 1; };

// Médico y administrador: sesión, rol en el token y su cuenta VitaSync (se crea si falta)
const doc = await entrar('doc@vitasync.test', cred['doc@vitasync.test']);
const adm = await entrar('admin@vitasync.test', cred['admin@vitasync.test']);
ok(doc.idToken && rol(doc.idToken) === 'medico', 'el médico inicia sesión y su token trae rol=medico');
ok(adm.idToken && rol(adm.idToken) === 'admin', 'el administrador inicia sesión y su token trae rol=admin');
async function asegurarCuenta(sesion, nombre, username) {
  const todas = (await http('GET', '/usuarios', sesion.idToken)).j ?? [];
  const mia = todas.find((u) => u.username === username);
  if (mia) return mia.id;
  const c = await http('POST', '/usuarios', sesion.idToken, { nombreCompleto: nombre, username, grupos: [] });
  return c.j?.id;
}
const cuentaDoc = await asegurarCuenta(doc, 'Doctor Prueba', 'doctor');
const cuentaAdm = await asegurarCuenta(adm, 'Administrador', 'administrador');
ok(!!cuentaDoc && !!cuentaAdm, `cuentas VitaSync listas: doctor ${cuentaDoc?.slice(0, 8)}, administrador ${cuentaAdm?.slice(0, 8)}`);

// Paciente temporal
const suf = Date.now().toString(36);
const pac = await (await fetch(`${AUTH}/accounts:signUp?key=${KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `zz-paciente-${suf}@uteq.test`, password: 'Clave-Segura-9', returnSecureToken: true }) })).json();
const cp = (await http('POST', '/usuarios', pac.idToken, { nombreCompleto: 'Paciente Temporal', username: 'zzpac' + suf, grupos: [] })).j?.id;
const otro = await (await fetch(`${AUTH}/accounts:signUp?key=${KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `zz-ajeno-${suf}@uteq.test`, password: 'Clave-Segura-9', returnSecureToken: true }) })).json();
try {
  const m1 = await http('POST', `/chat/${cp}/mensajes`, pac.idToken, { emisor: 'PACIENTE', texto: 'Hola doctor, me siento mareado', idCliente: 'e2e-' + suf });
  ok(m1.s === 200, 'el paciente envía un mensaje');
  const lista = await http('GET', '/usuarios', doc.idToken);
  ok(lista.s === 200 && lista.j.some((u) => u.id === cp), 'el médico VE al paciente en su lista (para elegirlo)');
  const lee = await http('GET', `/chat/${cp}/mensajes`, doc.idToken);
  ok(lee.s === 200 && JSON.stringify(lee.j).includes('mareado'), 'el médico lee el mensaje del paciente');
  const resp = await http('POST', `/chat/${cp}/mensajes`, doc.idToken, { emisor: 'MEDICO', texto: 'Bebe agua y descansa; te reviso en un rato', idCliente: 'e2e-r-' + suf });
  ok(resp.s === 200, 'el médico responde');
  const vuelta = await http('GET', `/chat/${cp}/mensajes`, pac.idToken);
  ok(vuelta.s === 200 && JSON.stringify(vuelta.j).includes('Bebe agua'), 'el paciente recibe la respuesta del médico');
  const ajeno = await http('GET', `/chat/${cp}/mensajes`, otro.idToken);
  ok(ajeno.s === 403, `un paciente AJENO no puede leer esa conversación (HTTP ${ajeno.s})`);
  ok((await http('GET', '/admin/personas', pac.idToken)).s === 403, 'el paciente NO puede usar /admin');
  ok((await http('GET', '/admin/personas', doc.idToken)).s === 403, 'el médico NO puede usar /admin');
  ok((await http('GET', '/admin/personas', adm.idToken)).s === 200, 'el administrador SÍ puede usar /admin (pestaña Roles)');
} finally {
  await http('POST', `/chat/${cp}/cerrar`, pac.idToken);
  await http('DELETE', `/usuarios/${cp}`, adm.idToken);
  for (const p of [pac, otro]) await fetch(`${AUTH}/accounts:delete?key=${KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken: p.idToken }) });
  console.log('paciente temporal y su cuenta borrados');
}
