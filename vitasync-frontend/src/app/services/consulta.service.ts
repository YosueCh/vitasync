import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';

import { AUTH_CONFIG } from '../core/auth.config';
import { Metricas } from '../models/smartwatch.model';
import { Usuario } from '../models/usuario.model';

export type Emisor = 'MEDICO' | 'PACIENTE';

export interface MensajeChat {
  id: number;
  emisor: Emisor;
  texto: string;
  hora: string;
}

export interface Conversacion {
  cerrado: boolean;
  mensajes: MensajeChat[];
}

/**
 * Consulta médico-paciente en el sitio web: lista de pacientes, resumen de salud (solo lectura) y chat. Es lo mismo que hace la
 * app móvil; el backend decide quién puede qué (el médico atiende cualquier paciente; el paciente solo su propia conversación).
 */
@Injectable({ providedIn: 'root' })
export class ConsultaService {
  private readonly http = inject(HttpClient);
  private readonly api = AUTH_CONFIG.api;

  /** Las cuentas de los PACIENTES (no las del médico, del administrador ni de otros médicos): solo las sirve a médico y administrador. */
  pacientes(): Observable<Usuario[]> {
    return this.http.get<Usuario[]>(`${this.api}/usuarios/pacientes`);
  }

  /** Última lectura del reloj del paciente, o null si aún no hay ninguna (204). */
  metricas(cuentaId: string): Observable<Metricas | null> {
    return this.http
      .get<Metricas>(`${this.api}/smartwatch/metrics?usuarioId=${encodeURIComponent(cuentaId)}`, { observe: 'response' })
      .pipe(map((r) => (r.status === 200 ? r.body : null)));
  }

  historial(cuentaId: string, limite = 6): Observable<Metricas[]> {
    return this.http.get<Metricas[]>(`${this.api}/smartwatch/historial?usuarioId=${encodeURIComponent(cuentaId)}&limite=${limite}`);
  }

  mensajes(pacienteId: string, desde: number): Observable<Conversacion> {
    return this.http.get<Conversacion>(`${this.api}/chat/${encodeURIComponent(pacienteId)}/mensajes?desde=${desde}`);
  }

  /** Reabre una conversación cerrada (al cerrarla se borra el historial). */
  abrir(pacienteId: string): Observable<unknown> {
    return this.http.post(`${this.api}/chat/${encodeURIComponent(pacienteId)}/abrir`, {});
  }

  /** El identificador de cliente evita duplicar el mensaje si la petición se reintenta. */
  enviar(pacienteId: string, emisor: Emisor, texto: string): Observable<MensajeChat> {
    const idCliente = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
    return this.http.post<MensajeChat>(`${this.api}/chat/${encodeURIComponent(pacienteId)}/mensajes`, { emisor, texto, idCliente });
  }
}
