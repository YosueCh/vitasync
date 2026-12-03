import { Metricas } from '../models/smartwatch.model';

export type EstadoSalud = 'normal' | 'atencion' | 'alerta' | 'sin-datos';

export interface Evaluacion {
  estado: EstadoSalud;
  /** Por qué: lo que el médico debe mirar (vacío si todo está bien). */
  motivos: string[];
}

export interface EstadisticaFC {
  minima: number;
  promedio: number;
  maxima: number;
  /** Estimación de la frecuencia en reposo: el percentil 10 de las lecturas. */
  reposo: number;
  muestras: number;
}

/** Umbrales de la evaluación (adulto en reposo). Son una ayuda de supervisión, no un diagnóstico. */
export const UMBRALES = {
  fcAlertaAlta: 120,
  fcAtencionAlta: 100,
  fcAtencionBaja: 50,
  fcAlertaBaja: 40,
  bateriaBaja: 15,
  horasSinSincronizar: 24,
} as const;

const HORA_MS = 3_600_000;

/** Cuántas horas pasaron desde la lectura (null si no hay marca de tiempo válida). */
export function horasDesde(timestamp: string | undefined, ahora: number = Date.now()): number | null {
  const t = timestamp ? Date.parse(timestamp) : NaN;
  return Number.isNaN(t) ? null : Math.max(0, (ahora - t) / HORA_MS);
}

/**
 * Evalúa la última lectura de un paciente con reglas simples. Un dato SIMULADO no dispara alertas (no es una medición): se avisa
 * que no es confiable. Así el médico no se alarma por números inventados ni se tranquiliza por ellos.
 */
export function evaluarSalud(ultima: Metricas | null, ahora: number = Date.now()): Evaluacion {
  if (!ultima) return { estado: 'sin-datos', motivos: ['El reloj aún no ha enviado lecturas.'] };
  const motivos: string[] = [];
  let nivel = 0; // 0 normal, 1 atención, 2 alerta
  const subir = (n: number, texto: string) => {
    nivel = Math.max(nivel, n);
    motivos.push(texto);
  };

  const fc = ultima.frecuenciaCardiaca;
  const fcSimulada = ultima.origenes?.frecuenciaCardiaca === 'simulado';
  if (fcSimulada) {
    motivos.push('La frecuencia cardíaca de esta lectura es simulada (no se midió): no es confiable.');
  } else if (fc > 0) {
    if (fc >= UMBRALES.fcAlertaAlta) subir(2, `Frecuencia cardíaca muy alta: ${fc} lpm.`);
    else if (fc >= UMBRALES.fcAtencionAlta) subir(1, `Frecuencia cardíaca elevada: ${fc} lpm.`);
    else if (fc <= UMBRALES.fcAlertaBaja) subir(2, `Frecuencia cardíaca muy baja: ${fc} lpm.`);
    else if (fc < UMBRALES.fcAtencionBaja) subir(1, `Frecuencia cardíaca baja: ${fc} lpm.`);
  }

  if (ultima.bateria > 0 && ultima.bateria <= UMBRALES.bateriaBaja) {
    subir(1, `Batería del reloj baja (${ultima.bateria} %): puede dejar de enviar datos.`);
  }

  const horas = horasDesde(ultima.timestamp, ahora);
  if (horas !== null && horas >= UMBRALES.horasSinSincronizar) {
    subir(1, `Sin sincronizar hace ${Math.floor(horas)} h: los datos pueden estar desactualizados.`);
  }

  const estado: EstadoSalud = nivel === 2 ? 'alerta' : nivel === 1 ? 'atencion' : 'normal';
  return { estado, motivos };
}

/** Mínima, promedio, máxima y reposo estimado de la frecuencia cardíaca de las lecturas MEDIDAS o estimadas (no las simuladas). */
export function estadisticaFC(historial: Metricas[]): EstadisticaFC | null {
  const valores = historial
    .filter((m) => m.frecuenciaCardiaca > 0 && m.origenes?.frecuenciaCardiaca !== 'simulado')
    .map((m) => m.frecuenciaCardiaca)
    .sort((a, b) => a - b);
  if (valores.length === 0) return null;
  const suma = valores.reduce((a, b) => a + b, 0);
  const idx = Math.min(valores.length - 1, Math.floor(valores.length * 0.1));
  return {
    minima: valores[0],
    maxima: valores[valores.length - 1],
    promedio: Math.round(suma / valores.length),
    reposo: valores[idx],
    muestras: valores.length,
  };
}

/** Puntos «x,y» de un mini gráfico de línea (SVG) de la serie dada, de la más antigua a la más reciente. */
export function puntosLinea(valores: number[], ancho = 120, alto = 32, margen = 3): string {
  if (valores.length === 0) return '';
  if (valores.length === 1) return `${margen},${alto / 2} ${ancho - margen},${alto / 2}`;
  const min = Math.min(...valores);
  const max = Math.max(...valores);
  const rango = max - min || 1;
  return valores
    .map((v, i) => {
      const x = margen + (i * (ancho - 2 * margen)) / (valores.length - 1);
      const y = alto - margen - ((v - min) * (alto - 2 * margen)) / rango;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

/** Texto corto de «hace cuánto» (p. ej. «hace 5 min», «hace 3 h»). */
export function haceCuanto(timestamp: string | undefined, ahora: number = Date.now()): string {
  const h = horasDesde(timestamp, ahora);
  if (h === null) return 'sin datos';
  const min = Math.round(h * 60);
  if (min < 1) return 'ahora mismo';
  if (min < 60) return `hace ${min} min`;
  if (h < 48) return `hace ${Math.floor(h)} h`;
  return `hace ${Math.floor(h / 24)} días`;
}
