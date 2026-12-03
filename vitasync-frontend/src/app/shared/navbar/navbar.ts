import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { Logo } from '../logo/logo';
import { SearchBox } from '../search-box/search-box';

/**
 * Menú de navegación (#5 "Menús" del checklist). Usa RouterLink para
 * que la navegación entre páginas internas (#3) ocurra sin recargar
 * el navegador. Incluye un botón de menú móvil con CSS puro (checkbox
 * oculto), sin dependencias adicionales, y el buscador del sitio
 * (Práctica 3-4).
 */
@Component({
  selector: 'app-navbar',
  imports: [RouterLink, RouterLinkActive, Logo, SearchBox],
  templateUrl: './navbar.html',
  styleUrl: './navbar.css',
})
export class Navbar {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly sesion = this.auth.sesion;
  /** Qué pestañas se muestran según el rol (paciente, médico o administrador); sin sesión, las públicas. */
  readonly rol = this.auth.rol;
  /** A dónde lleva el logo: sin sesión, al inicio del sitio; con sesión, a la página de su rol (el sitio de presentación ya no hace falta). */
  readonly inicio = computed(() => {
    const rol = this.rol();
    return rol === null ? '/' : rol === 'admin' ? '/usuarios' : rol === 'medico' ? '/panel' : '/consulta';
  });

  salir(): void {
    this.auth.cerrarSesion();
    void this.router.navigateByUrl('/');
  }
}
