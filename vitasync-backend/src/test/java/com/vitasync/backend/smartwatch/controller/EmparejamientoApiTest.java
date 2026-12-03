package com.vitasync.backend.smartwatch.controller;

import com.vitasync.backend.blackbox.RepositoriosEnMemoria;
import com.vitasync.backend.seguridad.ControlDeAcceso;
import com.vitasync.backend.seguridad.Identidad;
import com.vitasync.backend.seguridad.VerificadorToken;
import com.vitasync.backend.smartwatch.service.EmparejamientoService;
import com.vitasync.backend.smartwatch.service.SmartwatchService;
import com.vitasync.backend.usuarios.dto.CrearUsuarioDTO;
import com.vitasync.backend.usuarios.service.UsuarioService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Emparejar el reloj con un código de 4 dígitos, con el filtro de seguridad REAL: quién puede pedir el código, que canjear sea público,
 * que la clave resultante abra solo lo del reloj y que el código no se pueda adivinar ni reutilizar.
 */
class EmparejamientoApiTest {

    private static final Map<String, Identidad> TOKENS = Map.of(
            "token-ana", new Identidad("uid-ana", "paciente"),
            "token-beto", new Identidad("uid-beto", "paciente"));

    private MockMvc mvc;
    private String cuentaAna;
    private String cuentaBeto;

    @BeforeEach
    void preparar() {
        var reloj = new SmartwatchService(Optional.of(new RepositoriosEnMemoria.Dispositivos()));
        var usuarios = new UsuarioService(Optional.of(new RepositoriosEnMemoria.Usuarios()), List.of(reloj));
        VerificadorToken verificador = t -> Optional.ofNullable(TOKENS.get(t));
        mvc = MockMvcBuilders.standaloneSetup(new SmartwatchController(reloj), new EmparejamientoController(new EmparejamientoService(), reloj, usuarios))
                .addFilters(new ControlDeAcceso(verificador, usuarios, reloj)).build();
        cuentaAna = usuarios.crear(new CrearUsuarioDTO("Ana Pérez", "ana", List.of()), "uid-ana").id();
        cuentaBeto = usuarios.crear(new CrearUsuarioDTO("Beto Ruiz", "beto", List.of()), "uid-beto").id();
    }

    private ResultActions pedirCodigo(String token, String cuenta) throws Exception {
        var req = post("/api/smartwatch/emparejar?usuarioId=" + cuenta);
        if (token != null) req.header("Authorization", "Bearer " + token);
        return mvc.perform(req);
    }

    private ResultActions canjear(String codigo) throws Exception {
        return mvc.perform(post("/api/smartwatch/emparejar/canjear").contentType(MediaType.APPLICATION_JSON).content("{\"codigo\":\"" + codigo + "\"}"));
    }

    private String codigoDe(String token, String cuenta) throws Exception {
        String json = pedirCodigo(token, cuenta).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        Matcher m = Pattern.compile("\"codigo\":\"(\\d{4})\"").matcher(json);
        assertThat(m.find()).isTrue();
        return m.group(1);
    }

    private String claveDe(String codigo) throws Exception {
        String json = canjear(codigo).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        Matcher m = Pattern.compile("\"claveDispositivo\":\"([0-9a-f]+)\"").matcher(json);
        assertThat(m.find()).isTrue();
        return m.group(1);
    }

    @Test
    void pedirCodigo_exigeSesion_yEsDeLaDuenaDeLaCuenta() throws Exception {
        pedirCodigo(null, cuentaAna).andExpect(status().isUnauthorized());
        pedirCodigo("token-falso", cuentaAna).andExpect(status().isUnauthorized());
        pedirCodigo("token-beto", cuentaAna).andExpect(status().isForbidden());
        pedirCodigo("token-ana", cuentaAna).andExpect(status().isOk())
                .andExpect(jsonPath("$.codigo").value(org.hamcrest.Matchers.matchesPattern("\\d{4}"))).andExpect(jsonPath("$.venceEnSeg").value(300));
    }

    @Test
    void canjear_esPublico_yEntregaCuentaYClaveDeDispositivo() throws Exception {
        String codigo = codigoDe("token-ana", cuentaAna);
        canjear(codigo).andExpect(status().isOk())
                .andExpect(jsonPath("$.usuarioId").value(cuentaAna))
                .andExpect(jsonPath("$.nombreCompleto").value("Ana Pérez"))
                .andExpect(jsonPath("$.claveDispositivo").value(org.hamcrest.Matchers.matchesPattern("[0-9a-f]{48}")));
    }

    @Test
    void conLaClaveElRelojSoloEnvia_noLeeDatosDeSalud_ni_laDeOtraCuenta() throws Exception {
        String clave = claveDe(codigoDe("token-ana", cuentaAna));
        String lectura = "{\"pasos\":1200,\"calorias\":48,\"sueñoHoras\":7.0,\"frecuenciaCardiaca\":72,\"bateria\":80,\"timestamp\":\"2026-12-01T10:00:00Z\"}";

        mvc.perform(post("/api/smartwatch/sync?usuarioId=" + cuentaAna).header("X-Clave-Dispositivo", clave).contentType(MediaType.APPLICATION_JSON).content(lectura))
                .andExpect(status().isOk());
        // Mínimo privilegio (Práctica 10): la clave solo ENVÍA; leer métricas o historial exige sesión de la persona.
        mvc.perform(get("/api/smartwatch/metrics?usuarioId=" + cuentaAna).header("X-Clave-Dispositivo", clave)).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/smartwatch/sync?usuarioId=" + cuentaBeto).header("X-Clave-Dispositivo", clave).contentType(MediaType.APPLICATION_JSON).content(lectura))
                .andExpect(status().isUnauthorized()); // la clave de Ana no escribe en la cuenta de Beto
        mvc.perform(get("/api/usuarios").header("X-Clave-Dispositivo", clave)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/smartwatch/historial?usuarioId=" + cuentaAna).header("X-Clave-Dispositivo", clave)).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/smartwatch/sync?usuarioId=" + cuentaAna).header("X-Clave-Dispositivo", "clave-falsa").contentType(MediaType.APPLICATION_JSON).content(lectura))
                .andExpect(status().isUnauthorized());
        // ...y la persona sí lee lo que el reloj envió
        mvc.perform(get("/api/smartwatch/metrics?usuarioId=" + cuentaAna).header("Authorization", "Bearer token-ana"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.frecuenciaCardiaca").value(72));
    }

    @Test
    void elCodigoSeUsaUnaSolaVez() throws Exception {
        String codigo = codigoDe("token-ana", cuentaAna);
        canjear(codigo).andExpect(status().isOk());
        canjear(codigo).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value(org.hamcrest.Matchers.containsString("no es válido")));
    }

    @Test
    void volverAEmparejar_rotaLaClave_yLaAnteriorDejaDeValer() throws Exception {
        String vieja = claveDe(codigoDe("token-ana", cuentaAna));
        String nueva = claveDe(codigoDe("token-ana", cuentaAna));
        assertThat(nueva).isNotEqualTo(vieja);

        String lectura = "{\"pasos\":10,\"calorias\":1,\"sueñoHoras\":7.0,\"frecuenciaCardiaca\":70,\"bateria\":80,\"timestamp\":\"2026-12-01T10:00:00Z\"}";
        mvc.perform(post("/api/smartwatch/sync?usuarioId=" + cuentaAna).header("X-Clave-Dispositivo", vieja).contentType(MediaType.APPLICATION_JSON).content(lectura))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/smartwatch/sync?usuarioId=" + cuentaAna).header("X-Clave-Dispositivo", nueva).contentType(MediaType.APPLICATION_JSON).content(lectura))
                .andExpect(status().isOk());
    }

    @Test
    void pedirOtroCodigo_anulaElAnterior() throws Exception {
        String primero = codigoDe("token-ana", cuentaAna);
        String segundo = codigoDe("token-ana", cuentaAna);
        canjear(primero).andExpect(status().isBadRequest());
        canjear(segundo).andExpect(status().isOk());
    }

    @Test
    void formatosMalos_son400_ySinCuerpoTambien() throws Exception {
        for (String malo : new String[]{"", "12345", "abcdef", "1234567"}) canjear(malo).andExpect(status().isBadRequest());
        mvc.perform(post("/api/smartwatch/emparejar/canjear").contentType(MediaType.APPLICATION_JSON)).andExpect(status().isBadRequest());
    }

    @Test
    void adivinarElCodigo_seBloqueaDespuesDeCincoFallos_conCodigo429() throws Exception {
        String bueno = codigoDe("token-ana", cuentaAna);
        for (int i = 0; i < EmparejamientoService.MAX_FALLOS_POR_ORIGEN; i++) canjear("000000").andExpect(status().isBadRequest());
        canjear("000000").andExpect(status().isTooManyRequests());
        canjear(bueno).andExpect(status().isTooManyRequests()); // ni el bueno: el origen está bloqueado
    }

    @Test
    void cuentaInexistente_nosePuedeEmparejar() throws Exception {
        pedirCodigo("token-ana", "cuenta-que-no-existe").andExpect(status().is4xxClientError());
    }
}
