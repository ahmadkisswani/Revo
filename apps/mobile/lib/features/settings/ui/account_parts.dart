import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';

import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../../people/ui/open_person.dart';
import 'settings_parts.dart';

/// Settings › Your interests, like the website's Interests: what Revo thinks you like, and Reset.
class InterestsScreen extends StatelessWidget {
  const InterestsScreen({super.key});

  @override
  Widget build(BuildContext context) => SettingsPartScreen(
        title: context.l.interestsTitle,
        child: LoadView<List<String>>(
          load: (s) => s.account.interests(),
          builder: (context, tags, reload) => _Interests(tags: tags, reload: reload),
        ),
      );
}

/// "sunday run" → "Sunday Run", like the website (each word's first letter).
String titleWords(String tag) =>
    tag.replaceAllMapped(RegExp(r'(^|[^\p{L}\p{N}_])(\p{L})', unicode: true), (m) => '${m[1]}${m[2]!.toUpperCase()}');

class _Interests extends StatefulWidget {
  const _Interests({required this.tags, required this.reload});

  final List<String> tags;
  final Future<void> Function() reload;

  @override
  State<_Interests> createState() => _InterestsState();
}

class _InterestsState extends State<_Interests> {
  bool _confirm = false;
  bool _busy = false;
  bool _done = false;

  Future<void> _reset() async {
    setState(() => _busy = true);
    try {
      await AppScope.of(context).account.resetInterests();
      if (mounted) setState(() => _done = true);
      await widget.reload();
    } on Object {
      // The tags stay as they were.
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _confirm = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final tags = _done ? const <String>[] : widget.tags;
    return ListView(
      padding: partPadding,
      children: [
        Hint(l.interestsText),
        const SizedBox(height: RevoSpace.s3),
        if (tags.isEmpty) Text(l.interestsEmpty),
        if (tags.isNotEmpty)
          Wrap(
            spacing: RevoSpace.s2,
            runSpacing: RevoSpace.s2,
            children: [for (final tag in tags) Chip(label: UserText(titleWords(tag)))],
          ),
        if (_done) ...[
          const SizedBox(height: RevoSpace.s3),
          Text(l.interestsResetDone, key: const Key('interests.done')),
        ],
        const SizedBox(height: RevoSpace.s4),
        if (_confirm) ...[
          Text(l.interestsResetConfirm),
          const SizedBox(height: RevoSpace.s3),
          FilledButton(
            key: const Key('interests.resetYes'),
            onPressed: _busy ? null : _reset,
            style: FilledButton.styleFrom(backgroundColor: context.revo.danger, foregroundColor: context.revo.onDanger),
            child: Text(l.interestsReset),
          ),
          const SizedBox(height: RevoSpace.s2),
          OutlinedButton(onPressed: () => setState(() => _confirm = false), child: Text(l.appCancel)),
        ] else
          OutlinedButton(
            key: const Key('interests.reset'),
            onPressed: () => setState(() => _confirm = true),
            child: Text(l.interestsReset),
          ),
      ],
    );
  }
}

/// Settings › Blocked, like the website's BlockedPeople: everyone you blocked, with Unblock.
class BlockedScreen extends StatelessWidget {
  const BlockedScreen({super.key});

  @override
  Widget build(BuildContext context) => SettingsPartScreen(
        title: context.l.blockedTitle,
        child: LoadView<List<PersonSummary>>(
          load: (s) => s.account.blocked(),
          builder: (context, people, _) => _Blocked(people: people),
        ),
      );
}

class _Blocked extends StatefulWidget {
  const _Blocked({required this.people});

  final List<PersonSummary> people;

  @override
  State<_Blocked> createState() => _BlockedState();
}

class _BlockedState extends State<_Blocked> {
  late List<PersonSummary> _people = widget.people;
  final _busy = <String>{};

  Future<void> _unblock(PersonSummary person) async {
    setState(() => _busy.add(person.id));
    try {
      await AppScope.of(context).people.block(person.id, blocking: false);
      if (mounted) setState(() => _people = _people.where((p) => p.id != person.id).toList());
    } on Object {
      // Still blocked; the button comes back.
    } finally {
      if (mounted) setState(() => _busy.remove(person.id));
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    return ListView(
      padding: partPadding,
      children: [
        Hint(l.blockedIntro),
        const SizedBox(height: RevoSpace.s3),
        if (_people.isEmpty)
          Hint(l.blockedNone)
        else
          RevoCard(
            child: Column(
              children: [
                for (final person in _people)
                  ListTile(
                    key: Key('blocked.${person.id}'),
                    leading: Avatar(name: person.displayName, url: person.avatarUrl, size: 36),
                    title: UserText(person.displayName),
                    onTap: () => openPerson(context, person.id),
                    trailing: OutlinedButton(
                      key: Key('blocked.${person.id}.unblock'),
                      onPressed: _busy.contains(person.id) ? null : () => _unblock(person),
                      child: Text(l.blockedUnblock),
                    ),
                  ),
              ],
            ),
          ),
      ],
    );
  }
}

/// Where the phone keeps the file: the app's own Files folder on iPhone (shown in the Files
/// app), the app's folder on Android.
typedef SaveFile = Future<String> Function(String name, String content);

Future<String> saveToPhone(String name, String content) async {
  final dir = Platform.isAndroid
      ? (await getExternalStorageDirectory() ?? await getApplicationDocumentsDirectory())
      : await getApplicationDocumentsDirectory();
  final file = File('${dir.path}/$name');
  await file.writeAsString(content);
  return file.path;
}

/// Settings › Download my data (ADR 0042), like the website: what's in the file, then one button.
class DownloadDataScreen extends StatefulWidget {
  const DownloadDataScreen({super.key, this.save = saveToPhone});

  final SaveFile save;

  @override
  State<DownloadDataScreen> createState() => _DownloadDataScreenState();
}

class _DownloadDataScreenState extends State<DownloadDataScreen> {
  bool _busy = false;
  String? _saved;
  String? _problem;

  Future<void> _download() async {
    final l = context.l;
    final services = AppScope.of(context);
    setState(() {
      _busy = true;
      _saved = null;
      _problem = null;
    });
    try {
      final content = await services.account.exportData();
      final day = services.now().toUtc().toIso8601String().substring(0, 10);
      final path = await widget.save('revo-data-$day.json', content);
      if (mounted) setState(() => _saved = path);
    } on Object catch (error) {
      if (mounted) setState(() => _problem = errorText(l, error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    return SettingsPartScreen(
      title: l.dataTitle,
      child: ListView(
        padding: partPadding,
        children: [
          Text(l.dataIntro),
          const SizedBox(height: RevoSpace.s3),
          Hint(l.dataNotIncluded),
          const SizedBox(height: RevoSpace.s4),
          FilledButton(
            key: const Key('data.download'),
            onPressed: _busy ? null : _download,
            child: Text(_busy ? l.mobileDataSaving : l.dataDownload),
          ),
          if (_saved != null) ...[
            const SizedBox(height: RevoSpace.s3),
            SelectableText(l.mobileDataSaved(_saved!), key: const Key('data.saved')),
          ],
          if (_problem != null) ...[const SizedBox(height: RevoSpace.s3), FormMessage(_problem!)],
        ],
      ),
    );
  }
}
