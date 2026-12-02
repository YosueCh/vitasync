package com.vitasync.backend.smartwatch.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Códigos de emparejamiento: formato, un solo uso, vigencia, anulación y límite de intentos (reloj simulado). */
class EmparejamientoServiceTest {

    private AtomicLong ahora;
    private EmparejamientoService s;

    @BeforeEach
    void preparar() {
        ahora = new AtomicLong(1_000_000L);
        s = new EmparejamientoService(ahora::get);
    }

    private void adelantarSeg(long seg) {
        ahora.addAndGet(seg * 1000);
    }

    @Test
    void generar_dacodigoDeSeisDigitos_yVigenciaDeCincoMinutos() {
        var e = s.generar("cuenta-1");
        assertThat(e.codigo()).matches("\\d{6}");
        assertThat(e.venceEnSeg()).isEqualTo(300);
    }

    @Test
    void canjear_devuelveLaCuenta_yElCodigoSeGasta() {
        String c = s.generar("cuenta-1").codigo();
        assertThat(s.canjear(c, "10.0.0.5")).isEqualTo("cuenta-1");
        assertThatThrownBy(() -> s.canjear(c, "10.0.0.5")).isInstanceOf(EmparejamientoService.CodigoInvalidoException.class);
    }

    @Test
    void canjear_aceptaEspaciosAlrededor() {
        String c = s.generar("cuenta-1").codigo();
        assertThat(s.canjear("  " + c + " ", "o")).isEqualTo("cuenta-1");
    }

    @Test
    void elCodigoVenceALos300Segundos_justoAntesAunSirve() {
        String c = s.generar("cuenta-1").codigo();
        adelantarSeg(299);
        assertThat(s.canjear(c, "o")).isEqualTo("cuenta-1");
        String d = s.generar("cuenta-2").codigo();
        adelantarSeg(300);
        assertThatThrownBy(() -> s.canjear(d, "o")).isInstanceOf(EmparejamientoService.CodigoInvalidoException.class);
    }

    @Test
    void pedirOtroCodigo_anulaElAnteriorDeLaMismaCuenta_peroNoElDeOtras() {
        String viejo = s.generar("cuenta-1").codigo();
        String otra = s.generar("cuenta-2").codigo();
        String nuevo = s.generar("cuenta-1").codigo();

        assertThatThrownBy(() -> s.canjear(viejo, "o")).isInstanceOf(EmparejamientoService.CodigoInvalidoException.class);
        assertThat(s.canjear(nuevo, "o")).isEqualTo("cuenta-1");
        assertThat(s.canjear(otra, "o")).isEqualTo("cuenta-2");
    }

    @Test
    void formatosInvalidos_seRechazanConElMismoMensaje() {
        String mensaje = null;
        for (String malo : new String[]{null, "", "12345", "1234567", "abcdef", "12 456", "12345a"}) {
            var e = org.junit.jupiter.api.Assertions.assertThrows(EmparejamientoService.CodigoInvalidoException.class, () -> s.canjear(malo, "o" + malo));
            if (mensaje == null) mensaje = e.getMessage();
            assertThat(e.getMessage()).as("no se revela por qué falló").isEqualTo(mensaje);
        }
    }

    @Test
    void generar_sinCuenta_seRechaza() {
        assertThatThrownBy(() -> s.generar(null)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> s.generar("  ")).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void cincoFallosDeUnOrigen_lobloquean_peroNoAOtroOrigen() {
        String c = s.generar("cuenta-1").codigo();
        for (int i = 0; i < EmparejamientoService.MAX_FALLOS_POR_ORIGEN; i++) {
            assertThatThrownBy(() -> s.canjear("000000", "atacante")).isInstanceOf(EmparejamientoService.CodigoInvalidoException.class);
        }
        assertThatThrownBy(() -> s.canjear(c, "atacante")).as("ni siquiera el código bueno")
                .isInstanceOf(EmparejamientoService.DemasiadosIntentosException.class);
        assertThat(s.canjear(c, "el-reloj")).as("otro origen no se ve afectado").isEqualTo("cuenta-1");
    }

    @Test
    void elBloqueoPorOrigenSeLevantaPasadaLaVentana() {
        String c = s.generar("cuenta-1").codigo();
        for (int i = 0; i < 5; i++) {
            assertThatThrownBy(() -> s.canjear("000000", "atacante")).isInstanceOf(EmparejamientoService.CodigoInvalidoException.class);
        }
        adelantarSeg(301);
        String nuevo = s.generar("cuenta-1").codigo();
        assertThat(s.canjear(nuevo, "atacante")).isEqualTo("cuenta-1");
        assertThat(c).isNotNull();
    }

    @Test
    void treintaFallosDeMuchosOrigenes_bloqueanATodos() {
        String c = s.generar("cuenta-1").codigo();
        for (int i = 0; i < EmparejamientoService.MAX_FALLOS_GLOBALES; i++) {
            int n = i;
            assertThatThrownBy(() -> s.canjear("000000", "ip-" + n)).isInstanceOf(EmparejamientoService.CodigoInvalidoException.class);
        }
        assertThatThrownBy(() -> s.canjear(c, "una-ip-nueva")).isInstanceOf(EmparejamientoService.DemasiadosIntentosException.class);
    }

    @Test
    void losCodigosVigentesSonUnicos() {
        Set<String> vistos = new HashSet<>();
        for (int i = 0; i < 300; i++) vistos.add(s.generar("cuenta-" + i).codigo());
        assertThat(vistos).hasSize(300);
    }
}
