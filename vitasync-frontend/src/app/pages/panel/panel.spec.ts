import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { Metricas } from '../../models/smartwatch.model';
import { Usuario } from '../../models/usuario.model';
import { ConsultaService } from '../../services/consulta.service';
import { UsuarioActivoService } from '../../services/usuario-activo.service';
import { Panel } from './panel';

const cuenta = (id: string, nombre: string): Usuario => ({
  id, nombreCompleto: nombre, username: id, grupos: [], habilitado: true, requiereCambioPassword: false,
  fechaCreacion: '2026-11-01T00:00:00Z', ultimoInicioSesion: '2026-12-02T10:00:00Z',
});
const ahora = () => new Date().toISOString();
const lectura = (extra: Partial<Metricas> = {}): Metricas => ({
  pasos: 4200, calorias: 168, sueñoHoras: 7, frecuenciaCardiaca: 72, bateria: 80, timestamp: ahora(),
  distanciaKm: 3.15, nivelActividad: 'ligera', origenes: { frecuenciaCardiaca: 'real', pasos: 'real', distancia: 'estimado', sueno: 'simulado' }, ...extra,
});

function montar(datos: Record<string, Metricas | null>) {
  const todas = [cuenta('medico', 'Doctora Yo'), cuenta('ana', 'Ana'), cuenta('beto', 'Beto'), cuenta('carla', 'Carla')];
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: UsuarioActivoService, useValue: { usuarioActivo: signal(todas[0]) } },
      {
        provide: ConsultaService,
        useValue: {
          pacientes: () => of(todas),
          metricas: (id: string) => of(datos[id] ?? null),
          historial: (id: string) => of(datos[id] ? [datos[id]!, datos[id]!] : []),
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(Panel);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('Panel de pacientes del médico', () => {
  it('lista a los pacientes (sin el propio médico) con los de más atención primero y sus datos del reloj', () => {
    const { fixture, el } = montar({ ana: lectura(), beto: lectura({ frecuenciaCardiaca: 135, origenes: { frecuenciaCardiaca: 'real' } }), carla: null });
    fixture.detectChanges();
    const orden = [...el.querySelectorAll('.pn-ficha')].map((f) => f.getAttribute('data-paciente'));
    expect(orden).toEqual(['beto', 'ana', 'carla']); // alerta, normal, sin datos
    expect(el.querySelector('[data-paciente="medico"]')).toBeNull();
    const beto = el.querySelector('[data-paciente="beto"]')!;
    expect(beto.getAttribute('data-estado')).toBe('alerta');
    expect(beto.textContent).toContain('135');
    expect(beto.textContent).toContain('Frecuencia cardíaca muy alta');
    const ana = el.querySelector('[data-paciente="ana"]')!;
    expect(ana.textContent).toContain('3.15'); // distancia
    expect(ana.textContent).toContain('ligera'); // actividad
    expect(ana.querySelector('.pn-origen--estimado')).not.toBeNull();
    expect(ana.querySelector('.pn-origen--simulado')).not.toBeNull();
    expect(el.querySelector('[data-paciente="carla"]')!.textContent).toContain('todavía no ha sincronizado');
  });

  it('el resumen cuenta pacientes, con datos, que requieren atención y sin datos', () => {
    const { fixture, el } = montar({ ana: lectura(), beto: lectura({ frecuenciaCardiaca: 135 }), carla: null });
    fixture.detectChanges();
    const kpi = (id: string) => el.querySelector(id)!.textContent!.trim();
    expect([kpi('#kpi-total'), kpi('#kpi-datos'), kpi('#kpi-alertas'), kpi('#kpi-sin')]).toEqual(['3', '2', '1', '1']);
  });

  it('el filtro «Requieren atención» deja solo a quienes lo necesitan', () => {
    const { fixture, el } = montar({ ana: lectura(), beto: lectura({ frecuenciaCardiaca: 135 }), carla: null });
    fixture.detectChanges();
    (el.querySelector('#filtro-alertas') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect([...el.querySelectorAll('.pn-ficha')].map((f) => f.getAttribute('data-paciente'))).toEqual(['beto']);
  });

  it('una frecuencia SIMULADA muy alta no genera alerta', () => {
    const { fixture, el } = montar({ ana: lectura({ frecuenciaCardiaca: 150, origenes: { frecuenciaCardiaca: 'simulado' } }) });
    fixture.detectChanges();
    expect(el.querySelector('[data-paciente="ana"]')!.getAttribute('data-estado')).toBe('normal');
  });
});
