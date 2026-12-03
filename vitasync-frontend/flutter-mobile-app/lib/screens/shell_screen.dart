import 'package:flutter/material.dart';

import '../models/mensaje_chat.dart';
import '../models/usuario.dart';
import '../services/api_cliente.dart';
import '../services/chat_repository.dart';
import '../services/contactos_repository.dart';
import '../services/enlace_invitacion.dart';
import '../services/firmware_repository.dart';
import '../services/metas_repository.dart';
import '../services/roles_repository.dart';
import '../services/salud_repository.dart';
import '../services/usuario_repository.dart';
import 'chat_screen.dart';
import 'contactos_screen.dart';
import 'dispositivo_screen.dart';
import 'resumen_screen.dart';
import 'roles_screen.dart';

/// Estructura de la app ya autenticada: barra superior y navegación inferior
/// entre "Resumen", "Dispositivo" y "Chat" (médico-paciente, Práctica 6).
class ShellScreen extends StatefulWidget {
  const ShellScreen({
    super.key,
    required this.cuenta,
    required this.repositorio,
    required this.firmware,
    required this.chat,
    required this.usuarios,
    required this.onCerrarSesion,
    this.esAdmin = false,
    this.rolChat,
    this.intervaloSondeo,
    this.intervaloChat,
    this.contactos,
    this.metasDe,
    this.roles,
    this.invitacion,
  });

  final Usuario cuenta;
  final SaludRepository repositorio;
  final FirmwareRepository firmware;
  final ChatRepository chat;
  final UsuarioRepository usuarios;
  final VoidCallback onCerrarSesion;

  /// Rol fijo en el chat según la cuenta (null = sin sesión: se elige a mano).
  final RolChat? rolChat;

  /// Solo el administrador ve la pestaña «Roles» (los demás roles se obtienen con un código de invitación).
  final bool esAdmin;

  bool get verRoles => roles != null && esAdmin;

  /// Contactos de emergencia (Actividad 1). Si es null no se muestra la pestaña.
  final ContactosRepository? contactos;

  /// Metas de una cuenta (Práctica 9). [medico] = quien guarda es el médico. null = sin metas editables.
  final MetasRepository Function(String cuentaId, {bool medico})? metasDe;

  /// Asignación de roles (Práctica 7, solo con la seguridad activa; el servidor deja pasar solo al administrador).
  final RolesRepository? roles;

  /// Cada cuánto se refrescan las pantallas. null desactiva el sondeo.
  final Duration? intervaloSondeo;

  /// Cada cuánto el chat pide mensajes nuevos. null desactiva el sondeo.
  final Duration? intervaloChat;

  /// Código de invitación que llegó por un enlace (Práctica 7): al entrar se abre el canje con el código ya escrito.
  final InvitacionPendiente? invitacion;

  @override
  State<ShellScreen> createState() => _ShellScreenState();
}

class _ShellScreenState extends State<ShellScreen> {
  int _indice = 0;

  @override
  void initState() {
    super.initState();
    widget.invitacion?.addListener(_alLlegarInvitacion);
    // Un enlace que llegó antes de entrar (arranque en frío): se atiende al terminar el primer cuadro.
    WidgetsBinding.instance.addPostFrameCallback((_) => _alLlegarInvitacion());
  }

  @override
  void dispose() {
    widget.invitacion?.removeListener(_alLlegarInvitacion);
    super.dispose();
  }

  void _alLlegarInvitacion() {
    if (!mounted || widget.roles == null) return;
    final codigo = widget.invitacion?.consumir();
    if (codigo != null) _canjearCodigo(prellenado: codigo);
  }

  /// Canjea un código de invitación: el servidor cambia el rol de la persona; lo adopta al renovar su sesión.
  Future<void> _canjearCodigo({String? prellenado}) async {
    // No se libera a mano: el diálogo sigue en pantalla unos instantes al cerrarse y usaría un controlador ya liberado.
    final controlador = TextEditingController(text: prellenado);
    final codigo = await showDialog<String>(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text('Código de invitación'),
        content: TextField(
          key: const Key('campo-codigo'),
          controller: controlador,
          textCapitalization: TextCapitalization.characters,
          decoration: const InputDecoration(labelText: 'Código de 8 caracteres'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancelar')),
          FilledButton(
            key: const Key('canjear-codigo'),
            onPressed: () => Navigator.pop(context, controlador.text),
            child: const Text('Canjear'),
          ),
        ],
      ),
    );
    if (codigo == null || codigo.trim().isEmpty || !mounted) return;
    String mensaje;
    try {
      final rol = await widget.roles!.canjear(codigo);
      mensaje = 'Listo: ahora eres ${rolesAsignables[rol] ?? rol}. Cierra sesión y vuelve a entrar para que se aplique.';
    } on ApiException catch (e) {
      mensaje = e.mensaje;
    }
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(mensaje)));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('VitaSync'),
            Text(
              widget.cuenta.nombreCompleto,
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
        actions: [
          if (widget.roles != null)
            IconButton(
              key: const Key('tengo-codigo'),
              onPressed: _canjearCodigo,
              icon: const Icon(Icons.vpn_key_outlined),
              tooltip: 'Tengo un código de invitación',
            ),
          IconButton(
            onPressed: widget.onCerrarSesion,
            icon: const Icon(Icons.logout),
            tooltip: 'Cerrar sesión',
          ),
        ],
      ),
      body: IndexedStack(
        index: _indice,
        children: [
          ResumenScreen(
            repositorio: widget.repositorio,
            intervalo: widget.intervaloSondeo,
            metas: widget.metasDe?.call(widget.cuenta.id),
          ),
          DispositivoScreen(
            repositorio: widget.repositorio,
            firmware: widget.firmware,
            intervalo: widget.intervaloSondeo,
          ),
          ChatScreen(
            rolFijo: widget.rolChat,
            cuenta: widget.cuenta,
            chat: widget.chat,
            usuarios: widget.usuarios,
            intervalo: widget.intervaloChat,
            metasDe: widget.metasDe,
          ),
          if (widget.contactos != null) ContactosScreen(repositorio: widget.contactos!),
          if (widget.verRoles) RolesScreen(repositorio: widget.roles!),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _indice,
        onDestinationSelected: (i) => setState(() => _indice = i),
        destinations: [
          const NavigationDestination(icon: Icon(Icons.favorite_border), label: 'Resumen'),
          const NavigationDestination(icon: Icon(Icons.watch), label: 'Dispositivo'),
          const NavigationDestination(icon: Icon(Icons.chat_bubble_outline), label: 'Chat'),
          if (widget.contactos != null)
            const NavigationDestination(icon: Icon(Icons.contact_phone_outlined), label: 'Contactos'),
          if (widget.verRoles)
            const NavigationDestination(icon: Icon(Icons.admin_panel_settings_outlined), label: 'Roles'),
        ],
      ),
    );
  }
}
