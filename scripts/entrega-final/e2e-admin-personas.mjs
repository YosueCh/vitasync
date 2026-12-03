// Prueba real (Firebase y backend desplegados) de la administración de personas: el administrador da de alta a alguien con correo, contraseña y
// rol; esa persona inicia sesión con su rol; el administrador le cambia el rol, le bloquea el acceso (ya no puede entrar), se lo devuelve y la
// elimina. También: el administrador no puede tocarse a sí mismo y un paciente recibe 403. No deja nada atrás.
//   node scripts/entrega-final/e2e-admin-personas.mjs <API> <CLAVE_API_WEB> <credenciales.json>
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

const adm = await entrar('admin@vitasync.test', cred['admin@vitasync.test']);
ok(!!adm.idToken && rol(adm.idToken) === 'admin', 'el administrador inicia sesión');
const suf = Date.now().toString(36);
const correo = `zz-alta-${suf}@vitasync.test`;
const clave = 'Clave-Alta-' + suf;
let uid;
try {
  const lista0 = await http('GET', '/admin/usuarios', adm.idToken);
  ok(lista0.s === 200 && Array.isArray(lista0.j) && lista0.j.some((p) => p.rol === 'admin'), `el administrador ve la lista de personas (${lista0.j?.length})`);

  const malos = [{ correo: 'sin-arroba', clave, rol: 'paciente', nombreCompleto: 'X Y', username: 'zz' + suf }, { correo, clave: 'corta', rol: 'paciente', nombreCompleto: 'X Y', username: 'zz' + suf }, { correo, clave, rol: 'admin', nombreCompleto: 'X Y', username: 'zz' + suf }];
  const r400 = await Promise.all(malos.map((d) => http('POST', '/admin/usuarios', adm.idToken, d)));
  ok(r400.every((x) => x.s === 400), 'datos inválidos (correo, contraseña corta o rol admin) → 400');

  const alta = await http('POST', '/admin/usuarios', adm.idToken, { correo, clave, rol: 'medico', nombreCompleto: 'Zz Alta Prueba', username: 'zzalta' + suf });
  uid = alta.j?.uid;
  ok(alta.s === 201 && alta.j?.rol === 'medico' && alta.j?.cuentas?.length === 1, 'alta con correo, contraseña y rol → 201 con su cuenta VitaSync');
  ok((await http('POST', '/admin/usuarios', adm.idToken, { correo, clave, rol: 'paciente', nombreCompleto: 'Otro', username: 'otro' + suf })).s === 409, 'el mismo correo otra vez → 409');
  ok((await http('POST', '/admin/usuarios', adm.idToken, { correo: `zz-otro-${suf}@vitasync.test`, clave, rol: 'paciente', nombreCompleto: 'Otro', username: 'zzalta' + suf })).s === 409, 'el mismo usuario otra vez → 409');
  const tras = await http('GET', '/admin/usuarios', adm.idToken);
  ok(!tras.j.some((p) => p.correo === `zz-otro-${suf}@vitasync.test`), 'el alta rechazada por usuario repetido NO dejó una persona a medias');

  let s = await entrar(correo, clave);
  ok(!!s.idToken && rol(s.idToken) === 'medico', 'la persona nueva inicia sesión con su correo y contraseña, ya como médico');
  const mias = await http('GET', '/usuarios/mias', s.idToken);
  ok(mias.s === 200 && mias.j.length === 1 && mias.j[0].username === 'zzalta' + suf, 'su cuenta VitaSync existe y es suya');
  ok((await http('GET', '/admin/usuarios', s.idToken)).s === 403, 'el médico recién creado NO puede usar la administración (403)');

  ok((await http('PUT', '/admin/roles', adm.idToken, { cambios: [{ uid, rol: 'paciente' }] })).s === 200, 'el administrador le cambia el rol a paciente');
  s = await entrar(correo, clave);
  ok(rol(s.idToken) === 'paciente', 'al volver a iniciar sesión es paciente');

  ok((await http('PATCH', `/admin/usuarios/${uid}/acceso`, adm.idToken, { habilitada: false })).s === 200, 'el administrador bloquea su acceso');
  const bloq = await entrar(correo, clave);
  ok(!bloq.idToken, `con el acceso bloqueado ya no puede iniciar sesión (${bloq.error?.message})`);
  ok((await http('PATCH', `/admin/usuarios/${uid}/acceso`, adm.idToken, { habilitada: true })).s === 200, 'el administrador le devuelve el acceso');
  ok(!!(await entrar(correo, clave)).idToken, 'con el acceso devuelto vuelve a entrar');

  const yo = (await http('GET', '/admin/usuarios', adm.idToken)).j.find((p) => p.rol === 'admin' && p.correo === 'admin@vitasync.test');
  ok((await http('DELETE', `/admin/usuarios/${yo.uid}`, adm.idToken)).s === 400, 'el administrador NO puede eliminarse a sí mismo');
  ok((await http('PATCH', `/admin/usuarios/${yo.uid}/acceso`, adm.idToken, { habilitada: false })).s === 400, 'ni bloquearse a sí mismo');
} finally {
  if (uid) {
    const d = await http('DELETE', `/admin/usuarios/${uid}`, adm.idToken);
    ok(d.s === 200, 'el administrador elimina a la persona (y sus cuentas)');
    ok(!(await entrar(correo, clave)).idToken, 'la persona eliminada ya no puede entrar');
    const fin = await http('GET', '/admin/usuarios', adm.idToken);
    ok(!fin.j.some((p) => p.uid === uid), 'ya no aparece en la lista');
  }
}
