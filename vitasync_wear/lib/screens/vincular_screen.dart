import 'package:flutter/material.dart';

import '../config/configuracion_servidor.dart';
import '../services/emparejamiento_api.dart';
import '../services/smartwatch_api_service.dart';

/// «Vincular con código»: la persona pide un código en la app del celular (Dispositivo → Emparejar reloj con código) y lo escribe aquí.
/// El reloj recibe la cuenta y su clave de dispositivo y los guarda: no hace falta teclear identificadores largos ni tener sesión de
/// correo en el reloj, y funciona con la seguridad del servidor encendida.
class VincularScreen extends StatefulWidget {
  const VincularScreen({super.key, required this.api, EmparejamientoApi? emparejamiento}) : _emparejamiento = emparejamiento;

  final SmartwatchApiService api;
  final EmparejamientoApi? _emparejamiento;

  @override
  State<VincularScreen> createState() => _VincularScreenState();
}

class _VincularScreenState extends State<VincularScreen> {
  late final EmparejamientoApi _emparejamiento = widget._emparejamiento ?? EmparejamientoApi();
  final _host = TextEditingController();
  final _puerto = TextEditingController();
  final _codigo = TextEditingController();
  String? _error;
  bool _trabajando = false;
  ConfiguracionServidor? _actual;

  @override
  void initState() {
    super.initState();
    widget.api.configuracion().then((c) {
      if (!mounted) return;
      setState(() {
        _actual = c;
        _host.text = c.host;
        _puerto.text = '${c.puerto}';
      });
    });
  }

  @override
  void dispose() {
    _host.dispose();
    _puerto.dispose();
    _codigo.dispose();
    super.dispose();
  }

  Future<void> _vincular() async {
    final errorServidor = ConfiguracionServidor.validar(_host.text, _puerto.text);
    final errorCodigo = EmparejamientoApi.validarCodigo(_codigo.text);
    if (errorServidor != null || errorCodigo != null) {
      setState(() => _error = errorServidor ?? errorCodigo);
      return;
    }
    setState(() {
      _trabajando = true;
      _error = null;
    });
    try {
      final host = _host.text.trim();
      final puerto = int.parse(_puerto.text.trim());
      final cuenta = await _emparejamiento.canjear(host: host, puerto: puerto, codigo: _codigo.text);
      await widget.api.guardarConfiguracion((_actual ?? ConfiguracionServidor.predeterminada()).copiar(
        host: host,
        puerto: puerto,
        clave: cuenta.clave,
        usuarioId: cuenta.usuarioId,
        nombre: cuenta.nombre,
      ));
      if (mounted) Navigator.pop(context, cuenta);
    } on ErrorEmparejamiento catch (e) {
      if (mounted) setState(() => _error = e.mensaje);
    } finally {
      if (mounted) setState(() => _trabajando = false);
    }
  }

  Widget _campo(String clave, TextEditingController c, String etiqueta, {TextInputType? tipo, int? maxLen}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: TextField(
          key: Key(clave),
          controller: c,
          keyboardType: tipo,
          maxLength: maxLen,
          style: const TextStyle(fontSize: 11),
          decoration: InputDecoration(labelText: etiqueta, isDense: true, counterText: '', labelStyle: const TextStyle(fontSize: 9)),
        ),
      );

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 26, vertical: 14),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text('Vincular con código', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold)),
              const SizedBox(height: 2),
              const Text('En el celular: Dispositivo → Emparejar reloj con código', textAlign: TextAlign.center, style: TextStyle(fontSize: 7, color: Colors.white54)),
              const SizedBox(height: 4),
              _campo('vincular-host', _host, 'IP del servidor', tipo: TextInputType.url),
              _campo('vincular-puerto', _puerto, 'Puerto', tipo: TextInputType.number),
              _campo('vincular-codigo', _codigo, 'Código de 4 dígitos', tipo: TextInputType.number, maxLen: 4),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(_error!, key: const Key('error-vincular'), textAlign: TextAlign.center, style: const TextStyle(fontSize: 8, color: Colors.redAccent)),
                ),
              const SizedBox(height: 6),
              SizedBox(
                height: 26,
                child: ElevatedButton(
                  key: const Key('btn-vincular'),
                  onPressed: _trabajando ? null : _vincular,
                  child: Text(_trabajando ? 'Vinculando…' : 'Vincular', style: const TextStyle(fontSize: 10)),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
