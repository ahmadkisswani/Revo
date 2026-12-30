import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:revo/features/compose/ui/compose_screen.dart';
import 'package:revo/features/groups/ui/group_page_screen.dart';
import 'package:revo/features/groups/ui/groups_screen.dart';

import '../support/fake_api.dart';
import '../support/groups_fixtures.dart';
import '../support/test_app.dart';

void phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(780, 1688);
  tester.view.devicePixelRatio = 2;
  addTearDown(tester.view.reset);
}

void main() {
  testWidgets('the list shows my groups, then suggestions with public/private and members', (tester) async {
    phone(tester);
    final services = await makeServices(FakeApi(groupRoutes()));
    await pumpApp(tester, services, home: const GroupsScreen());

    expect(find.text('Your groups'), findsOneWidget);
    expect(find.text('Amman Supra Owners'), findsOneWidget);
    expect(find.text('Suggested for you'), findsOneWidget);
    expect(find.text('Public · 230 members'), findsOneWidget);
    expect(find.text('Private · 1 member'), findsOneWidget);
  });

  testWidgets('Join, then Post and Leave; Leave asks first and shows Join again', (tester) async {
    phone(tester);
    final api = FakeApi(groupRoutes());
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const GroupPageScreen(groupId: 'g1'));

    expect(find.text('Public · 230 members · TOYOTA'.replaceAll('TOYOTA', '\u2068TOYOTA\u2069')), findsOneWidget);
    expect(find.text('Friday meet at Abdoun. Bring your JDM! #fridaymeet'), findsOneWidget);
    expect(find.byKey(const Key('group.write')), findsNothing);

    await tester.tap(find.byKey(const Key('group.join')));
    await settle(tester);
    expect(find.byKey(const Key('group.join')), findsNothing);
    expect(find.byKey(const Key('group.write')), findsOneWidget);
    expect(find.byKey(const Key('group.leave')), findsOneWidget);

    await tester.tap(find.byKey(const Key('group.leave')));
    await settle(tester);
    expect(find.text('Are you sure?'), findsOneWidget);
    await tester.tap(find.byKey(const Key('sure.yes')));
    await settle(tester);
    expect(api.count('POST /groups/g1/leave'), 1);
    expect(find.byKey(const Key('group.join')), findsOneWidget);
  });

  testWidgets('Post in a group opens the composer for that group', (tester) async {
    phone(tester);
    final api = FakeApi({...groupRoutes(), 'GET /garage/me': (_, __) => const FakeResponse(200, [])});
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const GroupPageScreen(groupId: 'g1'));
    await tester.tap(find.byKey(const Key('group.join')));
    await settle(tester);

    await tester.tap(find.byKey(const Key('group.write')));
    await settle(tester);
    final compose = tester.widget<ComposeScreen>(find.byType(ComposeScreen));
    expect(compose.groupId, 'g1');
  });

  testWidgets('a private group: Ask to join, then Cancel request; posts stay locked', (tester) async {
    phone(tester);
    final services = await makeServices(FakeApi(groupRoutes()));
    await pumpApp(tester, services, home: const GroupPageScreen(groupId: 'g3'));

    expect(find.text('Ask to join'), findsOneWidget);
    expect(find.byKey(const Key('group.locked')), findsOneWidget);
    await tester.tap(find.byKey(const Key('group.join')));
    await settle(tester);
    expect(find.text('Cancel request'), findsOneWidget);
    expect(find.byKey(const Key('group.locked')), findsOneWidget);
    await tester.tap(find.byKey(const Key('group.cancel')));
    await settle(tester);
    expect(find.text('Ask to join'), findsOneWidget);
  });

  testWidgets('the About and Members tabs', (tester) async {
    phone(tester);
    final services = await makeServices(FakeApi(groupRoutes()));
    await pumpApp(tester, services, home: const GroupPageScreen(groupId: 'g1'));

    await tester.tap(find.text('About'));
    await settle(tester);
    expect(find.text('Japanese cars in Jordan. Meets every Friday.'), findsOneWidget);
    expect(find.text('Be kind. Car talk only.'), findsOneWidget);

    await tester.tap(find.text('Members'));
    await settle(tester);
    expect(find.text('Owner'), findsOneWidget);
    expect(find.text('Moderator'), findsOneWidget);
  });

  testWidgets('a group the server hides (gone or blocked: 404) says it does not exist', (tester) async {
    phone(tester);
    final services = await makeServices(FakeApi(groupRoutes()));
    await pumpApp(tester, services, home: const GroupPageScreen(groupId: 'g9'));
    expect(find.byKey(const Key('group.notFound')), findsOneWidget);
  });
}
