import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:revo/features/explore/ui/tag_screen.dart';
import 'package:revo/features/saved/ui/saved_screen.dart';
import 'package:revo/features/shell/ui/tab_shell.dart';

import '../support/fake_api.dart';
import '../support/groups_fixtures.dart';
import '../support/test_app.dart';

void phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(780, 1688);
  tester.view.devicePixelRatio = 2;
  addTearDown(tester.view.reset);
}

Map<String, FakeHandler> feedRoutes({void Function()? onDelete}) => {
      'GET /posts/feed': (_, __) => FakeResponse(200, {
            'items': [
              postJson('p1', 'Laith Haddad', 'Sunday run #sundayrun', likes: 4),
              postJson('p9', 'Ahmad Kisswani', 'New tyres on the GR86.', mine: true),
            ],
            'nextCursor': null,
          }),
      'PUT /posts/p1/save': (_, __) => const FakeResponse(200, {'savedByMe': true}),
      'DELETE /posts/p9': (_, __) {
        onDelete?.call();
        return const FakeResponse(204);
      },
      'POST /reports': (_, __) => const FakeResponse(204),
      'GET /people/suggestions': (_, __) => const FakeResponse(200, {'people': []}),
    };

void main() {
  testWidgets('the bookmark saves a post and shows the server answer', (tester) async {
    phone(tester);
    final api = FakeApi(feedRoutes());
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const TabShell());

    expect(find.byTooltip('Save'), findsNWidgets(2));
    await tester.tap(find.byKey(const Key('save.p1')));
    await settle(tester);
    expect(api.count('PUT /posts/p1/save'), 1);
    expect(find.byTooltip('Unsave'), findsOneWidget);
  });

  testWidgets('long press: someone else\'s post has Share, Copy link, Copy text, Report; no Delete', (tester) async {
    phone(tester);
    final services = await makeServices(FakeApi(feedRoutes()));
    await pumpApp(tester, services, home: const TabShell());

    await tester.longPress(find.byKey(const Key('post.p1')));
    await settle(tester);
    expect(find.byKey(const Key('menu.share')), findsOneWidget);
    expect(find.byKey(const Key('menu.copyLink')), findsOneWidget);
    expect(find.byKey(const Key('menu.copyText')), findsOneWidget);
    expect(find.byKey(const Key('menu.report')), findsOneWidget);
    expect(find.byKey(const Key('menu.delete')), findsNothing);
  });

  testWidgets('report: pick why, send, thanks', (tester) async {
    phone(tester);
    final api = FakeApi(feedRoutes());
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const TabShell());

    await tester.longPress(find.byKey(const Key('post.p1')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('menu.report')));
    await settle(tester);
    expect(find.text('Report this post'), findsOneWidget);
    await tester.tap(find.byKey(const Key('report.spam')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('report.send')));
    await settle(tester);
    expect(api.count('POST /reports'), 1);
    final body = api.requests.lastWhere((r) => r.path.endsWith('/reports')).data as Map;
    expect(body['kind'], 'post');
    expect(body['targetId'], 'p1');
    expect(body['reason'], 'spam');
    expect(find.text('Thanks for telling us'), findsOneWidget);
  });

  testWidgets('my post: Delete needs a second tap, then it leaves the feed; no Report', (tester) async {
    phone(tester);
    var deleted = 0;
    final api = FakeApi(feedRoutes(onDelete: () => deleted++));
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const TabShell());

    await tester.longPress(find.byKey(const Key('post.p9')));
    await settle(tester);
    expect(find.byKey(const Key('menu.report')), findsNothing);
    await tester.tap(find.byKey(const Key('menu.delete')));
    await settle(tester);
    expect(find.text('Tap again to delete'), findsOneWidget);
    expect(deleted, 0);
    await tester.tap(find.byKey(const Key('menu.delete')));
    await settle(tester);
    expect(deleted, 1);
    expect(find.byKey(const Key('post.p9')), findsNothing);
  });

  testWidgets('Saved: unsaving a post takes it off the page', (tester) async {
    phone(tester);
    final api = FakeApi(savedRoutes());
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const SavedScreen());

    expect(find.text('Only you can see what you save.'), findsOneWidget);
    expect(find.byKey(const Key('post.s1')), findsOneWidget);
    await tester.tap(find.byKey(const Key('save.s1')));
    await settle(tester);
    expect(api.count('DELETE /posts/s1/save'), 1);
    expect(find.byKey(const Key('post.s1')), findsNothing);

    await tester.tap(find.byKey(const Key('saved.market')));
    await settle(tester);
    expect(find.text('Save a listing to find it again here.'), findsOneWidget);
  });

  testWidgets('a tag page lists its posts and offers "Post with #tag"', (tester) async {
    phone(tester);
    final services = await makeServices(FakeApi(exploreRoutes()));
    await pumpApp(tester, services, home: const TagScreen(tag: 'sundayrun'));
    expect(find.byKey(const Key('post.p1')), findsOneWidget);
    expect(find.text('Post with \u2068#sundayrun\u2069'), findsOneWidget);
  });
}
