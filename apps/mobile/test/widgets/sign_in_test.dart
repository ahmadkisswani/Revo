import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:revo/features/auth/ui/sign_in_screen.dart';
import 'package:revo/features/auth/ui/sign_up_screen.dart';

import '../support/fake_api.dart';
import '../support/test_app.dart';

const arEmail = 'البريد الإلكتروني';

void main() {
  Future<void> fillAndSubmit(WidgetTester tester) async {
    await tester.enterText(find.byKey(const Key('signIn.email')), 'a@revo.test');
    await tester.enterText(find.byKey(const Key('signIn.password')), 'wrong-password');
    await tester.tap(find.byKey(const Key('signIn.submit')));
    await settle(tester);
  }

  testWidgets('wrong email or password shows the website message', (tester) async {
    final api = FakeApi({'POST /auth/sign-in': (_, __) => FakeResponse(401, problem(401, 'unauthenticated'))});
    final services = await makeServices(api, signedIn: false);
    await pumpApp(tester, services, home: const SignInScreen());

    await fillAndSubmit(tester);

    expect(find.text('Email or password is wrong. Check both and try again.'), findsOneWidget);
    expect(api.count('POST /auth/token/refresh'), 0);
  });

  testWidgets('field errors from the server show under the field', (tester) async {
    final api = FakeApi({
      'POST /auth/sign-in': (_, __) =>
          FakeResponse(400, problem(400, 'validation_failed', {'email': 'email.invalid'})),
    });
    final services = await makeServices(api, signedIn: false);
    await pumpApp(tester, services, home: const SignInScreen());

    await fillAndSubmit(tester);

    expect(find.text('Enter a valid email address'), findsOneWidget);
  });

  testWidgets('too many tries says so', (tester) async {
    final api = FakeApi({'POST /auth/sign-in': (_, __) => FakeResponse(429, problem(429, 'rate_limited'))});
    final services = await makeServices(api, signedIn: false);
    await pumpApp(tester, services, home: const SignInScreen());

    await fillAndSubmit(tester);

    expect(find.text('Too many tries. Wait a minute and try again.'), findsOneWidget);
  });

  testWidgets('Arabic is right-to-left with the website texts', (tester) async {
    final services = await makeServices(FakeApi(), signedIn: false, language: 'ar');
    await pumpApp(tester, services, home: const SignInScreen());

    expect(find.text('أهلاً من جديد'), findsOneWidget);
    final direction = Directionality.of(tester.element(find.byKey(const Key('signIn.email'))));
    expect(direction, TextDirection.rtl);
    // The email label sits on the right side of its field in Arabic.
    final field = tester.getRect(find.byKey(const Key('signIn.email')));
    final label = tester.getRect(find.descendant(of: find.byKey(const Key('signIn.email')), matching: find.text(arEmail)));
    expect(label.center.dx, greaterThan(field.center.dx));
  });

  testWidgets('sign-up: the shared-links box starts unticked and its answer is sent', (tester) async {
    Object? sent;
    final api = FakeApi({
      'POST /auth/sign-up': (_, body) {
        sent = body;
        return FakeResponse(400, problem(400, 'validation_failed', {'email': 'email.taken'}));
      },
    });
    final services = await makeServices(api, signedIn: false);
    await pumpApp(tester, services, home: const SignUpScreen());

    final box = tester.widget<CheckboxListTile>(find.byKey(const Key('signUp.publicLinks')));
    expect(box.value, isFalse);

    await tester.enterText(find.byKey(const Key('signUp.name')), 'Ahmad');
    await tester.enterText(find.byKey(const Key('signUp.email')), 'a@revo.test');
    await tester.enterText(find.byKey(const Key('signUp.password')), 'long-enough');
    await tester.ensureVisible(find.byKey(const Key('signUp.submit')));
    await tester.tap(find.byKey(const Key('signUp.submit')));
    await settle(tester);
    expect((sent! as Map)['publicLinks'], isFalse);
    expect(find.text('This email already has an account. Try signing in.'), findsOneWidget);

    await tester.tap(find.byKey(const Key('signUp.publicLinks')));
    await tester.pump();
    await tester.ensureVisible(find.byKey(const Key('signUp.submit')));
    await tester.tap(find.byKey(const Key('signUp.submit')));
    await settle(tester);
    expect((sent! as Map)['publicLinks'], isTrue);
  });
}
