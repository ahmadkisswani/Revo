import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:revo/app_scope.dart';
import 'package:revo/features/auth/ui/sign_in_screen.dart';
import 'package:revo/features/feed/ui/post_menu.dart';
import 'package:revo/features/legal/data/site_controller.dart';
import 'package:revo/features/legal/ui/legal_screen.dart';
import 'package:revo/features/settings/ui/settings_screen.dart';
import 'package:revo/site.g.dart';

import '../support/fake_api.dart';
import '../support/settings_fixtures.dart';
import '../support/test_app.dart';

void phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(780, 1688);
  tester.view.devicePixelRatio = 2;
  addTearDown(tester.view.reset);
}

const _config = {
  'companyName': 'Revo Test Co',
  'contactEmail': 'hello@revo.example',
  'publicOrigin': 'https://revo.example',
  'apiOrigin': 'https://revo.test',
};

FakeApi _api({bool config = true}) => FakeApi({
      ...settingsRoutes(),
      if (config) 'GET /config': (_, __) => const FakeResponse(200, _config),
    });

Future<void> _toContact(WidgetTester tester) async {
  await tester.scrollUntilVisible(find.byKey(const Key('legal.contact')), 400,
      scrollable: find.byType(Scrollable).first);
  await settle(tester);
}

void main() {
  testWidgets('Privacy shows its sections and the contact email from /config', (tester) async {
    phone(tester);
    final api = _api();
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const LegalScreen(kind: LegalKind.privacy));
    expect(find.text('Privacy Policy'), findsOneWidget);
    expect(find.textContaining('[Effective date]'), findsOneWidget);
    expect(find.text('What we collect'), findsOneWidget);
    expect(find.textContaining('Revo Test Co'), findsWidgets);
    await _toContact(tester);
    expect(find.textContaining('hello@revo.example'), findsOneWidget);
    expect(api.count('GET /config'), 1);
  });

  testWidgets('without /config the values of config/site.json stand in', (tester) async {
    phone(tester);
    final services = await makeServices(_api(config: false));
    await pumpApp(tester, services, home: const LegalScreen(kind: LegalKind.terms));
    expect(find.text('Terms of Use'), findsOneWidget);
    await _toContact(tester);
    expect(find.textContaining(siteStaging.contactEmail), findsOneWidget);
  });

  testWidgets('Help is in Arabic too, without an effective date', (tester) async {
    phone(tester);
    final services = await makeServices(_api(), language: 'ar');
    await pumpApp(tester, services, home: const LegalScreen(kind: LegalKind.help));
    expect(find.text('المساعدة'), findsWidgets);
    expect(find.textContaining('تاريخ السريان'), findsNothing);
  });

  testWidgets('the sign-in screen links to Privacy, Terms and Help', (tester) async {
    phone(tester);
    final services = await makeServices(_api(), signedIn: false);
    await pumpApp(tester, services, home: const SignInScreen());
    for (final kind in LegalKind.values) {
      expect(find.byKey(Key('legal.${kind.name}')), findsOneWidget);
    }
    await tester.ensureVisible(find.byKey(const Key('legal.terms')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('legal.terms')));
    await settle(tester);
    expect(find.text('Terms of Use'), findsOneWidget);
  });

  testWidgets('Settings opens Privacy from "About and help"', (tester) async {
    phone(tester);
    final services = await makeServices(_api());
    await pumpApp(tester, services, home: const SettingsScreen());
    await tester.enterText(find.byKey(const Key('settings.search')), 'Priv');
    await settle(tester);
    expect(find.text('About and help'), findsOneWidget);
    await tester.tap(find.byKey(const Key('settings.privacy')));
    await settle(tester);
    expect(find.text('Privacy Policy'), findsOneWidget);
  });

  testWidgets('shared links use the public address from /config', (tester) async {
    phone(tester);
    final services = await makeServices(_api());
    await pumpApp(tester, services, home: const LegalScreen(kind: LegalKind.help));
    final context = tester.element(find.byType(LegalScreen));
    expect(postLink(context, 'p1'), 'https://revo.example/posts/p1');
    expect(AppScope.of(context).site.value.companyName, 'Revo Test Co');
  });

  test('the stand-in for another API is staging with that address', () {
    final site = SiteController.fallbackFor('http://10.0.2.2:8787');
    expect(site.contactEmail, siteStaging.contactEmail);
    expect(site.publicOrigin, 'http://10.0.2.2:8787');
    expect(SiteController.fallbackFor(siteProduction.apiOrigin).publicOrigin, siteProduction.publicOrigin);
  });
}
