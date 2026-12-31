import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../data/settings_repository.dart';
import 'settings_parts.dart';

/// Settings › Devices: where I am signed in (GET /auth/devices), sign out one of them
/// (DELETE /auth/devices/:id), or all the others. The website has no such screen yet.
class DevicesScreen extends StatelessWidget {
  const DevicesScreen({super.key});

  @override
  Widget build(BuildContext context) => SettingsPartScreen(
        title: context.l.mobileDevicesTitle,
        child: LoadView<List<SignedInDevice>>(
          load: (s) => s.account.devices(),
          builder: (context, devices, reload) => _DevicesList(devices: devices, reload: reload),
        ),
      );
}

class _DevicesList extends StatefulWidget {
  const _DevicesList({required this.devices, required this.reload});

  final List<SignedInDevice> devices;
  final Future<void> Function() reload;

  @override
  State<_DevicesList> createState() => _DevicesListState();
}

class _DevicesListState extends State<_DevicesList> {
  bool _busy = false;
  String? _problem;

  Future<void> _signOut(List<SignedInDevice> which) async {
    final l = context.l;
    final account = AppScope.of(context).account;
    setState(() {
      _busy = true;
      _problem = null;
    });
    // One at a time; a failure doesn't stop the rest. Then say how many are still signed in.
    var failed = 0;
    Object? lastError;
    for (final device in which) {
      try {
        await account.revokeDevice(device.id);
      } on Object catch (error) {
        failed++;
        lastError = error;
      }
    }
    if (mounted) {
      setState(() {
        _busy = false;
        if (failed > 0) {
          _problem = which.length == 1 ? errorText(l, lastError!) : l.mobileDevicesFailed('$failed');
        }
      });
    }
    await widget.reload();
  }

  Future<void> _askOne(SignedInDevice device) async {
    final l = context.l;
    final sure = await askSure(context,
        title: l.mobileDevicesSignOut,
        text: l.mobileDevicesAsk(device.name),
        yes: l.mobileDevicesSignOut,
        yesKey: const Key('devices.signOutYes'));
    if (sure && mounted) await _signOut([device]);
  }

  Future<void> _askOthers(List<SignedInDevice> others) async {
    final l = context.l;
    final sure = await askSure(context,
        title: l.mobileDevicesSignOutOthers,
        text: l.mobileDevicesAskOthers,
        yes: l.mobileDevicesSignOutOthers,
        yesKey: const Key('devices.othersYes'));
    if (sure && mounted) await _signOut(others);
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final theme = Theme.of(context);
    final devices = [...widget.devices]..sort((a, b) => a.current == b.current ? 0 : (a.current ? -1 : 1));
    final others = devices.where((d) => !d.current).toList();
    return RefreshIndicator(
      onRefresh: widget.reload,
      child: ListView(
        padding: partPadding,
        children: [
          Hint(l.mobileDevicesIntro),
          const SizedBox(height: RevoSpace.s3),
          RevoCard(
            child: Column(
              children: [
                for (final device in devices)
                  ListTile(
                    key: Key('device.${device.id}'),
                    leading: Icon(device.app ? Icons.phone_iphone : Icons.language),
                    title: UserText(device.name),
                    subtitle: Text([
                      device.current ? l.mobileDevicesThis : (device.app ? l.mobileDevicesApp : l.mobileDevicesBrowser),
                      if (device.lastSeenAt != null) l.mobileDevicesLastSeen(mediumDate(l, device.lastSeenAt!)),
                    ].join(' · ')),
                    trailing: device.current
                        ? Icon(Icons.check_circle, color: context.revo.success)
                        : TextButton(
                            key: Key('device.${device.id}.signOut'),
                            onPressed: _busy ? null : () => _askOne(device),
                            style: TextButton.styleFrom(foregroundColor: context.revo.danger),
                            child: Text(l.mobileDevicesSignOut),
                          ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: RevoSpace.s4),
          if (others.isEmpty)
            Text(l.mobileDevicesOnlyThis, style: theme.textTheme.bodySmall)
          else
            OutlinedButton(
              key: const Key('devices.signOutOthers'),
              onPressed: _busy ? null : () => _askOthers(others),
              style: OutlinedButton.styleFrom(foregroundColor: context.revo.danger),
              child: Text(l.mobileDevicesSignOutOthers),
            ),
          if (_problem != null) ...[const SizedBox(height: RevoSpace.s3), FormMessage(_problem!)],
        ],
      ),
    );
  }
}
