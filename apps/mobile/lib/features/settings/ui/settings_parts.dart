import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../l10n/gen/app_localizations.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/tokens.g.dart';

/// One Settings part on its own screen (the website's `/settings/<part>` on a phone).
class SettingsPartScreen extends StatelessWidget {
  const SettingsPartScreen({super.key, required this.title, required this.child});

  final String title;
  final Widget child;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(title), centerTitle: true),
        body: SafeArea(child: child),
      );
}

/// Loads something once (and again on "Try again" or [LoadViewState.reload]); shows a
/// spinner while loading and the error with Try again on failure.
class LoadView<T> extends StatefulWidget {
  const LoadView({super.key, required this.load, required this.builder});

  final Future<T> Function(AppServices services) load;
  final Widget Function(BuildContext context, T data, Future<void> Function() reload) builder;

  @override
  State<LoadView<T>> createState() => LoadViewState<T>();
}

class LoadViewState<T> extends State<LoadView<T>> {
  T? _data;
  Object? _error;
  bool _loading = true;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_started) {
      _started = true;
      reload();
    }
  }

  Future<void> reload() async {
    setState(() {
      _loading = _data == null;
      _error = null;
    });
    try {
      final data = await widget.load(AppScope.of(context));
      if (mounted) setState(() => _data = data);
    } on Object catch (error) {
      if (mounted) setState(() => _error = error);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final data = _data;
    if (data != null) return widget.builder(context, data, reload);
    if (_loading) return const Center(child: CircularProgressIndicator());
    return ErrorView(message: errorText(context.l, _error ?? 'failed'), onRetry: reload);
  }
}

/// The list padding every part uses.
const partPadding = EdgeInsets.all(RevoSpace.s4);

/// A muted hint line (the website's field__hint).
class Hint extends StatelessWidget {
  const Hint(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) => Text(text, style: Theme.of(context).textTheme.bodySmall);
}

/// "26 Dec 2026" in the reader's language, like the website's dateStyle: medium.
String mediumDate(AppLocalizations l, DateTime at) => DateFormat.yMMMd(l.localeName).format(at.toLocal());

/// "26 December 2026", like the website's dateStyle: long.
String longDate(AppLocalizations l, DateTime at) => DateFormat.yMMMMd(l.localeName).format(at.toLocal());

/// Asks first, with Yes and Cancel, like the website's sheets. True: yes.
Future<bool> askSure(BuildContext context, {required String title, required String text, required String yes, Key? yesKey}) async {
  final l = context.l;
  final sure = await showModalBottomSheet<bool>(
    context: context,
    showDragHandle: true,
    builder: (sheet) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(RevoSpace.s4, 0, RevoSpace.s4, RevoSpace.s4),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: Theme.of(sheet).textTheme.titleLarge),
            const SizedBox(height: RevoSpace.s3),
            Text(text),
            const SizedBox(height: RevoSpace.s4),
            FilledButton(key: yesKey, onPressed: () => Navigator.of(sheet).pop(true), child: Text(yes)),
            const SizedBox(height: RevoSpace.s2),
            OutlinedButton(onPressed: () => Navigator.of(sheet).pop(false), child: Text(l.appCancel)),
          ],
        ),
      ),
    ),
  );
  return sure == true;
}
