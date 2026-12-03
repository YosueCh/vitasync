package com.vitasync.backend.smartwatch.dto;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** Los datos nuevos del reloj (distancia, nivel de actividad y origen de cada dato): opcionales y validados. */
class MetricasDTOTest {

    private final ObjectMapper json = new ObjectMapper().registerModule(new JavaTimeModule());
    private static final Instant T = Instant.parse("2026-12-03T10:00:00Z");

    @Test
    void unRelojAntiguoSinLosCamposNuevosSigueFuncionando() throws Exception {
        MetricasDTO m = json.readValue(
                "{\"pasos\":10,\"calorias\":1,\"sueñoHoras\":7.0,\"frecuenciaCardiaca\":70,\"bateria\":80,\"timestamp\":\"2026-12-03T10:00:00Z\"}",
                MetricasDTO.class);
        assertThat(m.pasos()).isEqualTo(10);
        assertThat(m.distanciaKm()).isNull();
        assertThat(m.nivelActividad()).isNull();
        assertThat(m.origenes()).isNull();
        assertThat(json.writeValueAsString(m)).doesNotContain("distanciaKm").doesNotContain("nivelActividad").doesNotContain("origenes");
    }

    @Test
    void losCamposNuevosValidosSeConservan() throws Exception {
        MetricasDTO m = json.readValue(
                "{\"pasos\":10,\"calorias\":1,\"sueñoHoras\":7.0,\"frecuenciaCardiaca\":70,\"bateria\":80,\"timestamp\":\"2026-12-03T10:00:00Z\","
                        + "\"distanciaKm\":1.25,\"nivelActividad\":\"ligera\",\"origenes\":{\"frecuenciaCardiaca\":\"real\",\"sueno\":\"simulado\"}}",
                MetricasDTO.class);
        assertThat(m.distanciaKm()).isEqualTo(1.25);
        assertThat(m.nivelActividad()).isEqualTo("ligera");
        assertThat(m.origenes()).containsEntry("frecuenciaCardiaca", "real").containsEntry("sueno", "simulado");
    }

    @Test
    void valoresFueraDeLoPermitidoSeDescartanSinRechazarLaLectura() {
        MetricasDTO m = new MetricasDTO(1, 1, 7, 70, 80, T, -3.0, "hiperactivo", Map.of("pasos", "inventado", "otraCosa", "real"));
        assertThat(m.distanciaKm()).isNull();
        assertThat(m.nivelActividad()).isNull();
        assertThat(m.origenes()).isNull();
        assertThat(new MetricasDTO(1, 1, 7, 70, 80, T, 9999.0, null, null).distanciaKm()).isNull();
        assertThat(new MetricasDTO(1, 1, 7, 70, 80, T, Double.NaN, null, null).distanciaKm()).isNull();
    }

    @Test
    void soloSeConservanLasEntradasValidasDeOrigenes() {
        MetricasDTO m = new MetricasDTO(1, 1, 7, 70, 80, T, null, null, Map.of("pasos", "real", "calorias", "mal", "x", "real"));
        assertThat(m.origenes()).containsOnlyKeys("pasos").containsEntry("pasos", "real");
    }

    @Test
    void elConstructorViejoDeSeisCamposSigueExistiendo() {
        MetricasDTO m = new MetricasDTO(1, 2, 7.5, 70, 80, T);
        assertThat(m.distanciaKm()).isNull();
        assertThat(m.timestamp()).isEqualTo(T);
    }
}
