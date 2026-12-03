import { Component, OnInit, computed, inject, signal } from '@angular/core';

import { Rol } from '../../core/auth.service';
import { Persona, RolesService } from '../../services/roles.service';

/** Asignación de roles (solo administrador): quién es paciente y quién es médico. El administrador no cambia su propio rol. */
@Component({
  selector: 'app-roles',
  templateUrl: './roles.html',
  styleUrl: './roles.css',
})
export class Roles implements OnInit {
  private readonly servicio = inject(RolesService);

  readonly personas = signal<Persona[]>([]);
  readonly elegidos = signal<Record<string, Rol>>({});
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly aviso = signal<string | null>(null);
  readonly aplicando = signal(false);

  /** Solo lo que realmente cambió respecto al rol actual. */
  readonly cambios = computed(() =>
    this.personas()
      .filter((p) => p.rol !== 'admin' && this.elegidos()[p.uid] && this.elegidos()[p.uid] !== p.rol)
      .map((p) => ({ uid: p.uid, rol: this.elegidos()[p.uid] })),
  );

  ngOnInit(): void {
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.servicio.personas().subscribe({
      next: (lista) => {
        this.personas.set(lista);
        this.elegidos.set({});
        this.cargando.set(false);
        this.error.set(null);
      },
      error: (e) => {
        this.cargando.set(false);
        this.error.set(e?.status === 403 ? 'No tienes permiso: esta sección es solo para el administrador.' : 'No se pudieron cargar las personas.');
      },
    });
  }

  elegir(uid: string, evento: Event): void {
    const rol = (evento.target as HTMLSelectElement).value as Rol;
    this.elegidos.update((e) => ({ ...e, [uid]: rol }));
    this.aviso.set(null);
  }

  rolMostrado(p: Persona): Rol {
    return this.elegidos()[p.uid] ?? p.rol;
  }

  aplicar(): void {
    const cambios = this.cambios();
    if (!cambios.length || this.aplicando()) return;
    this.aplicando.set(true);
    this.servicio.asignar(cambios).subscribe({
      next: () => {
        this.aplicando.set(false);
        this.aviso.set('Listo. Cada persona verá su rol nuevo al volver a iniciar sesión.');
        this.cargar();
      },
      error: (e) => {
        this.aplicando.set(false);
        this.error.set(e?.error?.error ?? 'No se pudieron aplicar los cambios.');
      },
    });
  }
}
