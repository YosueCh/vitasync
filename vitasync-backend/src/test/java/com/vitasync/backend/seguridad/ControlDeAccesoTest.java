package com.vitasync.backend.seguridad;

import com.vitasync.backend.admin.GestorDeRoles;
import com.vitasync.backend.blackbox.RepositoriosEnMemoria;
import com.vitasync.backend.chat.ChatController;
import com.vitasync.backend.chat.ChatService;
import com.vitasync.backend.smartwatch.controller.SmartwatchController;
import com.vitasync.backend.smartwatch.service.SmartwatchService;
import com.vitasync.backend.usuarios.controller.UsuarioController;
import com.vitasync.backend.usuarios.dto.CrearUsuarioDTO;
import com.vitasync.backend.usuarios.dto.UsuarioDTO;
import com.vitasync.backend.usuarios.service.PinService;
import com.vitasync.backend.usuarios.service.UsuarioService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Control de acceso (Práctica 10 aplicada a VitaSync): nadie entra sin token y cada persona toca solo
 * sus cuentas. Se prueba el filtro REAL con los controladores reales; solo el verificador de tokens es
 * un doble (en producción valida tokens de Firebase Authentication).
 */
class ControlDeAccesoTest {

    private static final Map<String, Identidad> TOKENS = Map.of(
            "token-ana", new Identidad("uid-ana", "paciente"),
            "token-beto", new Identidad("uid-beto", "paciente"),
            "token-doctora", new Identidad("uid-doc", "medico"),
            "token-admin", new Identidad("uid-admin", "admin"));

    private MockMvc mvc;
    private UsuarioService usuarios;
    private SmartwatchService smartwatch;
    private String cuentaAna;
    private String cuentaBeto;

    @BeforeEach
    void preparar() {
        var repo = new RepositoriosEnMemoria.Usuarios();
        usuarios = new UsuarioService(Optional.of(repo));
        smartwatch = new SmartwatchService(Optional.of(new RepositoriosEnMemoria.Dispositivos()));
        VerificadorToken verificador = t -> Optional.ofNullable(TOKENS.get(t));
        mvc = MockMvcBuilders
                .standaloneSetup(
                        controladorDeUsuarios(repo),
                        new ChatController(new ChatService()),
                        new SmartwatchController(smartwatch))
                .addFilters(new ControlDeAcceso(verificador, usuarios, smartwatch))
                .build();
        cuentaAna = usuarios.crear(new CrearUsuarioDTO("Ana Pérez", "ana", List.of("pacientes")), "uid-ana").id();
        cuentaBeto = usuarios.crear(new CrearUsuarioDTO("Beto Ruiz", "beto", List.of("pacientes")), "uid-beto").id();
    }

    /** Roles de las personas del montaje (en producción salen de Firebase Authentication). */
    private static final GestorDeRoles ROLES = new GestorDeRoles() {
        private final List<Persona> personas = List.of(
                new Persona("uid-ana", "ana@x", "paciente"), new Persona("uid-beto", "beto@x", "paciente"),
                new Persona("uid-doc", "doc@x", "medico"), new Persona("uid-admin", "admin@x", "admin"));

        public List<Persona> listar() {
            return personas;
        }

        public Optional<Persona> buscar(String uid) {
            return personas.stream().filter(p -> p.uid().equals(uid)).findFirst();
        }

        public void asignar(String uid, String rol) {
        }
    };

    private UsuarioController controladorDeUsuarios(RepositoriosEnMemoria.Usuarios repo) {
        UsuarioController c = new UsuarioController(usuarios, new PinService(Optional.of(repo)));
        c.setRoles(ROLES);
        return c;
    }

    private static String bearer(String token) {
        return "Bearer " + token;
    }

    // ------------------------------------------------------------ autenticación

    @Test
    void sinToken_401() throws Exception {
        mvc.perform(get("/api/usuarios/" + cuentaAna)).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.error").isNotEmpty());
        mvc.perform(get("/api/usuarios")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/chat/" + cuentaAna + "/mensajes")).andExpect(status().isUnauthorized());
    }

    @Test
    void tokenInvalido_o_malFormado_401() throws Exception {
        for (String cab : new String[]{"Bearer token-falso", "Bearer ", "Basic token-ana", "token-ana", ""}) {
            mvc.perform(get("/api/usuarios/" + cuentaAna).header("Authorization", cab))
                    .andExpect(status().isUnauthorized());
        }
    }

    @Test
    void firmwareUltima_esPublica() throws Exception {
        // no hay controlador de firmware en este montaje: lo que importa es que el filtro NO responda 401
        int estado = mvc.perform(get("/api/firmware/ultima")).andReturn().getResponse().getStatus();
        assertEquals(404, estado);
    }

    // ------------------------------------------------------------ autorización

    @Test
    void elDuenoLeSuCuenta_200() throws Exception {
        mvc.perform(get("/api/usuarios/" + cuentaAna).header("Authorization", bearer("token-ana")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("ana"));
    }

    @Test
    void ana_noPuedeLeerNiTocarLaCuentaDeBeto_403() throws Exception {
        String ana = bearer("token-ana");
        mvc.perform(get("/api/usuarios/" + cuentaBeto).header("Authorization", ana)).andExpect(status().isForbidden());
        mvc.perform(patch("/api/usuarios/" + cuentaBeto + "/deshabilitar").header("Authorization", ana)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/usuarios/" + cuentaBeto).header("Authorization", ana)).andExpect(status().isForbidden());
        mvc.perform(post("/api/usuarios/" + cuentaBeto + "/pin/verificar").header("Authorization", ana)
                .contentType(MediaType.APPLICATION_JSON).content("{\"pin\":\"1234\"}")).andExpect(status().isForbidden());
        // y de verdad no se tocó nada
        UsuarioDTO beto = usuarios.obtener(cuentaBeto);
        assertTrue(beto.habilitado(), "la cuenta de Beto debe seguir habilitada");
    }

    @Test
    void cuentaInexistente_seResponde403_noRevelaQueNoExiste() throws Exception {
        mvc.perform(get("/api/usuarios/no-existe").header("Authorization", bearer("token-ana"))).andExpect(status().isForbidden());
    }

    @Test
    void chat_soloElDuenoOUnMedico() throws Exception {
        String cuerpo = "{\"emisor\":\"PACIENTE\",\"texto\":\"hola\"}";
        mvc.perform(post("/api/chat/" + cuentaAna + "/mensajes").header("Authorization", bearer("token-ana"))
                .contentType(MediaType.APPLICATION_JSON).content(cuerpo)).andExpect(status().isOk());
        mvc.perform(get("/api/chat/" + cuentaAna + "/mensajes").header("Authorization", bearer("token-beto")))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/chat/" + cuentaAna + "/cerrar").header("Authorization", bearer("token-beto")))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/chat/" + cuentaAna + "/mensajes").header("Authorization", bearer("token-doctora")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mensajes.length()").value(1));
    }

    @Test
    void medico_noPuedeAdministrarCuentas_soloElChat() throws Exception {
        mvc.perform(delete("/api/usuarios/" + cuentaAna).header("Authorization", bearer("token-doctora")))
                .andExpect(status().isForbidden());
    }

    @Test
    void medico_leeElResumenDeSaludDeUnPaciente_pero_noEscribeNiToca_suDispositivo() throws Exception {
        String doc = bearer("token-doctora");
        for (String ruta : new String[]{"/api/smartwatch/metrics?usuarioId=", "/api/smartwatch/historial?usuarioId="}) {
            int estado = mvc.perform(get(ruta + cuentaAna).header("Authorization", doc)).andReturn().getResponse().getStatus();
            assertEquals(false, estado == 403 || estado == 401, ruta + " debe dejar pasar al médico (fue " + estado + ")");
        }
        mvc.perform(post("/api/smartwatch/sync?usuarioId=" + cuentaAna).header("Authorization", doc)
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isForbidden());
        mvc.perform(post("/api/smartwatch/connect?usuarioId=" + cuentaAna).header("Authorization", doc)).andExpect(status().isForbidden());
        // un paciente NO lee la salud de otro paciente
        mvc.perform(get("/api/smartwatch/metrics?usuarioId=" + cuentaAna).header("Authorization", bearer("token-beto"))).andExpect(status().isForbidden());
    }

    @Test
    void medico_listaSoloLasCuentasDePacientes_noLasPropiasNiLasDelAdministrador_yNoAdministraNinguna() throws Exception {
        usuarios.crear(new CrearUsuarioDTO("Doctora", "doc", List.of()), "uid-doc");
        usuarios.crear(new CrearUsuarioDTO("Administrador", "administrador", List.of()), "uid-admin");
        String doc = bearer("token-doctora");
        // /pacientes: solo las cuentas de personas con rol de paciente
        mvc.perform(get("/api/usuarios/pacientes").header("Authorization", doc))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[?(@.username=='doc')]").isEmpty()).andExpect(jsonPath("$[?(@.username=='administrador')]").isEmpty());
        // /mias: SU cuenta (la que se activa al iniciar sesión), no la de otros
        mvc.perform(get("/api/usuarios/mias").header("Authorization", doc))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].username").value("doc"));
        // y /usuarios vuelve a ser solo lo propio para el médico (el administrador sí ve todo)
        mvc.perform(get("/api/usuarios").header("Authorization", doc)).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(get("/api/usuarios/" + cuentaAna).header("Authorization", doc)).andExpect(status().isForbidden());
    }

    @Test
    void pacientes_esSoloParaMedicoYAdministrador_yMias_siempreDevuelveLoPropio() throws Exception {
        mvc.perform(get("/api/usuarios/pacientes").header("Authorization", bearer("token-ana"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/usuarios/pacientes").header("Authorization", bearer("token-admin"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2));
        mvc.perform(get("/api/usuarios/pacientes")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/usuarios/mias").header("Authorization", bearer("token-ana")))
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].username").value("ana"));
        // el administrador ve TODAS en /usuarios, pero en /mias solo las suyas (ninguna todavía)
        mvc.perform(get("/api/usuarios/mias").header("Authorization", bearer("token-admin"))).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void administrador_accedeATodo() throws Exception {
        mvc.perform(get("/api/usuarios/" + cuentaAna).header("Authorization", bearer("token-admin"))).andExpect(status().isOk());
        mvc.perform(get("/api/usuarios").header("Authorization", bearer("token-admin")))
                .andExpect(jsonPath("$.length()").value(2));
    }

    // ------------------------------------------------------------ listar y crear

    @Test
    void listar_devuelveSoloLasCuentasPropias() throws Exception {
        mvc.perform(get("/api/usuarios").header("Authorization", bearer("token-ana")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].username").value("ana"));
    }

    @Test
    void crear_asignaComoDuenoAQuienLaCrea_yNoAlQueDiga_elCuerpo() throws Exception {
        // el cuerpo intenta imponer un propietario: se ignora (el DTO ni siquiera tiene ese campo)
        mvc.perform(post("/api/usuarios").header("Authorization", bearer("token-ana"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nombreCompleto\":\"Ana Dos\",\"username\":\"ana2\",\"grupos\":[],\"propietarioUid\":\"uid-beto\"}"))
                .andExpect(status().isCreated());
        assertEquals(List.of("ana", "ana2"), usuarios.listarDe("uid-ana").stream().map(UsuarioDTO::username).sorted().toList());
        assertEquals(1, usuarios.listarDe("uid-beto").size(), "Beto no recibió la cuenta");
    }

    // ------------------------------------------------------------ clave de dispositivo (firmware)

    /** Conecta el reloj de la cuenta con el token de su dueño y devuelve la clave que entrega el servidor. */
    private String conectarReloj(String cuenta, String token) throws Exception {
        String json = mvc.perform(post("/api/smartwatch/connect?usuarioId=" + cuenta).header("Authorization", bearer(token)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.claveDispositivo").isNotEmpty())
                .andReturn().getResponse().getContentAsString();
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\"claveDispositivo\":\"([0-9a-f]+)\"").matcher(json);
        assertTrue(m.find(), "la respuesta trae la clave");
        return m.group(1);
    }

    @Test
    void firmware_conSuClave_puedeEnviarLecturas() throws Exception {
        String clave = conectarReloj(cuentaAna, "token-ana");
        mvc.perform(post("/api/smartwatch/sync?usuarioId=" + cuentaAna).header("X-Clave-Dispositivo", clave)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isOk());
    }

    @Test
    void firmware_claveMala_o_ajena_401() throws Exception {
        String claveAna = conectarReloj(cuentaAna, "token-ana");
        conectarReloj(cuentaBeto, "token-beto");
        for (String clave : new String[]{"clave-inventada", "", claveAna.toUpperCase()}) {
            mvc.perform(post("/api/smartwatch/sync?usuarioId=" + cuentaAna).header("X-Clave-Dispositivo", clave)
                    .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isUnauthorized());
        }
        // la clave del reloj de Ana no sirve para la cuenta de Beto
        mvc.perform(post("/api/smartwatch/sync?usuarioId=" + cuentaBeto).header("X-Clave-Dispositivo", claveAna)
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isUnauthorized());
    }

    @Test
    void laClaveDeDispositivo_noAbreLoQueEsDeLasPersonas() throws Exception {
        String clave = conectarReloj(cuentaAna, "token-ana");
        // métricas, historial, estado y conectar siguen exigiendo token de persona
        mvc.perform(get("/api/smartwatch/metrics?usuarioId=" + cuentaAna).header("X-Clave-Dispositivo", clave))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/smartwatch/connect?usuarioId=" + cuentaAna).header("X-Clave-Dispositivo", clave))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void sync_conTokenDeOtraPersona_403_ySinNada_401() throws Exception {
        conectarReloj(cuentaAna, "token-ana");
        mvc.perform(post("/api/smartwatch/sync?usuarioId=" + cuentaAna).header("Authorization", bearer("token-beto"))
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isForbidden());
        mvc.perform(post("/api/smartwatch/sync?usuarioId=" + cuentaAna)
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isUnauthorized());
    }

    @Test
    void volverAConectar_cambiaLaClave_laAnteriorYaNoVale() throws Exception {
        String vieja = conectarReloj(cuentaAna, "token-ana");
        String nueva = conectarReloj(cuentaAna, "token-ana");
        assertTrue(!vieja.equals(nueva), "cada conexión entrega una clave nueva");
        mvc.perform(post("/api/smartwatch/sync?usuarioId=" + cuentaAna).header("X-Clave-Dispositivo", vieja)
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/smartwatch/sync?usuarioId=" + cuentaAna).header("X-Clave-Dispositivo", nueva)
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isOk());
    }

    @Test
    void metricas_deUnaCuentaSinLecturas_responde204_yNoDatosInventados() throws Exception {
        mvc.perform(get("/api/smartwatch/metrics?usuarioId=" + cuentaAna).header("Authorization", bearer("token-ana")))
                .andExpect(status().isNoContent());
    }

    @Test
    void metricas_conUnaLecturaReal_laDevuelve() throws Exception {
        String clave = conectarReloj(cuentaAna, "token-ana");
        mvc.perform(post("/api/smartwatch/sync?usuarioId=" + cuentaAna).header("X-Clave-Dispositivo", clave)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"pasos\":777,\"calorias\":1,\"sueñoHoras\":7.0,\"frecuenciaCardiaca\":70,\"bateria\":50,\"timestamp\":\"2026-11-04T10:00:00Z\"}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/smartwatch/metrics?usuarioId=" + cuentaAna).header("Authorization", bearer("token-ana")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.pasos").value(777));
    }

    @Test
    void elEstado_nuncaVuelveAMostrarLaClave() throws Exception {
        conectarReloj(cuentaAna, "token-ana");
        mvc.perform(get("/api/smartwatch/status?usuarioId=" + cuentaAna).header("Authorization", bearer("token-ana")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.claveDispositivo").doesNotExist());
    }

    // ------------------------------------------------------------ validaciones del servidor (D-01, D-02)

    @Test
    void alta_conDatosVacios_400() throws Exception {
        String ana = bearer("token-ana");
        for (String cuerpo : new String[]{
                "{\"nombreCompleto\":\"\",\"username\":\"\",\"grupos\":[]}",
                "{}",
                "{\"nombreCompleto\":\"Ok Nombre\",\"username\":\"a b\",\"grupos\":[]}",
                "{\"nombreCompleto\":\"x\",\"username\":\"valido1\",\"grupos\":[]}"}) {
            mvc.perform(post("/api/usuarios").header("Authorization", ana).contentType(MediaType.APPLICATION_JSON).content(cuerpo))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error").isNotEmpty());
        }
        assertEquals(1, usuarios.listarDe("uid-ana").size(), "no se creó ninguna cuenta nueva");
    }

    @Test
    void alta_conUsuarioRepetido_409_sinImportarMayusculas() throws Exception {
        mvc.perform(post("/api/usuarios").header("Authorization", bearer("token-beto")).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nombreCompleto\":\"Otra Ana\",\"username\":\"ANA\",\"grupos\":[]}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").isNotEmpty());
    }
}
