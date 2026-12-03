import { Injectable, effect, signal } from '@angular/core';

import { AuthService } from '../core/auth.service';
import { Usuario } from '../models/usuario.model';
import { UsuarioService } from './usuario.service';

const STORAGE_KEY = 'vitasync_usuario_activo_id';

/**
 * Cuenta VitaSync con la que se usa el sitio ahora mismo. Con la sesión de correo abierta, una persona = una cuenta:
 * al iniciar sesión se carga SU cuenta y queda activa sola (no hay que elegirla). Si es la primera vez y todavía no
 * tiene ninguna, se le crea una a partir de su correo. Solo si por datos antiguos tuviera varias, el selector de
 * Configuración de Dispositivo sigue permitiendo cambiar entre ellas.
 */
@Injectable({ providedIn: 'root' })
export class UsuarioActivoService {
  readonly usuarios = signal<Usuario[]>([]);
  readonly usuarioActivo = signal<Usuario | null>(null);

  constructor(
    private usuarioService: UsuarioService,
    private auth: AuthService,
  ) {
    // Se recarga cada vez que cambia la sesión: antes la lista se pedía una sola vez al abrir el sitio, todavía sin
    // iniciar sesión, y no se actualizaba al entrar.
    effect(() => {
      const sesion = this.auth.sesion();
      if (!sesion) {
        this.usuarios.set([]);
        this.usuarioActivo.set(null);
        return;
      }
      this.cargar(sesion.correo, true);
    });
  }

  seleccionar(usuario: Usuario): void {
    this.usuarioActivo.set(usuario);
    try {
      localStorage.setItem(STORAGE_KEY, usuario.id);
    } catch {
      // sin almacenamiento: la elección solo vale en esta pestaña
    }
  }

  private cargar(correo: string, crearSiFalta: boolean): void {
    this.usuarioService.listar().subscribe({
      next: (lista) => {
        if (lista.length === 0 && crearSiFalta) {
          this.crearPrimera(correo);
          return;
        }
        this.usuarios.set(lista);
        let guardadoId: string | null = null;
        try {
          guardadoId = localStorage.getItem(STORAGE_KEY);
        } catch {
          // sin almacenamiento
        }
        this.usuarioActivo.set(lista.find((u) => u.id === guardadoId) ?? lista[0] ?? null);
      },
      error: () => {
        this.usuarios.set([]);
        this.usuarioActivo.set(null);
      },
    });
  }

  /** Primera vez con este correo: crea su cuenta VitaSync con el nombre que sale del correo (puede cambiarla después). */
  private crearPrimera(correo: string, intento = 0): void {
    const base = correo.split('@')[0] ?? 'usuario';
    const limpio = base.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 20) || 'usuario';
    const username = intento === 0 ? limpio : `${limpio}${Math.floor(1000 + Math.random() * 9000)}`;
    this.usuarioService.crear({ nombreCompleto: base, username, grupos: [] }).subscribe({
      next: () => this.cargar(correo, false),
      // Usuario repetido (409) u otro rechazo: un segundo intento con un sufijo; si vuelve a fallar se deja la lista vacía.
      error: () => (intento === 0 ? this.crearPrimera(correo, 1) : this.usuarios.set([])),
    });
  }
}
