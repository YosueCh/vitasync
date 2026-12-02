// Rúbrica D: emparejar el reloj con un código de 6 dígitos desde la app del celular.
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:vitasync_mobile/models/estado_firmware.dart';
import 'package:vitasync_mobile/screens/dispositivo_screen.dart';
import 'package:vitasync_mobile/services/api_cliente.dart';
import 'package:vitasync_mobile/services/firmware_repository.dart';
import 'package:vitasync_mobile/services/salud_repository.dart';

http.Response _json(Object cuerpo, [int estado = 200]) =>
    http.Response(jsonEncode(cuerpo), estado, headers: {'content-type': 'application/json; charset=utf-8'});

class _Reloj implements FirmwareRepository, VinculaRelojes, EmparejaRelojes {
  _Reloj({this.puedeVincular = true});
  final _base = MuestraFirmwareRepository();
  int pedidos = 0;

  @override
  final bool puedeVincular;
  @override
  Future<EstadoFirmware> obtenerEstado() => _base.obtenerEstado();
  @override
  Future<EstadoFirmware> solicitarActualizacion() => _base.solicitarActualizacion();
  @override
  Future<ClaveDeReloj?> vincularReloj() async => null;
  @override
  Future<CodigoEmparejamiento?> codigoDeEmparejamiento() async {
    pedidos++;
    return const CodigoEmparejamiento(codigo: '123456', venceEnSeg: 300);
  }
}

Future<void> _abrir(WidgetTester t, FirmwareRepository f) async {
  t.view.physicalSize = const Size(390 * 3, 844 * 3);
  t.view.devicePixelRatio = 3;
  addTearDown(t.view.reset);
  await t.pumpWidget(MaterialApp(home: Scaffold(body: DispositivoScreen(repositorio: const MuestraSaludRepository(), firmware: f))));
  await t.pumpAndSettle();
}

void main() {
  group('HttpFirmwareRepository.codigoDeEmparejamiento', () {
    test('POST /smartwatch/emparejar con la cuenta; entiende el código y su vigencia', () async {
      late http.Request visto;
      final repo = HttpFirmwareRepository(
        usuarioId: 'cuenta-1',
        puedeVincular: true,
        api: ApiCliente(baseUrl: 'http://x/api', cliente: MockClient((r) async {
          visto = r;
          return _json({'codigo': '042913', 'venceEnSeg': 300});
        })),
      );
      final c = await repo.codigoDeEmparejamiento();

      expect(visto.method, 'POST');
      expect(visto.url.path, '/api/smartwatch/emparejar');
      expect(visto.url.queryParameters['usuarioId'], 'cuenta-1');
      expect(c!.codigo, '042913');
      expect(c.venceEnSeg, 300);
      expect(c.formateado, '042 913');
    });

    test('una respuesta sin código no se toma como válida', () async {
      final repo = HttpFirmwareRepository(usuarioId: 'c', api: ApiCliente(baseUrl: 'http://x/api', cliente: MockClient((_) async => _json({'otra': 1}))));
      expect(await repo.codigoDeEmparejamiento(), isNull);
    });

    test('401, 403 y 503 llegan como ApiException con mensaje claro (no excepciones crudas)', () async {
      for (final estado in [401, 403, 503]) {
        final repo = HttpFirmwareRepository(usuarioId: 'c', api: ApiCliente(baseUrl: 'http://x/api', cliente: MockClient((_) async => _json({'error': 'x'}, estado))));
        await expectLater(repo.codigoDeEmparejamiento(), throwsA(isA<ApiException>()), reason: 'HTTP $estado');
      }
    });

    test('el código mal formado se muestra tal cual', () {
      expect(const CodigoEmparejamiento(codigo: '12', venceEnSeg: 1).formateado, '12');
    });
  });

  group('Pantalla de Dispositivo', () {
    testWidgets('con servidor que exige clave aparece «Emparejar reloj con código»; al pulsarlo se ve el código de 6 dígitos y su vigencia', (t) async {
      final reloj = _Reloj();
      await _abrir(t, reloj);

      expect(find.byKey(const Key('btn-emparejar-reloj')), findsOneWidget);
      await t.tap(find.byKey(const Key('btn-emparejar-reloj')));
      await t.pumpAndSettle();

      expect(reloj.pedidos, 1);
      expect(find.text('123 456'), findsOneWidget);
      expect(find.textContaining('Vale 5 minutos'), findsOneWidget);
      await t.tap(find.text('Listo'));
      await t.pumpAndSettle();
      expect(find.text('123 456'), findsNothing);
    });

    testWidgets('sin exigencia de clave (modo local) no se ofrece emparejar', (t) async {
      await _abrir(t, _Reloj(puedeVincular: false));
      expect(find.byKey(const Key('btn-emparejar-reloj')), findsNothing);
    });

    testWidgets('un repositorio que no sabe emparejar (muestra) no muestra el botón', (t) async {
      await _abrir(t, MuestraFirmwareRepository());
      expect(find.byKey(const Key('btn-emparejar-reloj')), findsNothing);
    });
  });
}
