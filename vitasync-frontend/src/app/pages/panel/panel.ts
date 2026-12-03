import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, of } from 'rxjs';

import { Evaluacion, EstadoSalud, evaluarSalud, haceCuanto, puntosLinea } from '../../core/salud';
import { Metricas, Origen } from '../../models/smartwatch.model';
import { Usuario } from '../../models/usuario.model';
import { ConsultaService } from '../../services/consulta.service';
import { UsuarioActivoService } from '../../services/usuario-activo.service';

export interface Ficha {
  cuenta: Usuario;
  ultima: Metricas | null;
  evaluacion: Evaluacion;
  /** Puntos del mini gráfico de la frecuencia cardíaca (de la lectura más antigua a la más reciente). */
  serieFC: string;
  lecturas: number;
}

export type Filtro = 'todos' | 'alertas' | 'sin-datos';

const ORDEN: Record<EstadoSalud, number> = { alerta: 0, atencion: 1, normal: 2, 'sin-datos': 3 };

/**
 * Panel del médico: todos sus pacientes de un vistazo. Cada tarjeta junta los datos de la persona (cuenta, alta, último acceso) con lo
 * que mandó su reloj (frecuencia cardíaca, pasos, calorías, distancia, sueño, actividad y batería), un estado calculado con reglas
 * simples y el mini gráfico de su frecuencia cardíaca. Los pacientes que más atención necesitan salen primero.
 */
@Component({
  selector: 'app-panel',
  imports: [DatePipe, RouterLink],
  templateUrl: './panel.html',
  styleUrl: './panel.css',
})
export class Panel implements OnInit, OnDestroy {
  private readonly consulta = inject(ConsultaService);
  private readonly activo = inject(UsuarioActivoService);

  private readonly cuentas = signal<Usuario[]>([]);
  private readonly datos = signal<Record<string, { ultima: Metricas | null; historial: Metricas[] }>>({});
  readonly filtro = signal<Filtro>('todos');
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly actualizado = signal<number | null>(null);

  /** Las cuentas habilitadas menos la propia del médico, con su evaluación; las más graves primero. */
  readonly fichas = computed<Ficha[]>(() => {
    const propia = this.activo.usuarioActivo()?.id;
    return this.cuentas()
      .filter((u) => u.id !== propia && u.habilitado)
      .map((cuenta) => {
        const d = this.datos()[cuenta.id];
        const ultima = d?.ultima ?? null;
        const serie = (d?.historial ?? []).filter((m) => m.frecuenciaCardiaca > 0).map((m) => m.frecuenciaCardiaca).reverse();
        return { cuenta, ultima, evaluacion: evaluarSalud(ultima), serieFC: puntosLinea(serie), lecturas: d?.historial.length ?? 0 };
      })
      .sort((a, b) => ORDEN[a.evaluacion.estado] - ORDEN[b.evaluacion.estado] || a.cuenta.nombreCompleto.localeCompare(b.cuenta.nombreCompleto));
  });

  readonly visibles = computed(() => {
    const f = this.filtro();
    return this.fichas().filter((x) =>
      f === 'todos' ? true : f === 'alertas' ? x.evaluacion.estado === 'alerta' || x.evaluacion.estado === 'atencion' : x.evaluacion.estado === 'sin-datos',
    );
  });

  readonly resumen = computed(() => {
    const f = this.fichas();
    const cuenta = (e: EstadoSalud) => f.filter((x) => x.evaluacion.estado === e).length;
    return { total: f.length, conDatos: f.length - cuenta('sin-datos'), alertas: cuenta('alerta'), atencion: cuenta('atencion'), sinDatos: cuenta('sin-datos') };
  });

  private temporizador?: ReturnType<typeof setInterval>;

  ngOnInit(): void {
    this.cargar(true);
    this.temporizador = setInterval(() => this.cargar(false), 20_000);
  }

  ngOnDestroy(): void {
    clearInterval(this.temporizador);
  }

  cambiarFiltro(f: Filtro): void {
    this.filtro.set(f);
  }

  actualizar(): void {
    this.cargar(true);
  }

  private cargar(mostrarCarga: boolean): void {
    if (mostrarCarga) this.cargando.set(true);
    this.consulta.pacientes().subscribe({
      next: (lista) => {
        this.error.set(null);
        const propia = this.activo.usuarioActivo()?.id;
        const ids = lista.filter((u) => u.id !== propia && u.habilitado).map((u) => u.id);
        if (ids.length === 0) {
          this.cuentas.set(lista);
          this.cargando.set(false);
          this.actualizado.set(Date.now());
          return;
        }
        forkJoin(
          ids.map((id) =>
            forkJoin({
              ultima: this.consulta.metricas(id).pipe(catchError(() => of(null))),
              historial: this.consulta.historial(id, 20).pipe(catchError(() => of([] as Metricas[]))),
            }),
          ),
        ).subscribe((r) => {
          // Las tarjetas se muestran con sus lecturas ya cargadas (si no, aparecerían un momento como «Sin datos»).
          this.cuentas.set(lista);
          this.datos.set(Object.fromEntries(ids.map((id, i) => [id, r[i]])));
          this.cargando.set(false);
          this.actualizado.set(Date.now());
        });
      },
      error: () => {
        this.cargando.set(false);
        this.error.set('No se pudo cargar la lista de pacientes.');
      },
    });
  }

  hace(m: Metricas | null): string {
    return haceCuanto(m?.timestamp);
  }

  inicial(u: Usuario): string {
    return (u.nombreCompleto.trim()[0] ?? '?').toUpperCase();
  }

  origen(m: Metricas, campo: keyof NonNullable<Metricas['origenes']>): Origen | undefined {
    return m.origenes?.[campo];
  }

  etiquetaEstado(e: EstadoSalud): string {
    return { normal: 'Normal', atencion: 'Atención', alerta: 'Alerta', 'sin-datos': 'Sin datos' }[e];
  }
}
