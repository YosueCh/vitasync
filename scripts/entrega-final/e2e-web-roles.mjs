// Prueba en un navegador REAL del sitio publicado, por rol: el médico ve «Pacientes y chat» (y no Roles), elige a un paciente, ve su resumen
// y chatea; el administrador ve «Roles» y la lista de personas. Al terminar deja la conversación vacía y abierta.
//   node scripts/entrega-final/e2e-web-roles.mjs <sitio> <credenciales.json> <playwright-core> <chrome.exe> <usernamePaciente>
import fs from 'node:fs';
import { createRequire } from 'node:module';
const [SITIO, CRED, PLAYWRIGHT, CHROME, PACIENTE] = process.argv.slice(2);
const cred = JSON.parse(fs.readFileSync(CRED, 'utf8'));
const { chromium } = createRequire(import.meta.url)(PLAYWRIGHT);
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) process.exitCode = 1; };
const nav = await chromium.launch({ executablePath: CHROME });

async function entrar(correo) {
  const ctx = await nav.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(SITIO + '/acceso', { waitUntil: 'load' });
  await p.fill('input[type=email], #correo', correo);
  await p.fill('input[type=password], #clave', cred[correo]);
  await p.click('button[type=submit]');
  await p.waitForURL((u) => !u.pathname.startsWith('/acceso'), { timeout: 60000 });
  await p.waitForTimeout(1500);
  await cerrarPromo(p);
  return { ctx, p };
}
// El sitio muestra una ventana promocional a quien entra: se cierra como lo haría una persona.
const cerrarPromo = async (p) => { const x = p.locator('.modal-card__close'); if (await x.count()) await x.first().click().catch(() => {}); };
const textoMenu = (p) => p.locator('.navbar__menu').innerText();

// ---- Médico
{
  const { ctx, p } = await entrar('doc@vitasync.test');
  const menu = await textoMenu(p);
  ok(new URL(p.url()).pathname === '/panel', 'al iniciar sesión el médico cae en su Panel de pacientes');
  ok(!/Inicio/.test(menu), 'con la sesión abierta ya no aparece «Inicio» en el menú');
  await p.waitForSelector('.pn-ficha', { timeout: 40000 });
  await p.waitForTimeout(1500);
  const fichas = await p.locator('.pn-ficha').evaluateAll((n) => n.map((x) => [x.getAttribute('data-paciente'), x.getAttribute('data-estado')]));
  const nombres = fichas.map((x) => x[0]);
  ok(!nombres.includes('doctor') && !nombres.includes('administrador'), 'el médico y el administrador NO aparecen como pacientes');
  ok(['ana.demo', 'beto.demo', 'carla.demo', 'diego.demo', 'yosue'].every((n) => nombres.includes(n)), `aparecen los pacientes de demostración y Yosue (${nombres.join(', ')})`);
  ok(fichas[0][1] === 'alerta' && fichas[0][0] === 'beto.demo', 'el paciente en alerta (Beto) sale primero');
  ok(Object.fromEntries(fichas)['ana.demo'] === 'normal' && Object.fromEntries(fichas)['diego.demo'] === 'atencion', 'Ana sale normal y Diego en atención');
  const detalleAna = await p.locator('[data-paciente="ana.demo"]').innerText();
  ok(/km/.test(detalleAna) && /(ligera|moderada)/i.test(detalleAna), 'la tarjeta muestra la distancia y el nivel de actividad del reloj');
  await p.screenshot({ path: process.env.TEMP + '/web-panel.png', fullPage: true });
  ok(menu.includes('Pacientes y chat'), 'el médico ve la pestaña «Pacientes y chat»');
  ok(!menu.includes('Roles') && !menu.includes('Usuarios') && !menu.includes('Dashboard'), 'el médico NO ve Roles, Usuarios ni Dashboard');
  await p.click('#nav-pacientes');
  await p.waitForSelector(`[data-paciente="${PACIENTE}"]`, { timeout: 30000 }).then(() => ok(true, `el médico ve al paciente «${PACIENTE}» en su lista`)).catch(() => ok(false, `el médico ve al paciente «${PACIENTE}» en su lista`));
  await p.click(`[data-paciente="${PACIENTE}"]`);
  await p.waitForTimeout(2500);
  const cuerpo = await p.locator('main, body').first().innerText();
  ok(cuerpo.includes('Resumen de salud'), 'se muestra el resumen de salud del paciente');
  if (await p.locator('#chat-reabrir').count()) { await p.click('#chat-reabrir'); await p.waitForTimeout(1500); ok(true, 'el chat estaba cerrado y el médico lo reabre con «Reabrir chat»'); }
  const msg = 'Hola, soy el doctor (prueba web) ' + Date.now().toString(36);
  await p.fill('#chat-texto', msg);
  await p.click('#chat-enviar');
  await p.waitForFunction((t) => document.querySelector('#chat-mensajes')?.innerText.includes(t), msg, { timeout: 20000 }).then(() => ok(true, 'el mensaje del médico aparece en el chat')).catch(() => ok(false, 'el mensaje del médico aparece en el chat'));
  await p.screenshot({ path: process.env.TEMP + '/web-medico.png', fullPage: true });
  // dejar la conversación limpia (cerrarla borra el historial)
  const token = await p.evaluate(() => JSON.parse(sessionStorage.getItem('vitasync_sesion')).token);
  const api = await p.evaluate(() => window.VITASYNC_API);
  const id = await p.evaluate(async ({ api, token, u }) => (await (await fetch(api + '/usuarios', { headers: { Authorization: 'Bearer ' + token } })).json()).find((x) => x.username === u)?.id, { api, token, u: PACIENTE });
  if (id) await p.evaluate(async ({ api, token, id }) => { const h = { method: 'POST', headers: { Authorization: 'Bearer ' + token } }; await fetch(`${api}/chat/${id}/cerrar`, h); await fetch(`${api}/chat/${id}/abrir`, h); }, { api, token, id });
  await p.goto(SITIO + '/roles');
  await p.waitForTimeout(1000);
  ok(!new URL(p.url()).pathname.startsWith('/roles'), 'el médico que abre /roles a mano es devuelto al inicio');
  await ctx.close();
}
// ---- Administrador
{
  const { ctx, p } = await entrar('admin@vitasync.test');
  const menu = await textoMenu(p);
  ok(new URL(p.url()).pathname === '/usuarios', 'al iniciar sesión el administrador cae en la administración de personas');
  ok(menu.includes('Usuarios') && !menu.includes('Roles') && !/Inicio/.test(menu), 'el administrador ve «Usuarios» (ya sin «Roles» ni «Inicio»)');
  await p.waitForSelector('#tabla-personas tbody tr', { timeout: 30000 });
  const filas = await p.locator('#tabla-personas tbody tr').count();
  const tabla = await p.locator('#tabla-personas').innerText();
  ok(filas >= 3 && tabla.includes('doc@vitasync.test') && tabla.includes('Administrador'), `el administrador ve la lista de personas (${filas}) con su rol y estado`);
  const pagina = await p.locator('main, body').first().innerText();
  ok(!/Grupo/.test(pagina), 'ya no existe el selector «Grupo» (alumnos/invitados/staff)');
  ok(await p.locator('#alta-correo').count() === 1 && await p.locator('#alta-rol').count() === 1, 'está el formulario para dar de alta con correo, contraseña y rol');
  ok((await p.locator('tr[data-correo="admin@vitasync.test"] .js-eliminar').count()) === 0, 'al administrador no se le ofrece eliminarse a sí mismo');
  await p.screenshot({ path: process.env.TEMP + '/web-admin.png', fullPage: true });
  await ctx.close();
}
await nav.close();
