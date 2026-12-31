import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:revo/features/post/ui/post_screen.dart';
import 'package:revo/features/shell/ui/tab_shell.dart';

import '../support/fake_api.dart';
import '../support/groups_fixtures.dart' show postJson;
import '../support/test_app.dart';

void phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(780, 1688);
  tester.view.devicePixelRatio = 2;
  addTearDown(tester.view.reset);
}

Map<String, FakeHandler> routes({int patchStatus = 200}) => {
      'GET /posts/feed': (_, __) => FakeResponse(200, {
            'items': [
              postJson('p1', 'Laith Haddad', 'Sunday run'),
              postJson('p9', 'Ahmad Kisswani', 'New tyres on the GR86.', mine: true),
            ],
            'nextCursor': null,
          }),
      'GET /people/suggestions': (_, __) => const FakeResponse(200, {'people': []}),
      'PATCH /posts/p9': (_, body) => patchStatus == 200
          ? FakeResponse(200, {...postJson('p9', 'Ahmad Kisswani', (body as Map)['body'] as String, mine: true)})
          : FakeResponse(404, problem(404, 'not_found')),
      'GET /posts/p1': (_, __) => FakeResponse(200, postJson('p1', 'Laith Haddad', 'Sunday run')),
      'GET /posts/p1/comments': (_, __) => const FakeResponse(200, {'items': [], 'nextCursor': null}),
      'PUT /posts/p1/save': (_, __) => const FakeResponse(200, {'savedByMe': true}),
      'POST /reports': (_, __) => const FakeResponse(204),
    };

void main() {
  testWidgets('feed long press on my post: Edit post saves new words into the card', (tester) async {
    phone(tester);
    final api = FakeApi(routes());
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const TabShell());

    await tester.longPress(find.byKey(const Key('post.p1')));
    await settle(tester);
    expect(find.byKey(const Key('menu.edit')), findsNothing);
    await tester.tapAt(const Offset(10, 10));
    await settle(tester);

    await tester.longPress(find.byKey(const Key('post.p9')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('menu.edit')));
    await settle(tester);
    await tester.enterText(find.byKey(const Key('edit.text')), 'New tyres and brakes.');
    await tester.tap(find.byKey(const Key('edit.save')));
    await settle(tester);
    expect(api.count('PATCH /posts/p9'), 1);
    expect(find.descendant(of: find.byKey(const Key('post.p9')), matching: find.text('New tyres and brakes.')),
        findsOneWidget);
  });

  testWidgets('editing a post deleted meanwhile says it is not here any more', (tester) async {
    phone(tester);
    final services = await makeServices(FakeApi(routes(patchStatus: 404)));
    await pumpApp(tester, services, home: const TabShell());
    await tester.longPress(find.byKey(const Key('post.p9')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('menu.edit')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('edit.save')));
    await settle(tester);
    expect(find.text('This post is not here any more.'), findsOneWidget);
  });

  testWidgets('the post page has the bookmark and the long-press menu', (tester) async {
    phone(tester);
    final api = FakeApi(routes());
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const PostScreen(postId: 'p1'));
    await tester.tap(find.byKey(const Key('save.p1')));
    await settle(tester);
    expect(api.count('PUT /posts/p1/save'), 1);
    expect(find.byTooltip('Unsave'), findsOneWidget);

    await tester.longPress(find.byKey(const Key('post.p1')));
    await settle(tester);
    expect(find.byKey(const Key('menu.copyLink')), findsOneWidget);
    expect(find.byKey(const Key('menu.report')), findsOneWidget);
  });
}
