import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { describe, expect, it, beforeEach } from 'vitest';

import { AuthService, Sesion } from '../core/auth.service';
import { Usuario } from '../models/usuario.model';
import { UsuarioActivoService } from './usuario-activo.service';
import { UsuarioService } from './usuario.service';

const cuenta = (id: string, username: string): Usuario => ({
  id, nombreCompleto: username, username, grupos: [], habilitado: true, requiereCambioPassword: false,
  fechaCreacion: '2026-01-01T00:00:00Z', ultimoInicioSesion: null,
});
const sesion: Sesion = { correo: 'ana.perez@uteq.test', uid: 'u1', token: 't', vence: Date.now() + 3_600_000 };

function preparar(listas: Usuario[][], crearFalla = 0) {
  const sesionSig = signal<Sesion | null>(null);
  const creadas: { nombreCompleto: string; username: string }[] = [];
  let pedidos = 0;
  let fallos = crearFalla;
  TestBed.configureTestingModule({
    providers: [
      { provide: AuthService, useValue: { sesion: sesionSig } },
      {
        provide: UsuarioService,
        useValue: {
          listar: () => of(listas[Math.min(pedidos++, listas.length - 1)]),
          crear: (d: { nombreCompleto: string; username: string }) => {
            if (fallos-- > 0) return throwError(() => new Error('409'));
            creadas.push(d);
            return of(cuenta('nueva', d.username));
          },
        },
      },
    ],
  });
  const servicio = TestBed.inject(UsuarioActivoService);
  return { servicio, sesionSig, creadas };
}

describe('UsuarioActivoService: una persona, una cuenta', () => {
  beforeEach(() => localStorage.clear());

  it('al iniciar sesión carga SU cuenta y queda activa sin elegirla', () => {
    const { servicio, sesionSig } = preparar([[cuenta('c1', 'ana')]]);
    sesionSig.set(sesion);
    TestBed.tick();
    expect(servicio.usuarioActivo()?.id).toBe('c1');
    expect(servicio.usuarios().length).toBe(1);
  });

  it('primera vez (sin cuentas): se crea una a partir del correo y queda activa', () => {
    const { servicio, sesionSig, creadas } = preparar([[], [cuenta('nueva', 'ana.perez')]]);
    sesionSig.set(sesion);
    TestBed.tick();
    expect(creadas).toEqual([{ nombreCompleto: 'ana.perez', username: 'ana.perez', grupos: [] } as never]);
    expect(servicio.usuarioActivo()?.id).toBe('nueva');
  });

  it('si el usuario ya existe (rechazo), reintenta una vez con un sufijo', () => {
    const { servicio, sesionSig, creadas } = preparar([[], [cuenta('nueva', 'x')]], 1);
    sesionSig.set(sesion);
    TestBed.tick();
    expect(creadas.length).toBe(1);
    expect(creadas[0].username).toMatch(/^ana\.perez\d{4}$/);
    expect(servicio.usuarioActivo()).not.toBeNull();
  });

  it('al cerrar la sesión no queda ninguna cuenta activa', () => {
    const { servicio, sesionSig } = preparar([[cuenta('c1', 'ana')]]);
    sesionSig.set(sesion);
    TestBed.tick();
    sesionSig.set(null);
    TestBed.tick();
    expect(servicio.usuarioActivo()).toBeNull();
    expect(servicio.usuarios()).toEqual([]);
  });
});
