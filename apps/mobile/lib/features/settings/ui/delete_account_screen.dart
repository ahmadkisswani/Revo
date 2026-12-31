import 'package:material_ui/material_ui.dart';

import '../../../api/api_error.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import 'settings_parts.dart';

/// Settings › Delete my account (ADR 0043), like the website's DeleteAccount: what happens, a
/// code sent by email, then the final button. After it: signed out everywhere, hidden for 30
/// days, then deleted; signing in again before then cancels it.
class DeleteAccountScreen extends StatefulWidget {
  const DeleteAccountScreen({super.key});

  @override
  State<DeleteAccountScreen> createState() => _DeleteAccountScreenState();
}

class _DeleteAccountScreenState extends State<DeleteAccountScreen> {
  final _code = TextEditingController();
  bool _sent = false;
  bool _busy = false;
  String? _problem;
  DateTime? _until;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _ask() async {
    final l = context.l;
    setState(() {
      _busy = true;
      _problem = null;
    });
    try {
      await AppScope.of(context).account.sendDeleteCode();
      if (mounted) setState(() => _sent = true);
    } on ApiException catch (error) {
      if (mounted) setState(() => _problem = error.status == 429 ? l.deleteAccountWait : l.errorGeneric);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _confirm() async {
    final l = context.l;
    setState(() {
      _busy = true;
      _problem = null;
    });
    try {
      final until = await AppScope.of(context).account.deleteAccount(_code.text.trim());
      if (mounted) setState(() => _until = until);
    } on ApiException catch (error) {
      final code = error.fields['code'];
      if (mounted) setState(() => _problem = code != null ? messageFor(l, code) : l.errorGeneric);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Signed out everywhere already: forget this phone's tokens, back to the start.
  Future<void> _done() async {
    final session = AppScope.of(context).session;
    Navigator.of(context).popUntil((route) => route.isFirst);
    await session.signOut();
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final danger = FilledButton.styleFrom(backgroundColor: c.danger, foregroundColor: c.onDanger);
    final until = _until;
    if (until != null) {
      return SettingsPartScreen(
        title: l.deleteAccountTitle,
        child: ListView(
          padding: partPadding,
          children: [
            Text(l.deleteAccountDoneTitle, style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: RevoSpace.s3),
            Text(l.deleteAccountDoneText(longDate(l, until)), key: const Key('delete.doneText')),
            const SizedBox(height: RevoSpace.s4),
            FilledButton(key: const Key('delete.ok'), onPressed: _done, child: Text(l.deleteAccountOk)),
          ],
        ),
      );
    }
    final email = AppScope.of(context).session.user?.email ?? '';
    return SettingsPartScreen(
      title: l.deleteAccountTitle,
      child: ListView(
        padding: partPadding,
        children: [
          Text(l.deleteAccountIntro),
          const SizedBox(height: RevoSpace.s3),
          for (final point in [l.deleteAccountPoint1, l.deleteAccountPoint2, l.deleteAccountPoint3, l.deleteAccountPoint4])
            Padding(
              padding: const EdgeInsets.only(bottom: RevoSpace.s2),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [const Text('•  '), Expanded(child: Text(point))],
              ),
            ),
          const SizedBox(height: RevoSpace.s2),
          Hint(l.deleteAccountDownloadFirst),
          const SizedBox(height: RevoSpace.s4),
          if (!_sent)
            FilledButton(
              key: const Key('delete.sendCode'),
              style: danger,
              onPressed: _busy ? null : _ask,
              child: Text(l.deleteAccountSendCode),
            )
          else ...[
            Hint('${l.deleteAccountCodeSent} ${bdi(email)}'),
            const SizedBox(height: RevoSpace.s3),
            TextField(
              key: const Key('delete.code'),
              controller: _code,
              keyboardType: TextInputType.number,
              autofillHints: const [AutofillHints.oneTimeCode],
              maxLength: 6,
              decoration: InputDecoration(labelText: l.deleteAccountCodeLabel, counterText: ''),
            ),
            const SizedBox(height: RevoSpace.s3),
            FilledButton(
              key: const Key('delete.confirm'),
              style: danger,
              onPressed: _busy ? null : _confirm,
              child: Text(l.deleteAccountConfirm),
            ),
            const SizedBox(height: RevoSpace.s2),
            TextButton(key: const Key('delete.resend'), onPressed: _busy ? null : _ask, child: Text(l.deleteAccountResend)),
          ],
          if (_problem != null) ...[
            const SizedBox(height: RevoSpace.s3),
            FormMessage(_problem!),
          ],
        ],
      ),
    );
  }
}
