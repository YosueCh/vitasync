import { Component, OnDestroy, OnInit, computed, effect, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute } from '@angular/router';

import { AuthService } from '../../core/auth.service';
import { estadisticaFC, evaluarSalud, haceCuanto, puntosLinea } from '../../core/salud';
import { Metricas } from '../../models/smartwatch.model';
import { Usuario } from '../../models/usuario.model';
import { ConsultaService, Emisor, MensajeChat } from '../../services/consulta.service';
import { UsuarioActivoService } from '../../services/usuario-activo.service';

/**
 * Consulta médico-paciente en la web.
 *  · Médico: elige a un paciente de la lista, ve su resumen de salud (lo que mide su reloj) y chatea con él.
 *  · Paciente: ve su propio resumen y chatea con su médico.
 * Se actualiza sola (el chat cada 2 s, la salud cada 5 s), igual que la app móvil.
 */
@Component({
  selector: 'app-consulta',
  imports: [DatePipe],
  templateUrl: './consulta.html',
  styleUrl: './consulta.css',
})
export class Consulta implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly consulta = inject(ConsultaService);
  private readonly activo = inject(UsuarioActivoService);
  private readonly ruta = inject(ActivatedRoute);

  readonly rol = this.auth.rol;
  readonly esMedico = computed(() => this.rol() === 'medico' || this.rol() === 'admin');

  private readonly cuentas = signal<Usuario[]>([]);
  /** Las cuentas habilitadas menos la propia del médico (atiende a los demás); se recalcula cuando llega su cuenta. */
  readonly pacientes = computed(() => {
    const propia = this.activo.usuarioActivo()?.id;
    return this.cuentas().filter((u) => u.id !== propia && u.habilitado);
  });
  readonly seleccionado = signal<Usuario | null>(null);
  readonly metricas = signal<Metricas | null>(null);
  readonly historial = signal<Metricas[]>([]);
  readonly mensajes = signal<MensajeChat[]>([]);
  readonly cerrado = signal(false);
  readonly texto = signal('');
  readonly error = signal<string | null>(null);
  readonly enviando = signal(false);
  readonly cargandoPacientes = signal(false);

  /** Estado y estadísticas calculados con las últimas lecturas (el panel del médico usa las mismas reglas). */
  readonly evaluacion = computed(() => evaluarSalud(this.metricas()));
  readonly estadistica = computed(() => estadisticaFC(this.historial()));
  readonly serieFC = computed(() =>
    puntosLinea(
      this.historial().filter((m) => m.frecuenciaCardiaca > 0).map((m) => m.frecuenciaCardiaca).reverse(),
      240,
      56,
    ),
  );

  hace(timestamp: string | undefined): string {
    return haceCuanto(timestamp);
  }

  private ultimoId = 0;
  private temporizadores: ReturnType<typeof setInterval>[] = [];

  constructor() {
    // El paciente siempre ve SU cuenta; en cuanto el servicio la carga, queda seleccionada.
    effect(() => {
      if (this.esMedico()) return;
      const propia = this.activo.usuarioActivo();
      if (propia && this.seleccionado()?.id !== propia.id) this.elegir(propia);
    });
  }

  ngOnInit(): void {
    if (this.esMedico()) {
      this.cargandoPacientes.set(true);
      this.consulta.pacientes().subscribe({
        next: (lista) => {
          this.cuentas.set(lista);
          this.cargandoPacientes.set(false);
          // Si se llegó desde el panel («Ver detalle y chat»), ese paciente ya queda elegido.
          const pedido = this.ruta.snapshot.queryParamMap.get('paciente');
          const elegido = pedido ? this.pacientes().find((u) => u.id === pedido) : undefined;
          if (elegido) this.elegir(elegido);
        },
        error: () => {
          this.error.set('No se pudo cargar la lista de pacientes.');
          this.cargandoPacientes.set(false);
        },
      });
    }
    this.temporizadores.push(setInterval(() => this.refrescarMensajes(), 2000));
    this.temporizadores.push(setInterval(() => this.refrescarSalud(), 5000));
  }

  ngOnDestroy(): void {
    this.temporizadores.forEach(clearInterval);
  }

  elegir(paciente: Usuario): void {
    this.seleccionado.set(paciente);
    this.mensajes.set([]);
    this.ultimoId = 0;
    this.cerrado.set(false);
    this.metricas.set(null);
    this.historial.set([]);
    this.error.set(null);
    this.refrescarMensajes();
    this.refrescarSalud();
  }

  escribir(evento: Event): void {
    this.texto.set((evento.target as HTMLInputElement).value);
  }

  enviar(evento?: Event): void {
    evento?.preventDefault();
    const p = this.seleccionado();
    const texto = this.texto().trim();
    if (!p || !texto || this.enviando()) return;
    const emisor: Emisor = this.esMedico() ? 'MEDICO' : 'PACIENTE';
    this.enviando.set(true);
    this.consulta.enviar(p.id, emisor, texto).subscribe({
      next: () => {
        this.texto.set('');
        this.enviando.set(false);
        this.error.set(null);
        this.refrescarMensajes();
      },
      error: (e) => {
        this.enviando.set(false);
        this.error.set(e?.error?.error ?? 'No se pudo enviar el mensaje.');
      },
    });
  }

  reabrir(): void {
    const p = this.seleccionado();
    if (!p) return;
    this.consulta.abrir(p.id).subscribe({
      next: () => {
        this.cerrado.set(false);
        this.error.set(null);
        this.refrescarMensajes();
      },
      error: (e) => this.error.set(e?.error?.error ?? 'No se pudo reabrir el chat.'),
    });
  }

  private refrescarMensajes(): void {
    const p = this.seleccionado();
    if (!p) return;
    this.consulta.mensajes(p.id, this.ultimoId).subscribe({
      next: (c) => {
        if (this.seleccionado()?.id !== p.id) return; // se cambió de paciente mientras llegaba la respuesta
        this.cerrado.set(c.cerrado);
        if (c.mensajes.length) {
          this.mensajes.update((m) => [...m, ...c.mensajes.filter((n) => !m.some((x) => x.id === n.id))]);
          this.ultimoId = Math.max(this.ultimoId, ...c.mensajes.map((n) => n.id));
        }
      },
      error: () => undefined, // el siguiente sondeo lo reintenta
    });
  }

  private refrescarSalud(): void {
    const p = this.seleccionado();
    if (!p) return;
    this.consulta.metricas(p.id).subscribe({
      next: (m) => this.seleccionado()?.id === p.id && this.metricas.set(m),
      error: () => undefined,
    });
    this.consulta.historial(p.id, 30).subscribe({
      next: (h) => this.seleccionado()?.id === p.id && this.historial.set(h),
      error: () => undefined,
    });
  }
}
