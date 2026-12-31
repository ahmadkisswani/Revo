import 'package:material_ui/material_ui.dart';

import '../../../api/api_error.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/tokens.g.dart';
import '../../legal/ui/legal_screen.dart';

class SignUpScreen extends StatefulWidget {
  const SignUpScreen({super.key});

  @override
  State<SignUpScreen> createState() => _SignUpScreenState();
}

class _SignUpScreenState extends State<SignUpScreen> {
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();

  /// "Let people without Revo open my shared links": always starts unticked (ADR 0073).
  bool _publicLinks = false;
  FormErrors _errors = FormErrors.none;
  bool _busy = false;

  @override
  void dispose() {
    _name.dispose();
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
      await AppScope.of(context).session.signUp(
            _name.text,
            _email.text,
            _password.text,
            publicLinks: _publicLinks,
          );
    } on ApiException catch (error) {
      if (mounted) setState(() => _errors = formErrorsFrom(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    String? fieldError(String name) => _errors.fields[name] == null ? null : messageFor(l, _errors.fields[name]!);
    // Field errors for fields not on this form are shown at the top.
    final otherField = _errors.fields.entries
        .where((e) => !const ['displayName', 'email', 'password'].contains(e.key))
        .map((e) => e.value)
        .firstOrNull;
    final formError = _errors.form ?? otherField;
    return Scaffold(
      appBar: AppBar(),
      body: SafeArea(
        child: AutofillGroup(
          child: ListView(
            padding: const EdgeInsets.all(RevoSpace.s5),
            children: [
              Text(l.signUpTitle, style: Theme.of(context).textTheme.headlineMedium),
              const SizedBox(height: RevoSpace.s5),
              if (formError != null) ...[
                FormMessage(messageFor(l, formError)),
                const SizedBox(height: RevoSpace.s4),
              ],
              TextField(
                key: const Key('signUp.name'),
                controller: _name,
                autofillHints: const [AutofillHints.name],
                textInputAction: TextInputAction.next,
                decoration: InputDecoration(labelText: l.signUpName, errorText: fieldError('displayName')),
              ),
              const SizedBox(height: RevoSpace.s4),
              TextField(
                key: const Key('signUp.email'),
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                autofillHints: const [AutofillHints.email],
                textInputAction: TextInputAction.next,
                decoration: InputDecoration(labelText: l.fieldEmail, errorText: fieldError('email')),
              ),
              const SizedBox(height: RevoSpace.s4),
              TextField(
                key: const Key('signUp.password'),
                controller: _password,
                obscureText: true,
                autofillHints: const [AutofillHints.newPassword],
                decoration: InputDecoration(
                  labelText: l.fieldPassword,
                  helperText: l.signUpPasswordHint,
                  errorText: fieldError('password'),
                ),
              ),
              const SizedBox(height: RevoSpace.s3),
              CheckboxListTile(
                key: const Key('signUp.publicLinks'),
                value: _publicLinks,
                onChanged: (value) => setState(() => _publicLinks = value ?? false),
                controlAffinity: ListTileControlAffinity.leading,
                contentPadding: EdgeInsets.zero,
                title: Text(l.linksSignUp, style: Theme.of(context).textTheme.bodyMedium),
              ),
              const SizedBox(height: RevoSpace.s4),
              FilledButton(
                key: const Key('signUp.submit'),
                onPressed: _busy ? null : _submit,
                child: Text(_busy ? l.signUpSubmitting : l.signUpSubmit),
              ),
              const SizedBox(height: RevoSpace.s4),
              Wrap(
                alignment: WrapAlignment.center,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(l.signUpHaveAccount, style: Theme.of(context).textTheme.bodyMedium),
                  TextButton(onPressed: () => Navigator.of(context).maybePop(), child: Text(l.signUpSignInLink)),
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
