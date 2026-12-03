package com.vitasync.backend.smartwatch.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * Datos que el smartwatch envía al sistema.
 *
 * <p>Los tres últimos campos son opcionales (un reloj de una versión anterior no los manda y todo sigue funcionando):
 * <ul>
 *   <li>{@code distanciaKm}: distancia recorrida en el día (estimada a partir de los pasos).</li>
 *   <li>{@code nivelActividad}: «reposo», «ligera», «moderada» o «intensa», según el movimiento que mide el acelerómetro.</li>
 *   <li>{@code origenes}: de dónde salió cada dato («real» = sensor, «estimado» = calculado, «simulado» = de ejemplo), para que
 *       el médico sepa en qué dato puede confiar. Claves: frecuenciaCardiaca, pasos, calorias, sueno, bateria, distancia, actividad.</li>
 * </ul>
 * Lo que llega se valida al construir el objeto: un valor fuera de lo permitido se descarta (queda null), no se guarda.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record MetricasDTO(
        int pasos,
        int calorias,
        double sueñoHoras,
        int frecuenciaCardiaca,
        int bateria,
        Instant timestamp,
        Double distanciaKm,
        String nivelActividad,
        Map<String, String> origenes) {

    public static final Set<String> NIVELES = Set.of("reposo", "ligera", "moderada", "intensa");
    public static final Set<String> ORIGENES_VALIDOS = Set.of("real", "estimado", "simulado");
    public static final Set<String> CAMPOS_CON_ORIGEN =
            Set.of("frecuenciaCardiaca", "pasos", "calorias", "sueno", "bateria", "distancia", "actividad");
    static final double DISTANCIA_MAXIMA_KM = 200.0;

    public MetricasDTO {
        if (distanciaKm != null && (distanciaKm.isNaN() || distanciaKm < 0 || distanciaKm > DISTANCIA_MAXIMA_KM)) distanciaKm = null;
        if (nivelActividad != null && !NIVELES.contains(nivelActividad)) nivelActividad = null;
        origenes = origenesValidos(origenes);
    }

    /** Lectura sin los datos opcionales (relojes de una versión anterior y las lecturas simuladas del servidor). */
    public MetricasDTO(int pasos, int calorias, double sueñoHoras, int frecuenciaCardiaca, int bateria, Instant timestamp) {
        this(pasos, calorias, sueñoHoras, frecuenciaCardiaca, bateria, timestamp, null, null, null);
    }

    private static Map<String, String> origenesValidos(Map<String, String> crudo) {
        if (crudo == null || crudo.isEmpty()) return null;
        Map<String, String> limpio = new LinkedHashMap<>();
        for (Map.Entry<String, String> e : crudo.entrySet()) {
            if (CAMPOS_CON_ORIGEN.contains(e.getKey()) && ORIGENES_VALIDOS.contains(e.getValue())) limpio.put(e.getKey(), e.getValue());
        }
        return limpio.isEmpty() ? null : Map.copyOf(limpio);
    }
}
