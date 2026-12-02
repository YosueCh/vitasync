// Emparejar el reloj con un código de 6 dígitos: cliente, pantalla y persistencia de la cuenta.
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:smartwatch_auth/auth/usuario_activo.dart';
import 'package:smartwatch_auth/config/configuracion_servidor.dart';
import 'package:smartwatch_auth/screens/configuracion_screen.dart';
import 'package:smartwatch_auth/screens/vincular_screen.dart';
import 'package:smartwatch_auth/services/emparejamiento_api.dart';
import 'package:smartwatch_auth/services/sensores_reloj.dart';
import 'package:smartwatch_auth/services/smartwatch_api_service.dart';

http.Response _json(Object cuerpo, [int estado = 200]) =>
    http.Response(jsonEncode(cuerpo), estado, headers: {'content-type': 'application/json; charset=utf-8'});

const _ok = {'usuarioId': 'cuenta-9', 'nombreCompleto': 'Ana Torres', 'claveDispositivo': 'a1b2c3'};

class _SinSensores implements SensoresReloj {
  @override
  Future<EstadoSensores> estado() async => const EstadoSensores();
  @override
  Future<EstadoSensores> pedirPermisos() async => const EstadoSensores();
  @override
  Future<LecturaSensores> leer() async => const LecturaSensores();
}

SmartwatchApiService _api(AlmacenEnMemoria almacen) =>
    SmartwatchApiService(almacen: almacen, sensores: _SinSensores(), cliente: MockClient((_) async => http.Response('', 200)));

void main() {
  group('EmparejamientoApi.canjear', () {
    test('con el puerto 443 canjea por HTTPS contra el servidor público', () async {
      late http.Request visto;
      final api = EmparejamientoApi(cliente: MockClient((r) async {
        visto = r;
        return _json(_ok);
      }));
      await api.canjear(host: 'vitasync-api-28xe.onrender.com', puerto: 443, codigo: '123456');
      expect(visto.url.toString(), 'https://vitasync-api-28xe.onrender.com/api/smartwatch/emparejar/canjear');
    });

    test('éxito: manda el código al servidor indicado y entrega cuenta y clave', () async {
      late http.Request visto;
      final api = EmparejamientoApi(cliente: MockClient((r) async {
        visto = r;
        return _json(_ok);
      }));
      final c = await api.canjear(host: '192.168.100.73', puerto: 8081, codigo: ' 123456 ');

      expect(visto.url.toString(), 'http://192.168.100.73:8081/api/smartwatch/emparejar/canjear');
      expect(jsonDecode(visto.body), {'codigo': '123456'});
      expect(visto.headers.containsKey('Authorization'), isFalse, reason: 'el reloj no tiene sesión: la llamada va sin credenciales');
      expect((c.usuarioId, c.nombre, c.clave), ('cuenta-9', 'Ana Torres', 'a1b2c3'));
    });

    test('código con formato inválido: ni siquiera se llama al servidor', () async {
      final api = EmparejamientoApi(cliente: MockClient((_) async => fail('no debe llamar')));
      for (final malo in ['', '12345', '1234567', 'abcdef', '12 456']) {
        await expectLater(api.canjear(host: 'h', puerto: 1, codigo: malo), throwsA(isA<ErrorEmparejamiento>()), reason: '«$malo»');
      }
    });

    test('400: muestra el mensaje del servidor (código inválido o vencido)', () async {
      final api = EmparejamientoApi(cliente: MockClient((_) async => _json({'error': 'El código no es válido o ya venció. Pide uno nuevo en la app del celular.'}, 400)));
      await expectLater(
        api.canjear(host: 'h', puerto: 1, codigo: '123456'),
        throwsA(isA<ErrorEmparejamiento>().having((e) => e.mensaje, 'mensaje', contains('ya venció'))),
      );
    });

    test('429: demasiados intentos', () async {
      final api = EmparejamientoApi(cliente: MockClient((_) async => _json({'error': 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.'}, 429)));
      await expectLater(api.canjear(host: 'h', puerto: 1, codigo: '123456'), throwsA(isA<ErrorEmparejamiento>().having((e) => e.mensaje, 'mensaje', contains('Demasiados'))));
    });

    test('sin red: dice a qué dirección no llegó y qué revisar', () async {
      final api = EmparejamientoApi(cliente: MockClient((_) async => throw http.ClientException('x')));
      await expectLater(
        api.canjear(host: '10.9.9.9', puerto: 8081, codigo: '123456'),
        throwsA(isA<ErrorEmparejamiento>().having((e) => e.mensaje, 'mensaje', allOf(contains('10.9.9.9:8081'), contains('conexión')))),
      );
    });

    test('respuestas raras (HTML, JSON incompleto, 500, 503) no revientan: dan un error legible', () async {
      for (final r in [http.Response('<html>', 200), _json({'usuarioId': 'x'}), http.Response('', 500), http.Response('', 503)]) {
        final api = EmparejamientoApi(cliente: MockClient((_) async => r));
        await expectLater(api.canjear(host: 'h', puerto: 1, codigo: '123456'), throwsA(isA<ErrorEmparejamiento>()), reason: 'HTTP ${r.statusCode}');
      }
    });

    test('validarCodigo', () {
      expect(EmparejamientoApi.validarCodigo('000000'), isNull);
      expect(EmparejamientoApi.validarCodigo('12345'), isNotNull);
    });
  });

  group('Reloj emparejado: solo envía (mínimo privilegio)', () {
    test('un 401 al LEER con la clave no es una clave mala: el reloj pasa a «solo envía» y no muestra error', () async {
      UsuarioActivo.establecer('cuenta-9', 'Ana');
      addTearDown(UsuarioActivo.limpiar);
      final s = SmartwatchApiService(
        almacen: AlmacenEnMemoria(ConfiguracionServidor(host: 'h', puerto: 1, clave: 'k', usuarioId: 'cuenta-9')),
        sensores: _SinSensores(),
        cliente: MockClient((_) async => http.Response('', 401)),
      );
      expect(await s.obtenerMetricas(), isNull);
      expect(s.soloEscritura, isTrue);
      expect(s.ultimoError, isNull);
    });

    test('pero un 401 al ENVIAR sí es clave inválida y pide volver a vincular', () async {
      UsuarioActivo.establecer('cuenta-9', 'Ana');
      addTearDown(UsuarioActivo.limpiar);
      final s = SmartwatchApiService(
        almacen: AlmacenEnMemoria(ConfiguracionServidor(host: 'h', puerto: 1, clave: 'k', usuarioId: 'cuenta-9')),
        sensores: _SinSensores(),
        cliente: MockClient((_) async => http.Response('', 401)),
      );
      expect(await s.sincronizar(), isNull);
      expect(s.ultimoError, contains('vuelve a vincular'));
    });
  });

  group('ConfiguracionServidor con cuenta', () {
    test('tieneCuenta exige id Y clave; copiar conserva lo demás', () {
      final base = ConfiguracionServidor(host: 'h', puerto: 1, clave: '');
      expect(base.tieneCuenta, isFalse);
      final c = base.copiar(clave: 'k', usuarioId: 'u', nombre: 'Ana');
      expect(c.tieneCuenta, isTrue);
      expect(c.copiar(host: 'otro').nombre, 'Ana');
      expect(c.copiar(clave: '', usuarioId: '', nombre: '').tieneCuenta, isFalse);
    });
  });

  group('Pantallas', () {
    testWidgets('vincular: valida, y con un código bueno guarda servidor, clave y cuenta y regresa', (t) async {
      final almacen = AlmacenEnMemoria(ConfiguracionServidor(host: '10.0.2.2', puerto: 8081, clave: ''));
      Object? resultado;
      await t.pumpWidget(MaterialApp(
        home: Builder(
          builder: (c) => ElevatedButton(
            onPressed: () async => resultado = await Navigator.push<Object?>(
              c,
              MaterialPageRoute<Object?>(builder: (_) => VincularScreen(api: _api(almacen), emparejamiento: EmparejamientoApi(cliente: MockClient((_) async => _json(_ok))))),
            ),
            child: const Text('abrir'),
          ),
        ),
      ));
      await t.tap(find.text('abrir'));
      await t.pumpAndSettle();

      await t.tap(find.byKey(const Key('btn-vincular')));
      await t.pumpAndSettle();
      expect(find.byKey(const Key('error-vincular')), findsOneWidget, reason: 'falta el código');

      await t.enterText(find.byKey(const Key('vincular-host')), '192.168.100.73');
      await t.enterText(find.byKey(const Key('vincular-codigo')), '123456');
      await t.tap(find.byKey(const Key('btn-vincular')));
      await t.pumpAndSettle();

      final c = await almacen.cargar();
      expect((c.host, c.clave, c.usuarioId, c.nombre), ('192.168.100.73', 'a1b2c3', 'cuenta-9', 'Ana Torres'));
      expect((resultado as CuentaEmparejada).usuarioId, 'cuenta-9');
    });

    testWidgets('vincular: un código rechazado por el servidor muestra su mensaje y NO guarda nada', (t) async {
      final almacen = AlmacenEnMemoria(ConfiguracionServidor(host: 'h', puerto: 8081, clave: ''));
      await t.pumpWidget(MaterialApp(
        home: VincularScreen(api: _api(almacen), emparejamiento: EmparejamientoApi(cliente: MockClient((_) async => _json({'error': 'El código no es válido o ya venció.'}, 400)))),
      ));
      await t.pumpAndSettle();
      await t.enterText(find.byKey(const Key('vincular-codigo')), '999999');
      await t.tap(find.byKey(const Key('btn-vincular')));
      await t.pumpAndSettle();

      expect(find.textContaining('ya venció'), findsOneWidget);
      expect((await almacen.cargar()).tieneCuenta, isFalse);
    });

    testWidgets('configuración: ofrece «Vincular con código»; con cuenta vinculada la muestra y permite desvincular sin perder el servidor', (t) async {
      final almacen = AlmacenEnMemoria(ConfiguracionServidor(host: '192.168.100.73', puerto: 8081, clave: 'k', usuarioId: 'u', nombre: 'Ana Torres'));
      await t.pumpWidget(MaterialApp(home: ConfiguracionScreen(api: _api(almacen))));
      await t.pumpAndSettle();

      expect(find.byKey(const Key('abrir-vincular')), findsOneWidget);
      expect(find.text('Vinculado a: Ana Torres'), findsOneWidget);

      await t.ensureVisible(find.byKey(const Key('desvincular')));
      await t.tap(find.byKey(const Key('desvincular')));
      await t.pumpAndSettle();
      final c = await almacen.cargar();
      expect((c.tieneCuenta, c.host), (false, '192.168.100.73'));
    });
  });
}
