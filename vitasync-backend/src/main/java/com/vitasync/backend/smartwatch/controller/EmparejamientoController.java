package com.vitasync.backend.smartwatch.controller;

import com.vitasync.backend.smartwatch.dto.EstadoRespuestaDTO;
import com.vitasync.backend.smartwatch.service.EmparejamientoService;
import com.vitasync.backend.smartwatch.service.SmartwatchService;
import com.vitasync.backend.usuarios.dto.UsuarioDTO;
import com.vitasync.backend.usuarios.service.UsuarioService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * Emparejar un reloj con un código de 6 dígitos:
 * <pre>
 *   POST /api/smartwatch/emparejar?usuarioId=       (con sesión: la dueña de la cuenta) → {codigo, venceEnSeg}
 *   POST /api/smartwatch/emparejar/canjear {codigo} (SIN sesión: lo llama el reloj)     → {usuarioId, nombreCompleto, claveDispositivo}
 * </pre>
 * Canjear entrega una clave de dispositivo NUEVA (la anterior de esa cuenta deja de valer); por eso el código es de un solo uso,
 * dura 5 minutos y los intentos fallidos se limitan (ver {@link EmparejamientoService}).
 */
@RestController
@RequestMapping("/api/smartwatch/emparejar")
public class EmparejamientoController {

    private final EmparejamientoService emparejamiento;
    private final SmartwatchService smartwatch;
    private final UsuarioService usuarios;

    public EmparejamientoController(EmparejamientoService emparejamiento, SmartwatchService smartwatch, UsuarioService usuarios) {
        this.emparejamiento = emparejamiento;
        this.smartwatch = smartwatch;
        this.usuarios = usuarios;
    }

    @PostMapping
    public ResponseEntity<?> generar(@RequestParam String usuarioId) {
        if (!smartwatch.isDisponible() || !usuarios.isDisponible()) {
            return error(HttpStatus.SERVICE_UNAVAILABLE, "Firebase no está configurado.");
        }
        usuarios.obtener(usuarioId); // 404 si la cuenta no existe
        EmparejamientoService.Emparejamiento e = emparejamiento.generar(usuarioId);
        return ResponseEntity.ok(Map.of("codigo", e.codigo(), "venceEnSeg", e.venceEnSeg()));
    }

    public record CanjearDTO(String codigo) {}

    @PostMapping("/canjear")
    public ResponseEntity<?> canjear(@RequestBody(required = false) CanjearDTO cuerpo, HttpServletRequest peticion) {
        if (!smartwatch.isDisponible() || !usuarios.isDisponible()) {
            return error(HttpStatus.SERVICE_UNAVAILABLE, "Firebase no está configurado.");
        }
        String id;
        try {
            id = emparejamiento.canjear(cuerpo == null ? null : cuerpo.codigo(), peticion.getRemoteAddr());
        } catch (EmparejamientoService.DemasiadosIntentosException e) {
            return error(HttpStatus.TOO_MANY_REQUESTS, e.getMessage());
        } catch (EmparejamientoService.CodigoInvalidoException e) {
            return error(HttpStatus.BAD_REQUEST, e.getMessage());
        }
        UsuarioDTO cuenta = usuarios.obtener(id);
        EstadoRespuestaDTO conectado = smartwatch.conectar(id); // clave de dispositivo nueva
        return ResponseEntity.ok(Map.of("usuarioId", id, "nombreCompleto", cuenta.nombreCompleto(), "claveDispositivo", conectado.claveDispositivo()));
    }

    private static ResponseEntity<Map<String, String>> error(HttpStatus estado, String mensaje) {
        return ResponseEntity.status(estado).body(Map.of("error", mensaje));
    }
}
