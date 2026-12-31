import 'package:material_ui/material_ui.dart';

import '../../../api/api_error.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/tokens.g.dart';
import '../../legal/ui/legal_screen.dart';
import 'sign_up_screen.dart';

class SignInScreen extends StatefulWidget {
  const SignInScreen({super.key});

  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  FormErrors _errors = FormErrors.none;
  bool _busy = false;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _errors = FormErrors.none;
    });
    try {
      await AppScope.of(context).session.signIn(_email.text, _password.text);
    } on ApiException catch (error) {
      if (mounted) setState(() => _errors = formErrorsFrom(error, unauthenticated: 'signIn.wrong'));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    String? fieldError(String name) => _errors.fields[name] == null ? null : messageFor(l, _errors.fields[name]!);
    return Scaffold(
      body: SafeArea(
        child: AutofillGroup(
          child: ListView(
            padding: const EdgeInsets.all(RevoSpace.s5),
            children: [
              const RevoWordmark(),
              const SizedBox(height: RevoSpace.s6),
              Text(l.signInTitle, style: Theme.of(context).textTheme.headlineMedium),
              const SizedBox(height: RevoSpace.s5),
              if (_errors.form != null) ...[
                FormMessage(messageFor(l, _errors.form!)),
                const SizedBox(height: RevoSpace.s4),
              ],
              TextField(
                key: const Key('signIn.email'),
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                autofillHints: const [AutofillHints.email],
                textInputAction: TextInputAction.next,
                decoration: InputDecoration(labelText: l.fieldEmail, errorText: fieldError('email')),
              ),
              const SizedBox(height: RevoSpace.s4),
              TextField(
                key: const Key('signIn.password'),
                controller: _password,
                obscureText: true,
                autofillHints: const [AutofillHints.password],
                textInputAction: TextInputAction.done,
                onSubmitted: (_) => _busy ? null : _submit(),
                decoration: InputDecoration(labelText: l.fieldPassword, errorText: fieldError('password')),
              ),
              const SizedBox(height: RevoSpace.s5),
              FilledButton(
                key: const Key('signIn.submit'),
                onPressed: _busy ? null : _submit,
                child: Text(_busy ? l.signInSubmitting : l.signInSubmit),
              ),
              const SizedBox(height: RevoSpace.s4),
              Wrap(
                alignment: WrapAlignment.center,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(l.signInNew, style: Theme.of(context).textTheme.bodyMedium),
                  TextButton(
                    onPressed: () => Navigator.of(context).push(
                      MaterialPageRoute<void>(builder: (_) => const SignUpScreen()),
                    ),
                    child: Text(l.signInCreateLink),
                  ),
                ],
              ),
              const SizedBox(height: RevoSpace.s3),
              const LegalLinks(),
            ],
          ),
        ),
      ),
    );
  }
}
