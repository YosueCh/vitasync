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

/** Asignación de roles, solo para el administrador (el backend responde 403 a los demás). */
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
}
