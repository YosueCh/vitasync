package com.vitasync.backend.admin;

import com.vitasync.backend.seguridad.ControlDeAcceso;
import com.vitasync.backend.seguridad.Identidad;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/**
 * Roles de las personas, solo para el administrador (el filtro de seguridad rechaza a los demás con 403):
 * <pre>
 *   GET /api/admin/personas   quién existe y qué rol tiene
 *   PUT /api/admin/roles      {"cambios":[{"uid":"..","rol":"medico"}, ...]}  asigna varios roles de un solo envío
 * </pre>
 */
@RestController
@RequestMapping("/api/admin")
public class RolesController {

    private final RolesService service;

    public RolesController(RolesService service) {
        this.service = service;
    }

    public record LoteDTO(List<RolesService.Cambio> cambios) {
    }

    @GetMapping("/personas")
    public ResponseEntity<?> personas() {
        if (!service.isDisponible()) return noDisponible();
        return ResponseEntity.ok(service.personas());
    }

    @PutMapping("/roles")
    public ResponseEntity<?> asignar(@RequestBody LoteDTO lote, HttpServletRequest peticion) {
        if (!service.isDisponible()) return noDisponible();
        Identidad quien = (Identidad) peticion.getAttribute(ControlDeAcceso.ATRIBUTO);
        try {
            return ResponseEntity.ok(service.asignar(quien == null ? null : quien.uid(), lote == null ? null : lote.cambios()));
        } catch (RolesService.DatoInvalidoException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("error", e.getMessage()));
        }
    }

    // ---------------------------------------------------------------- administración de personas

    /** GET /api/admin/usuarios: cada persona con su rol, el estado de su acceso y sus cuentas VitaSync. */
    @GetMapping("/usuarios")
    public ResponseEntity<?> usuarios() {
        if (!service.isDisponible()) return noDisponible();
        return ResponseEntity.ok(service.usuarios());
    }

    /** POST /api/admin/usuarios {correo, clave, rol, nombreCompleto, username}: da de alta a una persona real. */
    @PostMapping("/usuarios")
    public ResponseEntity<?> crear(@RequestBody RolesService.NuevaPersona datos) {
        if (!service.isDisponible()) return noDisponible();
        return conReglas(HttpStatus.CREATED, () -> service.crear(datos));
    }

    public record AccesoDTO(Boolean habilitada) {
    }

    /** PATCH /api/admin/usuarios/{uid}/acceso {habilitada}: bloquea o devuelve el acceso. */
    @PatchMapping("/usuarios/{uid}/acceso")
    public ResponseEntity<?> acceso(@PathVariable String uid, @RequestBody AccesoDTO cuerpo, HttpServletRequest peticion) {
        if (!service.isDisponible()) return noDisponible();
        if (cuerpo == null || cuerpo.habilitada() == null) return ResponseEntity.badRequest().body(Map.of("error", "Indica si el acceso queda habilitado."));
        Identidad quien = (Identidad) peticion.getAttribute(ControlDeAcceso.ATRIBUTO);
        return conReglas(HttpStatus.OK, () -> {
            service.habilitar(quien == null ? null : quien.uid(), uid, cuerpo.habilitada());
            return Map.of("uid", uid, "habilitada", cuerpo.habilitada());
        });
    }

    /** DELETE /api/admin/usuarios/{uid}: elimina a la persona y sus cuentas (permanente). */
    @DeleteMapping("/usuarios/{uid}")
    public ResponseEntity<?> eliminar(@PathVariable String uid, HttpServletRequest peticion) {
        if (!service.isDisponible()) return noDisponible();
        Identidad quien = (Identidad) peticion.getAttribute(ControlDeAcceso.ATRIBUTO);
        return conReglas(HttpStatus.OK, () -> {
            service.eliminar(quien == null ? null : quien.uid(), uid);
            return Map.of("eliminada", uid);
        });
    }

    private static ResponseEntity<?> conReglas(HttpStatus exito, java.util.function.Supplier<Object> accion) {
        try {
            return ResponseEntity.status(exito).body(accion.get());
        } catch (RolesService.DatoInvalidoException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("error", e.getMessage()));
        } catch (RolesService.ConflictoException e) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", e.getMessage()));
        } catch (RolesService.NoEncontradaException e) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", e.getMessage()));
        }
    }

    private static ResponseEntity<Map<String, String>> noDisponible() {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(Map.of("error", "La gestión de roles necesita la seguridad activa (vitasync.seguridad.activa=true)."));
    }
}
