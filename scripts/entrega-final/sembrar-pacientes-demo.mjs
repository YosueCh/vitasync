// Datos de DEMOSTRACIÓN para el panel del médico: crea 4 pacientes de prueba (cada uno con su correo, su cuenta VitaSync «(demo)» y un
// historial de lecturas del reloj) y le deja unas lecturas a una cuenta existente (p. ej. la de Yosue). Todo es de ejemplo: las cuentas
// se llaman «… (demo)» para que nadie lo confunda con pacientes reales. Cuando el reloj de esa persona sincronice, sus lecturas reales
// pasan a ser las más recientes.
//   node scripts/entrega-final/sembrar-pacientes-demo.mjs sembrar <API> <CLAVE_API_WEB> <credenciales.json> <idCuentaExistente>
//   node scripts/entrega-final/sembrar-pacientes-demo.mjs borrar  <API> <CLAVE_API_WEB> <credenciales.json> [idCuentaExistente]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [modo, API, KEY, CRED, EXISTENTE] = process.argv.slice(2);
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const k = JSON.parse(fs.readFileSync(path.join(raiz, 'vitasync-backend/src/main/resources/serviceAccountKey.json'), 'utf8'));
const cred = fs.existsSync(CRED) ? JSON.parse(fs.readFileSync(CRED, 'utf8')) : {};
const AUTH = 'https://identitytoolkit.googleapis.com/v1';
const FS = `https://firestore.googleapis.com/v1/projects/${k.project_id}/databases/(default)/documents`;

// ---- token de la cuenta de servicio (Firestore y administración de Authentication)
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const t0 = Math.floor(Date.now() / 1000);
const cab = { alg: 'RS256', typ: 'JWT', kid: k.private_key_id };
const cu = { iss: k.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud: 'https://oauth2.googleapis.com/token', iat: t0, exp: t0 + 3000 };
const firma = crypto.sign('RSA-SHA256', Buffer.from(`${b64(cab)}.${b64(cu)}`), k.private_key).toString('base64url');
const tok = (await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${b64(cab)}.${b64(cu)}.${firma}` }) })).json()).access_token;
const H = { Authorization: 'Bearer ' + tok, 'content-type': 'application/json' };

// ---- los pacientes de demostración y cómo se ven sus últimas horas (FC = frecuencia cardíaca en lpm)
const PACIENTES = [
  { correo: 'paciente.ana@vitasync.test', nombre: 'Ana Torres (demo)', usuario: 'ana.demo', perfil: 'normal',
    fc: [68, 70, 72, 74, 71, 69, 73, 76, 78, 75, 72, 70, 71, 72], pasosFinal: 8400, bateria: 71, nivel: ['ligera', 'moderada'] },
  { correo: 'paciente.beto@vitasync.test', nombre: 'Beto Ruiz (demo)', usuario: 'beto.demo', perfil: 'alerta',
    fc: [82, 86, 90, 95, 99, 104, 108, 112, 116, 121, 124, 127, 129, 131], pasosFinal: 3100, bateria: 58, nivel: ['moderada', 'intensa'] },
  { correo: 'paciente.carla@vitasync.test', nombre: 'Carla Méndez (demo)', usuario: 'carla.demo', perfil: 'atencion',
    fc: [88, 90, 92, 95, 97, 99, 98, 100, 101, 102, 103, 104, 104, 105], pasosFinal: 6200, bateria: 11, nivel: ['ligera', 'moderada'] },
  { correo: 'paciente.diego@vitasync.test', nombre: 'Diego Salas (demo)', usuario: 'diego.demo', perfil: 'atencion',
    fc: [58, 56, 55, 53, 52, 50, 49, 48, 47, 47, 46, 46, 45, 45], pasosFinal: 1900, bateria: 83, nivel: ['reposo'] },
];
const YOSUE = { fc: [72, 74, 71, 76, 79, 75, 73, 78, 82, 77, 74, 73, 75, 74], pasosFinal: 5600, bateria: 63, nivel: ['ligera', 'moderada'] };

const valor = (v) => typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === 'string' ? { stringValue: v } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([a, b]) => [a, valor(b)])) } };
async function guardarLectura(cuentaId, l) {
  const campos = Object.fromEntries(Object.entries(l).map(([a, b]) => [a, valor(b)]));
  const r = await fetch(`${FS}/devices/${cuentaId}/historial`, { method: 'POST', headers: H, body: JSON.stringify({ fields: campos }) });
  if (!r.ok) throw new Error('Firestore ' + r.status + ' ' + (await r.text()).slice(0, 120));
}
/** Lecturas cada ~25 min (la última, hace unos minutos): pasos y calorías crecen, la batería baja y la FC sigue el perfil. */
function lecturas(p, ahora) {
  const n = p.fc.length;
  return p.fc.map((fc, i) => {
    const t = ahora - (n - 1 - i) * 25 * 60_000 - 3 * 60_000;
    const avance = (i + 1) / n;
    const pasos = Math.round(p.pasosFinal * avance);
    return {
      pasos, calorias: Math.round(pasos * 0.04), suenoHoras: 7.2, frecuenciaCardiaca: fc,
      bateria: Math.min(100, Math.round(p.bateria + (n - 1 - i) * 1.2)),
      distanciaKm: Math.round(pasos * 0.75) / 1000, nivelActividad: p.nivel[i % p.nivel.length],
      origenes: { frecuenciaCardiaca: 'real', pasos: 'real', bateria: 'real', actividad: 'real', calorias: 'estimado', distancia: 'estimado', sueno: 'simulado' },
      timestamp: new Date(t).toISOString(), ts: t,
    };
  });
}

const api = async (m, ruta, token, cuerpo) => {
  const r = await fetch(API + ruta, { method: m, headers: { 'content-type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  let j = null; try { j = await r.json(); } catch { /* sin cuerpo */ } return { s: r.status, j };
};
async function sesion(correo, pw) {
  let r = await (await fetch(`${AUTH}/accounts:signInWithPassword?key=${KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: correo, password: pw, returnSecureToken: true }) })).json();
  if (r.idToken) return { ...r, nuevo: false };
  r = await (await fetch(`${AUTH}/accounts:signUp?key=${KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: correo, password: pw, returnSecureToken: true }) })).json();
  return { ...r, nuevo: true };
}
async function borrarHistorial(cuentaId) {
  for (;;) {
    const l = await (await fetch(`${FS}/devices/${cuentaId}/historial?pageSize=100`, { headers: H })).json();
    if (!l.documents?.length) return;
    for (const d of l.documents) await fetch(`https://firestore.googleapis.com/v1/${d.name}`, { method: 'DELETE', headers: H });
  }
}

if (modo === 'sembrar') {
  const ahora = Date.now();
  for (const p of PACIENTES) {
    cred[p.correo] ??= 'Vita-' + crypto.randomBytes(5).toString('hex');
    const s = await sesion(p.correo, cred[p.correo]);
    if (!s.idToken) { console.log('FALLA sesión', p.correo, JSON.stringify(s).slice(0, 100)); continue; }
    const mias = (await api('GET', '/usuarios', s.idToken)).j ?? [];
    let cuenta = mias.find((u) => u.username === p.usuario);
    if (!cuenta) cuenta = (await api('POST', '/usuarios', s.idToken, { nombreCompleto: p.nombre, username: p.usuario, grupos: [] })).j;
    if (!cuenta?.id) { console.log('FALLA cuenta', p.usuario); continue; }
    await borrarHistorial(cuenta.id);
    for (const l of lecturas(p, ahora)) await guardarLectura(cuenta.id, l);
    console.log(`OK   ${p.nombre}: cuenta ${cuenta.id.slice(0, 8)}, ${p.fc.length} lecturas (${p.perfil})`);
  }
  if (EXISTENTE) {
    await borrarHistorial(EXISTENTE);
    for (const l of lecturas(YOSUE, ahora)) await guardarLectura(EXISTENTE, l);
    console.log(`OK   cuenta existente ${EXISTENTE.slice(0, 8)}: ${YOSUE.fc.length} lecturas de ejemplo`);
  }
  fs.writeFileSync(CRED, JSON.stringify(cred));
} else if (modo === 'borrar') {
  const au = await (await fetch(`${AUTH}/projects/${k.project_id}/accounts:batchGet?maxResults=200`, { headers: H })).json();
  const uid = Object.fromEntries((au.users ?? []).map((u) => [u.email, u.localId]));
  const us = await (await fetch(`${FS}/usuarios?pageSize=200`, { headers: H })).json();
  for (const p of PACIENTES) {
    const d = (us.documents ?? []).find((x) => x.fields?.username?.stringValue === p.usuario);
    if (d) {
      const id = d.name.split('/').pop();
      await borrarHistorial(id);
      await fetch(`https://firestore.googleapis.com/v1/${d.name}`, { method: 'DELETE', headers: H });
      await fetch(`${FS}/devices/${id}`, { method: 'DELETE', headers: H });
    }
    if (uid[p.correo]) await fetch(`${AUTH}/projects/${k.project_id}/accounts:delete`, { method: 'POST', headers: H, body: JSON.stringify({ localId: uid[p.correo] }) });
    console.log('borrado', p.nombre);
  }
  if (EXISTENTE) { await borrarHistorial(EXISTENTE); console.log('historial de la cuenta existente borrado'); }
} else console.log('Uso: sembrar|borrar <API> <CLAVE_API_WEB> <credenciales.json> [idCuenta]');
