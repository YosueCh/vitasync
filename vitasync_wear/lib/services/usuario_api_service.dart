import 'dart:convert';

import 'package:http/http.dart' as http;

import '../config/configuracion_servidor.dart';
import '../models/usuario.dart';

/// Cliente HTTP hacia `vitasync-backend` (`GET /api/usuarios`) — el
/// mismo listado de cuentas que administra "Gestión de Usuarios" en el
/// sitio web (Práctica 13). Se usa para que, al entrar al reloj, se
/// elija de cuál cuenta son los datos de salud que va a mostrar/
/// sincronizar, en vez de compartir un solo dispositivo global.
///
/// La dirección sale de [ConfiguracionServidor] (la misma que usa la sincronización), no de un valor fijo: con un reloj físico el
/// servidor es la IP de la PC, no `10.0.2.2` (que solo existe en el emulador).
class UsuarioApiService {
  UsuarioApiService({AlmacenConfiguracion? almacen, http.Client? cliente, Duration tiempoLimite = const Duration(seconds: 4)})
      : _almacen = almacen ?? AlmacenSeguro(),
        _cliente = cliente ?? http.Client(),
        _timeout = tiempoLimite;

  final AlmacenConfiguracion _almacen;
  final http.Client _cliente;
  final Duration _timeout;

  Future<List<Usuario>> listar() async {
    final c = await _almacen.cargar();
    try {
      final resp = await _cliente.get(
        Uri.parse('http://${c.host}:${c.puerto}/api/usuarios'),
        headers: {if (c.tieneClave) 'X-Clave-Dispositivo': c.clave},
      ).timeout(_timeout);
      if (resp.statusCode == 200) {
        final lista = jsonDecode(resp.body) as List<dynamic>;
        return lista.map((e) => Usuario.fromJson(e as Map<String, dynamic>)).where((u) => u.habilitado).toList();
      }
    } catch (_) {
      // Backend no disponible: la pantalla que llama esto muestra el error.
    }
    return [];
  }
}
