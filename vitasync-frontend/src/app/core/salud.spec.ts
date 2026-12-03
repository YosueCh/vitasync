import { describe, expect, it } from 'vitest';

import { Metricas } from '../models/smartwatch.model';
import { UMBRALES, estadisticaFC, evaluarSalud, haceCuanto, horasDesde, puntosLinea } from './salud';

const AHORA = Date.parse('2026-12-03T12:00:00Z');
const lectura = (extra: Partial<Metricas> = {}): Metricas => ({
  pasos: 3000, calorias: 120, sueñoHoras: 7, frecuenciaCardiaca: 72, bateria: 80, timestamp: '2026-12-03T11:55:00Z', ...extra,
});

describe('evaluarSalud', () => {
  it('sin lecturas → sin datos', () => {
    expect(evaluarSalud(null, AHORA)).toEqual({ estado: 'sin-datos', motivos: ['El reloj aún no ha enviado lecturas.'] });
  });

  it('una lectura normal y reciente → normal, sin motivos', () => {
    expect(evaluarSalud(lectura(), AHORA)).toEqual({ estado: 'normal', motivos: [] });
  });

  it('frecuencia cardíaca: elevada → atención; muy alta → alerta; baja → atención; muy baja → alerta', () => {
    expect(evaluarSalud(lectura({ frecuenciaCardiaca: UMBRALES.fcAtencionAlta }), AHORA).estado).toBe('atencion');
    expect(evaluarSalud(lectura({ frecuenciaCardiaca: UMBRALES.fcAlertaAlta }), AHORA).estado).toBe('alerta');
    expect(evaluarSalud(lectura({ frecuenciaCardiaca: 45 }), AHORA).estado).toBe('atencion');
    expect(evaluarSalud(lectura({ frecuenciaCardiaca: UMBRALES.fcAlertaBaja }), AHORA).estado).toBe('alerta');
    expect(evaluarSalud(lectura({ frecuenciaCardiaca: 99 }), AHORA).estado).toBe('normal');
    expect(evaluarSalud(lectura({ frecuenciaCardiaca: 50 }), AHORA).estado).toBe('normal');
  });

  it('una frecuencia SIMULADA no dispara alertas y se avisa que no es confiable', () => {
    const r = evaluarSalud(lectura({ frecuenciaCardiaca: 150, origenes: { frecuenciaCardiaca: 'simulado' } }), AHORA);
    expect(r.estado).toBe('normal');
    expect(r.motivos[0]).toContain('simulada');
  });

  it('batería baja y datos viejos → atención, con el motivo de cada uno', () => {
    const r = evaluarSalud(lectura({ bateria: 10, timestamp: '2026-12-01T12:00:00Z' }), AHORA);
    expect(r.estado).toBe('atencion');
    expect(r.motivos.join(' ')).toContain('Batería');
    expect(r.motivos.join(' ')).toContain('Sin sincronizar hace 48 h');
  });

  it('el estado es el más grave de todos los motivos', () => {
    const r = evaluarSalud(lectura({ frecuenciaCardiaca: 130, bateria: 5 }), AHORA);
    expect(r.estado).toBe('alerta');
    expect(r.motivos.length).toBe(2);
  });
});

describe('estadisticaFC', () => {
  it('mínima, promedio, máxima y reposo (percentil 10) de las lecturas', () => {
    const h = [60, 65, 70, 75, 80, 85, 90, 95, 100, 120].map((v) => lectura({ frecuenciaCardiaca: v }));
    expect(estadisticaFC(h)).toEqual({ minima: 60, maxima: 120, promedio: 84, reposo: 65, muestras: 10 });
  });

  it('ignora las lecturas simuladas y las de cero; sin nada válido → null', () => {
    const h = [lectura({ frecuenciaCardiaca: 0 }), lectura({ frecuenciaCardiaca: 150, origenes: { frecuenciaCardiaca: 'simulado' } })];
    expect(estadisticaFC(h)).toBeNull();
    expect(estadisticaFC([])).toBeNull();
    expect(estadisticaFC([...h, lectura({ frecuenciaCardiaca: 70 })])?.muestras).toBe(1);
  });
});

describe('puntosLinea y haceCuanto', () => {
  it('la serie ocupa el alto: el mínimo abajo y el máximo arriba', () => {
    const p = puntosLinea([10, 20, 30], 100, 30, 0).split(' ');
    expect(p).toEqual(['0.0,30.0', '50.0,15.0', '100.0,0.0']);
    expect(puntosLinea([])).toBe('');
    expect(puntosLinea([5]).split(' ').length).toBe(2);
    expect(puntosLinea([7, 7, 7]).split(' ').length).toBe(3); // serie plana: sin dividir entre cero
  });

  it('«hace cuánto» en minutos, horas y días', () => {
    expect(haceCuanto('2026-12-03T11:59:40Z', AHORA)).toBe('ahora mismo');
    expect(haceCuanto('2026-12-03T11:30:00Z', AHORA)).toBe('hace 30 min');
    expect(haceCuanto('2026-12-03T06:00:00Z', AHORA)).toBe('hace 6 h');
    expect(haceCuanto('2026-11-30T12:00:00Z', AHORA)).toBe('hace 3 días');
    expect(haceCuanto(undefined, AHORA)).toBe('sin datos');
    expect(horasDesde('basura', AHORA)).toBeNull();
  });
});
