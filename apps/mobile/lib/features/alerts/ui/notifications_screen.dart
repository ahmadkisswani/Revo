import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../l10n/gen/app_localizations.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../data/alert_models.dart';
import '../data/push_controller.dart';

String _kindLabel(AppLocalizations l, String kind) => switch (kind) {
      'messages' => l.pushKindMessages,
      'comments' => l.pushKindComments,
      'likes' => l.pushKindLikes,
      'follows' => l.pushKindFollows,
      _ => l.pushKindGroups,
    };

/// Settings → Notifications, like the website's NotificationsPanel (ADR 0032, 0080): the switch
/// for this phone (the permission dialog comes only when it is turned on), what to be told about,
/// quiet hours, and the privacy line.
class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    final push = AppScope.of(context).push;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) push.load();
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final push = AppScope.of(context).push;
    return Scaffold(
      appBar: AppBar(title: Text(l.pushTitle)),
      body: ListenableBuilder(
        listenable: push,
        builder: (context, _) {
          final prefs = push.prefs;
          final prefsError = push.prefsError;
          if (prefs == null && prefsError != null) {
            return ErrorView(message: errorText(l, prefsError), onRetry: push.load);
          }
          return ListView(
            key: const Key('notifications.list'),
            padding: const EdgeInsets.all(RevoSpace.s4),
            children: [
              _PhoneSwitch(push: push),
              if (push.failed != null) _Notice(text: _failedText(l, push.failed!)),
              const SizedBox(height: RevoSpace.s4),
              if (prefs == null)
                const Center(child: CircularProgressIndicator())
              else
                _Prefs(prefs: prefs, onChange: push.set),
              const SizedBox(height: RevoSpace.s4),
              Text(l.pushPrivacy, style: Theme.of(context).textTheme.bodySmall?.copyWith(color: context.revo.muted)),
            ],
          );
        },
      ),
    );
  }

  String _failedText(AppLocalizations l, String failed) => switch (failed) {
        'blocked' => l.pushBlocked,
        'notReady' => l.pushNotReady,
        _ => l.pushFailed,
      };
}

class _PhoneSwitch extends StatelessWidget {
  const _PhoneSwitch({required this.push});

  final PushController push;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    return switch (push.state) {
      PushState.loading => const SizedBox.shrink(),
      // This build has no push set up yet (ADR 0080).
      PushState.unavailable => _Notice(text: l.pushNotReady),
      PushState.blocked => push.failed == 'blocked' ? const SizedBox.shrink() : _Notice(text: l.pushBlocked),
      PushState.on || PushState.off => RevoCard(
          child: SwitchListTile.adaptive(
            key: const Key('notifications.phone'),
            value: push.state == PushState.on,
            onChanged: push.busy ? null : push.turn,
            title: Text(l.pushOnThisPhone, style: const TextStyle(fontWeight: FontWeight.w700)),
            subtitle: Text(push.state == PushState.on ? l.pushOnText : l.pushOffText),
          ),
        ),
    };
  }
}

class _Prefs extends StatelessWidget {
  const _Prefs({required this.prefs, required this.onChange});

  final PushPrefs prefs;
  final Future<void> Function(Map<String, Object> change) onChange;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final theme = Theme.of(context);
    final hours = [for (var h = 0; h < 24; h++) DropdownMenuItem(value: h, child: Text('$h:00'))];
    return RevoCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsetsDirectional.fromSTEB(RevoSpace.s4, RevoSpace.s3, RevoSpace.s4, 0),
            child: Text(l.pushTellMe, style: theme.textTheme.titleSmall),
          ),
          for (final kind in PushPrefs.kinds)
            SwitchListTile.adaptive(
              key: Key('notifications.$kind'),
              value: prefs.kind(kind),
              onChanged: (on) => onChange({kind: on}),
              title: Text(_kindLabel(l, kind)),
            ),
          SwitchListTile.adaptive(
            key: const Key('notifications.quiet'),
            value: prefs.quiet,
            onChanged: (on) => onChange({'quiet': on}),
            title: Text(l.pushQuiet),
            subtitle: Text(l.pushQuietText),
          ),
          if (prefs.quiet)
            Padding(
              padding: const EdgeInsets.fromLTRB(RevoSpace.s4, 0, RevoSpace.s4, RevoSpace.s3),
              child: Wrap(
                spacing: RevoSpace.s3,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(l.pushFrom),
                  DropdownButton<int>(
                    key: const Key('notifications.from'),
                    value: prefs.quietFrom,
                    items: hours,
                    onChanged: (h) => h == null ? null : onChange({'quietFrom': h}),
                  ),
                  Text(l.pushTo),
                  DropdownButton<int>(
                    key: const Key('notifications.to'),
                    value: prefs.quietTo,
                    items: hours,
                    onChanged: (h) => h == null ? null : onChange({'quietTo': h}),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    return Padding(
      padding: const EdgeInsets.only(top: RevoSpace.s2),
      child: Semantics(
        liveRegion: true,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.all(RevoSpace.s3),
          decoration: BoxDecoration(
            color: c.paperRaised,
            border: Border.all(color: c.line),
            borderRadius: BorderRadius.circular(RevoRadius.m),
          ),
          child: Text(text, style: TextStyle(color: c.ink)),
        ),
      ),
    );
  }
}
