package com.vitasync.backend.admin;

import java.util.List;
import java.util.Optional;

/**
 * Dónde viven los roles de las personas (Práctica 7 dentro de VitaSync). En producción es Firebase Authentication
 * (claim «rol» del token); en las pruebas, una lista en memoria.
 */
public interface GestorDeRoles {

    /** Una persona con sesión en la app y su rol actual. */
    record Persona(String uid, String correo, String rol) {
    }

    /** Una persona con los datos que ve el administrador (estado de su acceso y cuándo entró por última vez, en ms; null si no se sabe). */
    record Detalle(String uid, String correo, String rol, boolean deshabilitada, Long creadaMs, Long ultimoAccesoMs) {
    }

    /** El correo ya tiene una persona registrada. */
    class CorreoRepetidoException extends RuntimeException {
        public CorreoRepetidoException(String correo) {
            super("Ya existe una persona con el correo " + correo + ".");
        }
    }

    List<Persona> listar();

    /** Las personas con su estado; por omisión, sin los datos que solo conoce Firebase. */
    default List<Detalle> listarDetalle() {
        return listar().stream().map(p -> new Detalle(p.uid(), p.correo(), p.rol(), false, null, null)).toList();
    }

    /** Da de alta a una persona (correo y contraseña) con el rol dado. */
    default Persona crear(String correo, String clave, String rol) {
        throw new UnsupportedOperationException("Este gestor no crea personas.");
    }

    /** Bloquea o devuelve el acceso (al bloquear, también se cierran sus sesiones abiertas). */
    default void habilitar(String uid, boolean habilitada) {
        throw new UnsupportedOperationException("Este gestor no habilita ni deshabilita.");
    }

    /** Elimina a la persona (su acceso). */
    default void eliminar(String uid) {
        throw new UnsupportedOperationException("Este gestor no elimina personas.");
    }

    Optional<Persona> buscar(String uid);

    /** Cambia el rol. Si la persona tiene sesión abierta, lo adopta al renovar su token (hasta 1 hora o al volver a entrar). */
    void asignar(String uid, String rol);
}
