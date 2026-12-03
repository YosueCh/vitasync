import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { AuthService } from '../../core/auth.service';
import { NuevaPersona, PersonaAdmin, RolesService } from '../../services/roles.service';
import { Administracion, generarClave } from './administracion';

const persona = (correo: string, rol: PersonaAdmin['rol'], extra: Partial<PersonaAdmin> = {}): PersonaAdmin => ({
  uid: 'uid-' + correo, correo, rol, deshabilitada: false, creadaMs: 1, ultimoAccesoMs: null,
  cuentas: [{ id: 'c-' + correo, nombreCompleto: 'Nombre ' + correo, username: correo.split('@')[0] }], ...extra,
});

function montar(inicial: PersonaAdmin[], fallos: { crear?: string } = {}) {
  const llamadas: string[] = [];
  let lista = [...inicial];
  TestBed.configureTestingModule({
    providers: [
      { provide: AuthService, useValue: { sesion: signal({ uid: 'uid-admin@x.mx', correo: 'admin@x.mx', token: 't', vence: Date.now() + 1e6 }) } },
      {
        provide: RolesService,
        useValue: {
          usuarios: () => of(lista),
          crear: (d: NuevaPersona) => {
            llamadas.push('crear ' + d.correo + ' ' + d.rol);
            if (fallos.crear) return throwError(() => ({ error: { error: fallos.crear } }));
            const nueva = persona(d.correo, d.rol);
            lista = [...lista, nueva];
            return of(nueva);
          },
          asignar: (c: { uid: string; rol: string }[]) => {
            llamadas.push('asignar ' + c[0].uid + ' ' + c[0].rol);
            return of({});
          },
          acceso: () => of({}),
          eliminar: () => of({}),
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(Administracion);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, llamadas };
}

const escribir = (el: HTMLElement, id: string, valor: string) => {
  const i = el.querySelector<HTMLInputElement>(id)!;
  i.value = valor;
  i.dispatchEvent(new Event('input'));
};

describe('generarClave', () => {
  it('tiene la longitud pedida, mayúscula, minúscula y dígitos, y no usa caracteres confusos', () => {
    for (let i = 0; i < 30; i++) {
      const c = generarClave(12);
      expect(c).toHaveLength(12);
      expect(c).toMatch(/[a-z]/);
      expect(c).toMatch(/[A-Z]/);
      expect(c).toMatch(/[0-9]/);
      expect(c).not.toMatch(/[0O1lI]/);
    }
    expect(generarClave(12)).not.toBe(generarClave(12));
  });
});

describe('Administración de personas', () => {
  const base = () => [persona('admin@x.mx', 'admin'), persona('ana@x.mx', 'paciente'), persona('doc@x.mx', 'medico', { deshabilitada: true })];

  it('muestra el resumen y cada persona; al administrador no le ofrece bloquear ni eliminar y se marca «(tú)»', () => {
    const { el } = montar(base());
    const k = (id: string) => el.querySelector(id)!.textContent!.trim();
    expect([k('#kpi-personas'), k('#kpi-medicos'), k('#kpi-pacientes'), k('#kpi-bloqueadas')]).toEqual(['3', '1', '1', '1']);
    const admin = el.querySelector('tr[data-correo="admin@x.mx"]')!;
    expect(admin.textContent).toContain('(tú)');
    expect(admin.querySelector('.js-eliminar')).toBeNull();
    expect(admin.querySelector('.js-acceso')).toBeNull();
    expect(el.querySelector('tr[data-correo="ana@x.mx"] .js-eliminar')).not.toBeNull();
    expect(el.querySelector('tr[data-correo="doc@x.mx"]')!.textContent).toContain('Bloqueado');
    expect(el.querySelector('tr[data-correo="doc@x.mx"] .js-acceso')!.textContent).toContain('Devolver acceso');
  });

  it('la búsqueda y el filtro por rol reducen la lista', () => {
    const { fixture, el } = montar(base());
    escribir(el, '#admin-buscar', 'ana');
    fixture.detectChanges();
    expect([...el.querySelectorAll('#tabla-personas tbody tr')].map((t) => t.getAttribute('data-correo'))).toEqual(['ana@x.mx']);
    escribir(el, '#admin-buscar', '');
    (el.querySelectorAll('.ad-filtros button')[2] as HTMLButtonElement).click(); // Médicos
    fixture.detectChanges();
    expect([...el.querySelectorAll('#tabla-personas tbody tr')].map((t) => t.getAttribute('data-correo'))).toEqual(['doc@x.mx']);
  });

  it('no deja crear con datos incompletos y dice qué falta', () => {
    const { fixture, el, llamadas } = montar(base());
    escribir(el, '#alta-nombre', 'Luis Mora');
    fixture.detectChanges();
    expect(el.querySelector('#alta-falta')!.textContent).toContain('usuario');
    (el.querySelector('#alta-crear') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(llamadas).toEqual([]);
    escribir(el, '#alta-usuario', 'lmora');
    escribir(el, '#alta-correo', 'sin-arroba');
    fixture.detectChanges();
    expect(el.querySelector('#alta-falta')!.textContent).toContain('correo');
  });

  it('con datos válidos crea a la persona con el rol elegido, la muestra en la lista y entrega la contraseña una sola vez', () => {
    const { fixture, el, llamadas } = montar(base());
    escribir(el, '#alta-nombre', 'Luis Mora');
    escribir(el, '#alta-usuario', 'lmora');
    escribir(el, '#alta-correo', 'luis@x.mx');
    const rol = el.querySelector<HTMLSelectElement>('#alta-rol')!;
    rol.value = 'medico';
    rol.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    (el.querySelector('#alta-crear') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(llamadas).toEqual(['crear luis@x.mx medico']);
    expect(el.querySelector('tr[data-correo="luis@x.mx"]')).not.toBeNull();
    expect(el.querySelector('#alta-entrega')!.textContent).toContain('luis@x.mx');
    expect(el.querySelector<HTMLInputElement>('#alta-nombre')!.value).toBe('');
    expect(el.querySelector('#admin-aviso')!.textContent).toContain('médico');
  });

  it('si el servidor rechaza el alta (correo repetido) muestra su mensaje y no entrega contraseña', () => {
    const { fixture, el } = montar(base(), { crear: 'Ya existe una persona con el correo ana@x.mx.' });
    escribir(el, '#alta-nombre', 'Otra Ana');
    escribir(el, '#alta-usuario', 'otra');
    escribir(el, '#alta-correo', 'ana@x.mx');
    fixture.detectChanges();
    (el.querySelector('#alta-crear') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('#admin-error')!.textContent).toContain('Ya existe');
    expect(el.querySelector('#alta-entrega')).toBeNull();
  });

  it('cambiar el rol de una persona lo manda al servidor', () => {
    const { fixture, el, llamadas } = montar(base());
    const sel = el.querySelector<HTMLSelectElement>('tr[data-correo="ana@x.mx"] .ad-rol')!;
    sel.value = 'medico';
    sel.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(llamadas).toEqual(['asignar uid-ana@x.mx medico']);
  });
});
