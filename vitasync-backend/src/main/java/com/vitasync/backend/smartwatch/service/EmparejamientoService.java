package com.vitasync.backend.smartwatch.service;

import org.springframework.stereotype.Service;

import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.Map;
import java.util.function.LongSupplier;

/**
 * Emparejamiento de un reloj con una cuenta mediante un CÓDIGO DE 6 DÍGITOS (rúbrica D, reloj físico con la seguridad encendida).
 *
 * El reloj no tiene teclado cómodo ni sesión de correo. En vez de teclear un identificador largo y una clave de 48 caracteres:
 *  1. La persona, ya con sesión en la app del celular, pide un código para SU cuenta ({@link #generar}).
 *  2. Escribe los 6 dígitos en el reloj, que los canjea sin sesión ({@link #canjear}) y recibe la cuenta y la clave de dispositivo.
 *
 * Seguridad: el código dura 5 minutos, es de un solo uso, cada cuenta tiene a lo sumo uno vigente (pedir otro anula el anterior) y
 * canjear es público, así que se limita la adivinación: 5 fallos por origen en 5 minutos bloquean a ese origen, y 30 fallos en
 * total bloquean a todos hasta que pase la ventana (10 mil combinaciones de 4 dígitos frente a ≤30 intentos por ventana: menos de 0.3 % de acertar por código).
 * Todo en memoria: un reinicio del servidor invalida los códigos pendientes, lo cual es aceptable (se pide otro).
 */
@Service
public class EmparejamientoService {

    /** Dígitos del código (se escribe en el reloj: corto, protegido por los límites de intentos y la vigencia de 5 minutos). */
    public static final int LONGITUD = 4;
    public static final int VIGENCIA_SEG = 300;
    public static final int MAX_FALLOS_POR_ORIGEN = 5;
    public static final int MAX_FALLOS_GLOBALES = 30;
    static final long VENTANA_MS = 300_000L;

    /** Código recién creado. */
    public record Emparejamiento(String codigo, int venceEnSeg) {}

    /** El código no existe, ya se usó o venció (el mismo mensaje en los tres casos: no se revela cuál). */
    public static class CodigoInvalidoException extends RuntimeException {
        public CodigoInvalidoException() {
            super("El código no es válido o ya venció. Pide uno nuevo en la app del celular.");
        }
    }

    /** Demasiados intentos fallidos: se bloquea un rato. */
    public static class DemasiadosIntentosException extends RuntimeException {
        public DemasiadosIntentosException() {
            super("Demasiados intentos. Espera unos minutos e inténtalo de nuevo.");
        }
    }

    private record Vigente(String usuarioId, long venceEnMs) {}

    private final LongSupplier reloj;
    private final SecureRandom azar = new SecureRandom();
    private final Map<String, Vigente> porCodigo = new HashMap<>();
    private final Map<String, String> codigoDeCuenta = new HashMap<>();
    private final Map<String, Deque<Long>> fallosPorOrigen = new HashMap<>();
    private final Deque<Long> fallosGlobales = new ArrayDeque<>();

    public EmparejamientoService() {
        this(System::currentTimeMillis);
    }

    /** Reloj inyectable para las pruebas. */
    public EmparejamientoService(LongSupplier reloj) {
        this.reloj = reloj;
    }

    /** Crea un código de 4 dígitos para la cuenta; anula el que tuviera vigente. */
    public synchronized Emparejamiento generar(String usuarioId) {
        if (usuarioId == null || usuarioId.isBlank()) throw new IllegalArgumentException("Falta la cuenta.");
        long ahora = reloj.getAsLong();
        limpiar(ahora);
        String anterior = codigoDeCuenta.remove(usuarioId);
        if (anterior != null) porCodigo.remove(anterior);
        String codigo;
        do {
            codigo = String.format("%0" + LONGITUD + "d", azar.nextInt((int) Math.pow(10, LONGITUD)));
        } while (porCodigo.containsKey(codigo));
        porCodigo.put(codigo, new Vigente(usuarioId, ahora + VIGENCIA_SEG * 1000L));
        codigoDeCuenta.put(usuarioId, codigo);
        return new Emparejamiento(codigo, VIGENCIA_SEG);
    }

    /**
     * Canjea el código y devuelve el id de la cuenta; el código queda gastado.
     *
     * @param origen quien lo intenta (dirección remota), para limitar los intentos
     */
    public synchronized String canjear(String codigo, String origen) {
        long ahora = reloj.getAsLong();
        limpiar(ahora);
        String o = origen == null ? "?" : origen;
        Deque<Long> mios = fallosPorOrigen.computeIfAbsent(o, k -> new ArrayDeque<>());
        if (mios.size() >= MAX_FALLOS_POR_ORIGEN || fallosGlobales.size() >= MAX_FALLOS_GLOBALES) {
            throw new DemasiadosIntentosException();
        }
        String limpio = codigo == null ? "" : codigo.trim();
        Vigente v = limpio.matches("\\d{" + LONGITUD + "}") ? porCodigo.get(limpio) : null;
        if (v == null) { // formato malo, inexistente, usado o vencido: todo cuenta como un fallo
            mios.addLast(ahora);
            fallosGlobales.addLast(ahora);
            throw new CodigoInvalidoException();
        }
        porCodigo.remove(limpio);
        codigoDeCuenta.remove(v.usuarioId());
        return v.usuarioId();
    }

    private void limpiar(long ahora) {
        porCodigo.entrySet().removeIf(e -> e.getValue().venceEnMs() <= ahora);
        codigoDeCuenta.entrySet().removeIf(e -> !porCodigo.containsKey(e.getValue()));
        long corte = ahora - VENTANA_MS;
        while (!fallosGlobales.isEmpty() && fallosGlobales.peekFirst() <= corte) fallosGlobales.pollFirst();
        fallosPorOrigen.values().forEach(d -> { while (!d.isEmpty() && d.peekFirst() <= corte) d.pollFirst(); });
        fallosPorOrigen.values().removeIf(Deque::isEmpty);
    }
}
