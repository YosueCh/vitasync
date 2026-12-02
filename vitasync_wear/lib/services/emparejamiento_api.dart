import 'dart:convert';

import 'package:http/http.dart' as http;

import '../config/configuracion_servidor.dart';

/// La cuenta a la que quedó emparejado este reloj.
class CuentaEmparejada {
  const CuentaEmparejada({required this.usuarioId, required this.nombre, required this.clave});

  final String usuarioId;
  final String nombre;

  /// Clave de dispositivo: el servidor solo la entrega una vez, al canjear el código.
  final String clave;
}

/// Error legible al emparejar (código mal escrito, vencido, demasiados intentos, sin red…).
class ErrorEmparejamiento implements Exception {
  const ErrorEmparejamiento(this.mensaje);
  final String mensaje;
  @override
  String toString() => mensaje;
}

/// Canjea el código de 6 dígitos que la app del celular muestra («Emparejar reloj con código») por la cuenta y la clave de dispositivo.
/// Es la ÚNICA llamada que el reloj hace sin credenciales: el servidor la deja pasar porque el código es de un solo uso, dura 5 minutos y
/// bloquea los intentos fallidos repetidos (HTTP 429).
class EmparejamientoApi {
  EmparejamientoApi({http.Client? cliente, Duration tiempoLimite = const Duration(seconds: 40)})
      : _cliente = cliente ?? http.Client(),
        _timeout = tiempoLimite;

  final http.Client _cliente;
  final Duration _timeout;

  /// Un código son exactamente 6 dígitos.
  static String? validarCodigo(String codigo) =>
      RegExp(r'^\d{6}$').hasMatch(codigo.trim()) ? null : 'El código tiene 6 dígitos.';

  Future<CuentaEmparejada> canjear({required String host, required int puerto, required String codigo}) async {
    final error = validarCodigo(codigo);
    if (error != null) throw ErrorEmparejamiento(error);
    final http.Response r;
    try {
      r = await _cliente
          .post(
            Uri.parse('${ConfiguracionServidor.origenDe(host, puerto)}/api/smartwatch/emparejar/canjear'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'codigo': codigo.trim()}),
          )
          .timeout(_timeout);
    } catch (_) {
      throw ErrorEmparejamiento('No se pudo conectar a $host:$puerto. Revisa la dirección y la conexión (con un servidor público el primer intento puede tardar un minuto).');
    }
    Map<String, dynamic>? cuerpo;
    try {
      final d = jsonDecode(utf8.decode(r.bodyBytes));
      cuerpo = d is Map<String, dynamic> ? d : null;
    } on FormatException {
      cuerpo = null;
    }
    if (r.statusCode == 200 && cuerpo != null) {
      final id = cuerpo['usuarioId'], clave = cuerpo['claveDispositivo'];
      if (id is String && id.isNotEmpty && clave is String && clave.isNotEmpty) {
        return CuentaEmparejada(usuarioId: id, nombre: (cuerpo['nombreCompleto'] as String?) ?? '', clave: clave);
      }
      throw const ErrorEmparejamiento('El servidor respondió algo que no se entiende.');
    }
    final mensaje = cuerpo?['error'];
    if (r.statusCode == 429) throw ErrorEmparejamiento(mensaje is String ? mensaje : 'Demasiados intentos. Espera unos minutos.');
    if (r.statusCode == 400 && mensaje is String) throw ErrorEmparejamiento(mensaje);
    if (r.statusCode == 503) throw const ErrorEmparejamiento('El servidor no tiene Firebase configurado.');
    throw ErrorEmparejamiento('El servidor respondió ${r.statusCode}.');
  }
}
