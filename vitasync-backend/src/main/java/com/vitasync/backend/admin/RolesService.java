package com.vitasync.backend.admin;

import com.vitasync.backend.usuarios.dto.CrearUsuarioDTO;
import com.vitasync.backend.usuarios.dto.UsuarioDTO;
import com.vitasync.backend.usuarios.service.UsuarioService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;

/**
 * Asignación masiva de roles por el administrador (Práctica 7 dentro de VitaSync).
 *
 * Reglas: solo se reparten «paciente» y «medico»; el rol de administrador no se concede ni se quita desde aquí
 * (se crea fuera de la app, para que nadie pueda ascenderse ni dejar al sistema sin administrador). Todo el lote
 * se valida ANTES de aplicar el primer cambio: si algo no cumple, no se cambia nada. Firebase no ofrece una
 * escritura atómica de roles, así que un fallo de red a mitad del lote podría dejar cambios parciales; por eso la
 * respuesta lista exactamente qué quedó aplicado.
 */
@Service
public class RolesService {

    public static final int MAX_LOTE = 50;
    private static final Set<String> ASIGNABLES = Set.of("paciente", "medico");

    public record Cambio(String uid, String rol) {
    }

    private final Optional<GestorDeRoles> gestor;

    private UsuarioService usuarios;

    public RolesService(Optional<GestorDeRoles> gestor) {
        this.gestor = gestor;
    }

    /** Las cuentas VitaSync de cada persona (para mostrarlas, crearlas y borrarlas junto con su acceso). */
    @Autowired(required = false)
    public void setUsuarios(UsuarioService usuarios) {
        this.usuarios = usuarios;
    }

    // ---------------------------------------------------------------- administración de personas

    public static final int CLAVE_MINIMA = 8;
    private static final Pattern CORREO = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");

    /** Una persona tal como la ve el administrador: su acceso (Firebase) más sus cuentas VitaSync. */
    public record PersonaAdmin(String uid, String correo, String rol, boolean deshabilitada, Long creadaMs, Long ultimoAccesoMs,
                               List<CuentaResumen> cuentas) {
    }

    public record CuentaResumen(String id, String nombreCompleto, String username) {
    }

    /** Datos para dar de alta a una persona. */
    public record NuevaPersona(String correo, String clave, String rol, String nombreCompleto, String username) {
    }

    /** Otra persona o cuenta ya usa ese dato (409). */
    public static class ConflictoException extends RuntimeException {
        public ConflictoException(String mensaje) {
            super(mensaje);
        }
    }

    public static class NoEncontradaException extends RuntimeException {
        public NoEncontradaException(String uid) {
            super("No existe la persona " + uid + ".");
        }
    }

    public List<PersonaAdmin> usuarios() {
        Map<String, List<UsuarioDTO>> cuentas = usuarios != null && usuarios.isDisponible() ? usuarios.cuentasPorDueno() : Map.of();
        return gestor.orElseThrow().listarDetalle().stream()
                .map(p -> new PersonaAdmin(p.uid(), p.correo(), p.rol(), p.deshabilitada(), p.creadaMs(), p.ultimoAccesoMs(),
                        cuentas.getOrDefault(p.uid(), List.of()).stream().map(c -> new CuentaResumen(c.id(), c.nombreCompleto(), c.username())).toList()))
                .toList();
    }

    /**
     * Da de alta a una persona real: su acceso (correo y contraseña, con el rol dado) y su cuenta VitaSync. Si la cuenta no se puede crear
     * (p. ej. el usuario ya existe) se deshace el alta del acceso: no queda una persona a medias.
     */
    public PersonaAdmin crear(NuevaPersona datos) {
        if (datos == null) throw new DatoInvalidoException("Faltan los datos de la persona.");
        String correo = datos.correo() == null ? "" : datos.correo().trim().toLowerCase();
        if (!CORREO.matcher(correo).matches()) throw new DatoInvalidoException("El correo no es válido.");
        if (datos.clave() == null || datos.clave().length() < CLAVE_MINIMA) {
            throw new DatoInvalidoException("La contraseña debe tener al menos " + CLAVE_MINIMA + " caracteres.");
        }
        if (datos.rol() == null || !ASIGNABLES.contains(datos.rol())) throw new DatoInvalidoException("El rol debe ser paciente o medico.");
        String nombre = datos.nombreCompleto() == null ? "" : datos.nombreCompleto().trim();
        String usuario = datos.username() == null ? "" : datos.username().trim();
        if (nombre.length() < 2) throw new DatoInvalidoException("Escribe el nombre completo.");
        GestorDeRoles g = gestor.orElseThrow();

        GestorDeRoles.Persona persona;
        try {
            persona = g.crear(correo, datos.clave(), datos.rol());
        } catch (GestorDeRoles.CorreoRepetidoException e) {
            throw new ConflictoException(e.getMessage());
        }
        List<CuentaResumen> cuentas = new ArrayList<>();
        if (usuarios != null && usuarios.isDisponible()) {
            try {
                UsuarioDTO c = usuarios.crear(new CrearUsuarioDTO(nombre, usuario, List.of()), persona.uid());
                cuentas.add(new CuentaResumen(c.id(), c.nombreCompleto(), c.username()));
            } catch (UsuarioService.UsernameDuplicadoException e) {
                g.eliminar(persona.uid());
                throw new ConflictoException(e.getMessage());
            } catch (UsuarioService.DatoInvalidoException e) {
                g.eliminar(persona.uid());
                throw new DatoInvalidoException(e.getMessage());
            }
        }
        return new PersonaAdmin(persona.uid(), persona.correo(), persona.rol(), false, System.currentTimeMillis(), null, cuentas);
    }

    /** Bloquea (y cierra sus sesiones) o devuelve el acceso. No se aplica al propio administrador ni a otros administradores. */
    public void habilitar(String adminUid, String uid, boolean habilitada) {
        GestorDeRoles.Persona p = objetivo(adminUid, uid, "cambiar el acceso de");
        gestor.orElseThrow().habilitar(p.uid(), habilitada);
    }

    /** Elimina a la persona: primero sus cuentas VitaSync (con sus lecturas y chats) y al final su acceso. Es permanente. */
    public void eliminar(String adminUid, String uid) {
        GestorDeRoles.Persona p = objetivo(adminUid, uid, "eliminar a");
        if (usuarios != null && usuarios.isDisponible()) {
            for (UsuarioDTO c : usuarios.listarDe(p.uid())) usuarios.eliminar(c.id());
        }
        gestor.orElseThrow().eliminar(p.uid());
    }

    private GestorDeRoles.Persona objetivo(String adminUid, String uid, String accion) {
        if (uid == null || uid.isBlank()) throw new DatoInvalidoException("Falta la persona.");
        if (uid.equals(adminUid)) throw new DatoInvalidoException("No puedes " + accion + " ti mismo.");
        GestorDeRoles.Persona p = gestor.orElseThrow().buscar(uid).orElseThrow(() -> new NoEncontradaException(uid));
        if ("admin".equals(p.rol())) throw new DatoInvalidoException("No se puede " + accion + " un administrador.");
        return p;
    }

    public boolean isDisponible() {
        return gestor.isPresent();
    }

    public List<GestorDeRoles.Persona> personas() {
        return gestor.orElseThrow().listar();
    }

    /** @return las personas ya con su rol nuevo, en el orden pedido */
    public List<GestorDeRoles.Persona> asignar(String adminUid, List<Cambio> cambios) {
        if (cambios == null || cambios.isEmpty()) throw new DatoInvalidoException("Indica al menos un cambio de rol.");
        if (cambios.size() > MAX_LOTE) throw new DatoInvalidoException("Máximo " + MAX_LOTE + " cambios por lote.");
        GestorDeRoles g = gestor.orElseThrow();

        Set<String> vistos = new HashSet<>();
        for (Cambio c : cambios) {
            if (c == null || c.uid() == null || c.uid().isBlank() || c.rol() == null) {
                throw new DatoInvalidoException("Cada cambio necesita uid y rol.");
            }
            if (!ASIGNABLES.contains(c.rol())) {
                throw new DatoInvalidoException("Rol no permitido: «" + c.rol() + "». Solo paciente o medico.");
            }
            if (!vistos.add(c.uid())) throw new DatoInvalidoException("La persona " + c.uid() + " aparece dos veces.");
            if (c.uid().equals(adminUid)) throw new DatoInvalidoException("El administrador no puede cambiar su propio rol.");
            GestorDeRoles.Persona p = g.buscar(c.uid())
                    .orElseThrow(() -> new DatoInvalidoException("No existe la persona " + c.uid() + "."));
            if ("admin".equals(p.rol())) throw new DatoInvalidoException("No se puede cambiar el rol de un administrador.");
        }
        for (Cambio c : cambios) g.asignar(c.uid(), c.rol());
        return cambios.stream().map(c -> g.buscar(c.uid()).orElseThrow()).toList();
    }

    /** Datos que no cumplen las reglas (400). */
    public static class DatoInvalidoException extends RuntimeException {
        public DatoInvalidoException(String mensaje) {
            super(mensaje);
        }
    }
}
