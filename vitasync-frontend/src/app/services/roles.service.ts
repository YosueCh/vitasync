import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

import { AUTH_CONFIG } from '../core/auth.config';
import { Rol } from '../core/auth.service';

export interface Persona {
  uid: string;
  correo: string;
  rol: Rol;
}

export interface CuentaResumen {
  id: string;
  nombreCompleto: string;
  username: string;
}

/** Una persona tal como la ve el administrador: su acceso, su rol y sus cuentas VitaSync. */
export interface PersonaAdmin extends Persona {
  deshabilitada: boolean;
  creadaMs: number | null;
  ultimoAccesoMs: number | null;
  cuentas: CuentaResumen[];
}

export interface NuevaPersona {
  correo: string;
  clave: string;
  rol: Exclude<Rol, 'admin'>;
  nombreCompleto: string;
  username: string;
}

/** Administración de personas y roles, solo para el administrador (el backend responde 403 a los demás). */
@Injectable({ providedIn: 'root' })
export class RolesService {
  private readonly http = inject(HttpClient);
  private readonly api = `${AUTH_CONFIG.api}/admin`;

  personas(): Observable<Persona[]> {
    return this.http.get<Persona[]>(`${this.api}/personas`);
  }

  asignar(cambios: { uid: string; rol: Rol }[]): Observable<unknown> {
    return this.http.put(`${this.api}/roles`, { cambios });
  }

  /** Cada persona con su estado y sus cuentas. */
  usuarios(): Observable<PersonaAdmin[]> {
    return this.http.get<PersonaAdmin[]>(`${this.api}/usuarios`);
  }

  crear(datos: NuevaPersona): Observable<PersonaAdmin> {
    return this.http.post<PersonaAdmin>(`${this.api}/usuarios`, datos);
  }

  acceso(uid: string, habilitada: boolean): Observable<unknown> {
    return this.http.patch(`${this.api}/usuarios/${encodeURIComponent(uid)}/acceso`, { habilitada });
  }

  eliminar(uid: string): Observable<unknown> {
    return this.http.delete(`${this.api}/usuarios/${encodeURIComponent(uid)}`);
  }
}
