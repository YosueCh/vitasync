package com.vitasync.backend.admin;

import com.vitasync.backend.blackbox.RepositoriosEnMemoria;
import com.vitasync.backend.seguridad.ControlDeAcceso;
import com.vitasync.backend.seguridad.Identidad;
import com.vitasync.backend.usuarios.dto.CrearUsuarioDTO;
import com.vitasync.backend.usuarios.service.UsuarioService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Administración de personas (solo el administrador): alta con correo, contraseña y rol; bloquear; eliminar. */
class AdministracionPersonasTest {

    /** Gestor en memoria que se comporta como Firebase Authentication (correo único, claim de rol, acceso bloqueable). */
    static class GestorEnMemoria implements GestorDeRoles {
        final List<Detalle> personas = new ArrayList<>();

        GestorEnMemoria() {
            personas.add(new Detalle("uid-admin", "admin@x.mx", "admin", false, 1L, 2L));
            personas.add(new Detalle("uid-otro-admin", "admin2@x.mx", "admin", false, 1L, 2L));
            personas.add(new Detalle("uid-ana", "ana@x.mx", "paciente", false, 1L, 2L));
        }

        public List<Persona> listar() {
            return personas.stream().map(d -> new Persona(d.uid(), d.correo(), d.rol())).toList();
        }

        public List<Detalle> listarDetalle() {
            return List.copyOf(personas);
        }

        public Optional<Persona> buscar(String uid) {
            return listar().stream().filter(p -> p.uid().equals(uid)).findFirst();
        }

        public void asignar(String uid, String rol) {
        }

        public Persona crear(String correo, String clave, String rol) {
            if (personas.stream().anyMatch(d -> d.correo().equals(correo))) throw new CorreoRepetidoException(correo);
            String uid = "uid-" + personas.size();
            personas.add(new Detalle(uid, correo, rol, false, 3L, null));
            return new Persona(uid, correo, rol);
        }

        public void habilitar(String uid, boolean habilitada) {
            personas.replaceAll(d -> d.uid().equals(uid) ? new Detalle(d.uid(), d.correo(), d.rol(), !habilitada, d.creadaMs(), d.ultimoAccesoMs()) : d);
        }

        public void eliminar(String uid) {
            personas.removeIf(d -> d.uid().equals(uid));
        }
    }

    private GestorEnMemoria gestor;
    private UsuarioService usuarios;
    private MockMvc mvc;

    @BeforeEach
    void preparar() {
        gestor = new GestorEnMemoria();
        usuarios = new UsuarioService(Optional.of(new RepositoriosEnMemoria.Usuarios()));
        RolesService servicio = new RolesService(Optional.of(gestor));
        servicio.setUsuarios(usuarios);
        mvc = MockMvcBuilders.standaloneSetup(new RolesController(servicio)).build();
        usuarios.crear(new CrearUsuarioDTO("Ana Pérez", "ana", List.of()), "uid-ana");
    }

    private static MockHttpServletRequestBuilder comoAdmin(MockHttpServletRequestBuilder b) {
        return b.requestAttr(ControlDeAcceso.ATRIBUTO, new Identidad("uid-admin", "admin")).contentType(MediaType.APPLICATION_JSON);
    }

    private static String alta(String correo, String clave, String rol, String nombre, String usuario) {
        return "{\"correo\":\"" + correo + "\",\"clave\":\"" + clave + "\",\"rol\":\"" + rol + "\",\"nombreCompleto\":\"" + nombre + "\",\"username\":\"" + usuario + "\"}";
    }

    @Test
    void laListaTraeAcceso_rol_estado_yCuentasDeCadaPersona() throws Exception {
        mvc.perform(comoAdmin(get("/api/admin/usuarios")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[?(@.correo=='ana@x.mx')].cuentas[0].username").value("ana"))
                .andExpect(jsonPath("$[?(@.correo=='ana@x.mx')].deshabilitada").value(false));
    }

    @Test
    void altaCorrecta_creaElAccesoConSuRol_ySuCuentaVitaSyncConLaPersonaComoDueno() throws Exception {
        mvc.perform(comoAdmin(post("/api/admin/usuarios")).content(alta("Doc@Hospital.mx", "Clave-Segura-1", "medico", "Dra. Luna", "luna")))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.correo").value("doc@hospital.mx")).andExpect(jsonPath("$.rol").value("medico"))
                .andExpect(jsonPath("$.cuentas[0].username").value("luna"));
        assertThat(gestor.personas).anyMatch(d -> d.correo().equals("doc@hospital.mx") && d.rol().equals("medico"));
        String uid = gestor.personas.stream().filter(d -> d.correo().equals("doc@hospital.mx")).findFirst().orElseThrow().uid();
        assertThat(usuarios.listarDe(uid)).extracting(u -> u.username()).containsExactly("luna");
    }

    @Test
    void datosInvalidos_son400_ynoCreanNada() throws Exception {
        int antes = gestor.personas.size();
        for (String malo : new String[]{
                alta("sin-arroba", "Clave-Segura-1", "paciente", "Ana", "ana2"),
                alta("a@b.mx", "corta", "paciente", "Ana", "ana2"),
                alta("a@b.mx", "Clave-Segura-1", "admin", "Ana", "ana2"),     // el administrador no se concede desde aquí
                alta("a@b.mx", "Clave-Segura-1", "superusuario", "Ana", "ana2"),
                alta("a@b.mx", "Clave-Segura-1", "paciente", "", "ana2"),
                alta("a@b.mx", "Clave-Segura-1", "paciente", "Ana", "con espacios!")}) {
            mvc.perform(comoAdmin(post("/api/admin/usuarios")).content(malo)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").isNotEmpty());
        }
        assertThat(gestor.personas).hasSize(antes);
    }

    @Test
    void correoRepetido_409() throws Exception {
        mvc.perform(comoAdmin(post("/api/admin/usuarios")).content(alta("ana@x.mx", "Clave-Segura-1", "paciente", "Otra Ana", "otra")))
                .andExpect(status().isConflict());
    }

    @Test
    void usuarioRepetido_409_yNoDejaALaPersonaACambio_sinCuenta() throws Exception {
        int antes = gestor.personas.size();
        mvc.perform(comoAdmin(post("/api/admin/usuarios")).content(alta("nuevo@x.mx", "Clave-Segura-1", "paciente", "Ana Clon", "ANA")))
                .andExpect(status().isConflict());
        assertThat(gestor.personas).hasSize(antes).noneMatch(d -> d.correo().equals("nuevo@x.mx"));
    }

    @Test
    void bloquearYDevolverElAcceso_peroNuncaAUnoMismoNiAOtroAdministrador() throws Exception {
        mvc.perform(comoAdmin(patch("/api/admin/usuarios/uid-ana/acceso")).content("{\"habilitada\":false}")).andExpect(status().isOk());
        assertThat(gestor.personas).anyMatch(d -> d.uid().equals("uid-ana") && d.deshabilitada());
        mvc.perform(comoAdmin(patch("/api/admin/usuarios/uid-ana/acceso")).content("{\"habilitada\":true}")).andExpect(status().isOk());
        assertThat(gestor.personas).noneMatch(d -> d.uid().equals("uid-ana") && d.deshabilitada());
        mvc.perform(comoAdmin(patch("/api/admin/usuarios/uid-admin/acceso")).content("{\"habilitada\":false}")).andExpect(status().isBadRequest());
        mvc.perform(comoAdmin(patch("/api/admin/usuarios/uid-otro-admin/acceso")).content("{\"habilitada\":false}")).andExpect(status().isBadRequest());
        mvc.perform(comoAdmin(patch("/api/admin/usuarios/uid-fantasma/acceso")).content("{\"habilitada\":false}")).andExpect(status().isNotFound());
        mvc.perform(comoAdmin(patch("/api/admin/usuarios/uid-ana/acceso")).content("{}")).andExpect(status().isBadRequest());
    }

    @Test
    void eliminar_borraLaPersonaYSusCuentas_peroNoAUnoMismoNiAOtroAdministrador() throws Exception {
        mvc.perform(comoAdmin(delete("/api/admin/usuarios/uid-ana"))).andExpect(status().isOk());
        assertThat(gestor.personas).noneMatch(d -> d.uid().equals("uid-ana"));
        assertThat(usuarios.listarDe("uid-ana")).isEmpty();
        mvc.perform(comoAdmin(delete("/api/admin/usuarios/uid-admin"))).andExpect(status().isBadRequest());
        mvc.perform(comoAdmin(delete("/api/admin/usuarios/uid-otro-admin"))).andExpect(status().isBadRequest());
        mvc.perform(comoAdmin(delete("/api/admin/usuarios/uid-fantasma"))).andExpect(status().isNotFound());
        assertThat(gestor.personas).extracting(GestorDeRoles.Detalle::uid).contains("uid-admin", "uid-otro-admin");
    }
}
