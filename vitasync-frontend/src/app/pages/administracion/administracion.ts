import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import Swal from 'sweetalert2';

import { AuthService, Rol } from '../../core/auth.service';
import { NuevaPersona, PersonaAdmin, RolesService } from '../../services/roles.service';

/** Contraseña aleatoria legible (sin caracteres que se confunden), para entregarla a la persona recién dada de alta. */
export function generarClave(longitud = 12, azar: (n: number) => number = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n): string {
  const minusculas = 'abcdefghjkmnpqrstuvwxyz';
  const mayusculas = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const numeros = '23456789';
  const todos = minusculas + mayusculas + numeros;
  const pick = (s: string) => s[azar(s.length)];
  // Al menos una minúscula, una mayúscula y dos números; el resto, al azar.
  const base = [pick(minusculas), pick(mayusculas), pick(numeros), pick(numeros)];
  while (base.length < longitud) base.push(pick(todos));
  // mezclar para que las posiciones no sean predecibles
  for (let i = base.length - 1; i > 0; i--) {
    const j = azar(i + 1);
    [base[i], base[j]] = [base[j], base[i]];
  }
  return base.join('');
}

/**
 * Administración de personas (solo administrador): dar de alta a alguien con correo, contraseña y rol (paciente o médico), ver a todas las
 * personas con su estado, cambiar su rol, bloquear o devolver su acceso y eliminarlas. El administrador no puede tocarse a sí mismo ni a
 * otro administrador (lo impide el servidor, y aquí ni se ofrece el botón).
 */
@Component({
  selector: 'app-administracion',
  imports: [DatePipe],
  templateUrl: './administracion.html',
  styleUrl: './administracion.css',
})
export class Administracion implements OnInit {
  private readonly servicio = inject(RolesService);
  private readonly auth = inject(AuthService);

  readonly personas = signal<PersonaAdmin[]>([]);
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly aviso = signal<string | null>(null);
  readonly trabajando = signal<string | null>(null);
  readonly busqueda = signal('');
  readonly filtroRol = signal<'todos' | Rol>('todos');
  readonly yo = computed(() => this.auth.sesion()?.uid ?? null);

  // formulario de alta
  readonly nombre = signal('');
  readonly usuario = signal('');
  readonly correo = signal('');
  readonly clave = signal(generarClave());
  readonly verClave = signal(false);
  readonly rolNuevo = signal<'paciente' | 'medico'>('paciente');
  readonly creando = signal(false);
  readonly recienCreada = signal<{ correo: string; clave: string } | null>(null);

  readonly resumen = computed(() => {
    const p = this.personas();
    return {
      total: p.length,
      medicos: p.filter((x) => x.rol === 'medico').length,
      pacientes: p.filter((x) => x.rol === 'paciente').length,
      bloqueadas: p.filter((x) => x.deshabilitada).length,
    };
  });

  readonly visibles = computed(() => {
    const t = this.busqueda().trim().toLowerCase();
    const r = this.filtroRol();
    return this.personas()
      .filter((p) => (r === 'todos' ? true : p.rol === r))
      .filter((p) => !t || p.correo.toLowerCase().includes(t) || p.cuentas.some((c) => `${c.nombreCompleto} ${c.username}`.toLowerCase().includes(t)))
      .sort((a, b) => a.correo.localeCompare(b.correo));
  });

  /** Lo que falta para poder crear (vacío = se puede). */
  readonly falta = computed(() => {
    if (this.nombre().trim().length < 2) return 'Escribe el nombre completo.';
    if (!/^[a-z0-9._-]{3,30}$/i.test(this.usuario().trim())) return 'El usuario lleva de 3 a 30 letras, números, punto, guion o guion bajo.';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(this.correo().trim())) return 'Escribe un correo válido.';
    if (this.clave().length < 8) return 'La contraseña debe tener al menos 8 caracteres.';
    return '';
  });

  ngOnInit(): void {
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.servicio.usuarios().subscribe({
      next: (lista) => {
        this.personas.set(lista);
        this.cargando.set(false);
        this.error.set(null);
      },
      error: (e) => {
        this.cargando.set(false);
        this.error.set(e?.status === 403 ? 'Esta sección es solo para el administrador.' : 'No se pudo cargar la lista de personas.');
      },
    });
  }

  escribir(campo: 'nombre' | 'usuario' | 'correo' | 'clave' | 'busqueda', e: Event): void {
    const v = (e.target as HTMLInputElement).value;
    this[campo].set(v);
    this.error.set(null);
  }

  nuevaClave(): void {
    this.clave.set(generarClave());
    this.verClave.set(true);
  }

  alternarClave(): void {
    this.verClave.update((v) => !v);
  }

  elegirRolNuevo(e: Event): void {
    this.rolNuevo.set((e.target as HTMLSelectElement).value as 'paciente' | 'medico');
  }

  filtrar(r: 'todos' | Rol): void {
    this.filtroRol.set(r);
  }

  crear(evento?: Event): void {
    evento?.preventDefault();
    if (this.falta() || this.creando()) {
      this.error.set(this.falta() || null);
      return;
    }
    const datos: NuevaPersona = {
      correo: this.correo().trim(),
      clave: this.clave(),
      rol: this.rolNuevo(),
      nombreCompleto: this.nombre().trim(),
      username: this.usuario().trim(),
    };
    this.creando.set(true);
    this.error.set(null);
    this.servicio.crear(datos).subscribe({
      next: (p) => {
        this.creando.set(false);
        this.recienCreada.set({ correo: p.correo, clave: datos.clave });
        this.aviso.set(`Listo: ${p.correo} ya puede iniciar sesión como ${p.rol === 'medico' ? 'médico' : 'paciente'}.`);
        this.nombre.set('');
        this.usuario.set('');
        this.correo.set('');
        this.clave.set(generarClave());
        this.verClave.set(false);
        this.cargar();
      },
      error: (e) => {
        this.creando.set(false);
        this.error.set(e?.error?.error ?? 'No se pudo crear a la persona.');
      },
    });
  }

  cambiarRol(p: PersonaAdmin, e: Event): void {
    const rol = (e.target as HTMLSelectElement).value as Rol;
    if (rol === p.rol) return;
    this.trabajando.set(p.uid);
    this.servicio.asignar([{ uid: p.uid, rol }]).subscribe({
      next: () => {
        this.trabajando.set(null);
        this.aviso.set(`${p.correo} ahora es ${rol === 'medico' ? 'médico' : 'paciente'}. Lo verá al volver a iniciar sesión.`);
        this.cargar();
      },
      error: (er) => {
        this.trabajando.set(null);
        this.error.set(er?.error?.error ?? 'No se pudo cambiar el rol.');
        this.cargar();
      },
    });
  }

  async alternarAcceso(p: PersonaAdmin): Promise<void> {
    const bloquear = !p.deshabilitada;
    if (bloquear) {
      const r = await Swal.fire({
        title: '¿Bloquear el acceso?',
        text: `${p.correo} dejará de poder iniciar sesión y se cerrarán sus sesiones abiertas. Sus datos se conservan.`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Bloquear',
        cancelButtonText: 'Cancelar',
      });
      if (!r.isConfirmed) return;
    }
    this.trabajando.set(p.uid);
    this.servicio.acceso(p.uid, !bloquear).subscribe({
      next: () => {
        this.trabajando.set(null);
        this.aviso.set(bloquear ? `Acceso de ${p.correo} bloqueado.` : `Acceso de ${p.correo} devuelto.`);
        this.cargar();
      },
      error: (er) => {
        this.trabajando.set(null);
        this.error.set(er?.error?.error ?? 'No se pudo cambiar el acceso.');
      },
    });
  }

  async eliminar(p: PersonaAdmin): Promise<void> {
    const r = await Swal.fire({
      title: '¿Eliminar a esta persona?',
      html: `Se borrarán <b>${p.correo}</b>, sus cuentas, lecturas del reloj y chats. <b>No se puede deshacer.</b>`,
      icon: 'error',
      showCancelButton: true,
      confirmButtonText: 'Eliminar',
      cancelButtonText: 'Cancelar',
    });
    if (!r.isConfirmed) return;
    this.trabajando.set(p.uid);
    this.servicio.eliminar(p.uid).subscribe({
      next: () => {
        this.trabajando.set(null);
        this.aviso.set(`${p.correo} fue eliminada.`);
        this.cargar();
      },
      error: (er) => {
        this.trabajando.set(null);
        this.error.set(er?.error?.error ?? 'No se pudo eliminar a la persona.');
      },
    });
  }

  etiquetaRol(r: Rol): string {
    return { admin: 'Administrador', medico: 'Médico', paciente: 'Paciente' }[r];
  }

  copiar(texto: string): void {
    void navigator.clipboard?.writeText(texto);
    this.aviso.set('Copiado al portapapeles.');
  }
}
