import 'package:material_ui/material_ui.dart';

import '../../../api/api_error.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/tokens.g.dart';

/// The 6-digit code Revo emailed after sign-up.
class VerifyScreen extends StatefulWidget {
  const VerifyScreen({super.key});

  @override
  State<VerifyScreen> createState() => _VerifyScreenState();
}

class _VerifyScreenState extends State<VerifyScreen> {
  final _code = TextEditingController();
  FormErrors _errors = FormErrors.none;
  bool _busy = false;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() action) async {
    setState(() {
      _busy = true;
      _errors = FormErrors.none;
    });
    try {
      await action();
    } on ApiException catch (error) {
      if (mounted) setState(() => _errors = formErrorsFrom(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final services = AppScope.of(context);
    final codeError = _errors.fields['code'];
    return Scaffold(
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(RevoSpace.s5),
          children: [
            Text(l.verifyTitle, style: Theme.of(context).textTheme.headlineMedium),
            const SizedBox(height: RevoSpace.s3),
            Text('${l.verifySentTo} ${services.session.user?.email ?? ''}',
                style: Theme.of(context).textTheme.bodyLarge),
            const SizedBox(height: RevoSpace.s5),
            if (_errors.form != null) ...[
              FormMessage(messageFor(l, _errors.form!)),
              const SizedBox(height: RevoSpace.s4),
            ],
            TextField(
              controller: _code,
              keyboardType: TextInputType.number,
              autofillHints: const [AutofillHints.oneTimeCode],
              maxLength: 6,
              decoration: InputDecoration(
                labelText: l.verifyCode,
                errorText: codeError == null ? null : messageFor(l, codeError),
              ),
            ),
            const SizedBox(height: RevoSpace.s4),
            FilledButton(
              onPressed: _busy ? null : () => _run(() => services.session.verify(_code.text)),
              child: Text(_busy ? l.verifySubmitting : l.verifySubmit),
            ),
            const SizedBox(height: RevoSpace.s3),
            TextButton(
              onPressed: _busy
                  ? null
                  : () => _run(() async {
                        await services.session.sendCodeAgain();
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(l.verifySentAgain)));
                        }
                      }),
              child: Text(l.verifyResend),
            ),
            TextButton(onPressed: services.session.signOut, child: Text(l.meSignOut)),
          ],
        ),
      ),
    );
  }
}
