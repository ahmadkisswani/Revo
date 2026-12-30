import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:revo/api/api_client.dart';
import 'package:revo/api/live.dart';
import 'package:revo/features/alerts/data/alert_models.dart';
import 'package:revo/features/alerts/data/push_platform.dart';
import 'package:revo/features/alerts/ui/notifications_screen.dart';
import 'package:revo/features/groups/ui/group_page_screen.dart';
import 'package:revo/features/post/ui/post_screen.dart';
import 'package:revo/features/shell/ui/tab_shell.dart';

import '../support/alerts_fixtures.dart';
import '../support/chat_fixtures.dart';
import '../support/fake_api.dart';
import '../support/test_app.dart';

void phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(780, 1688);
  tester.view.devicePixelRatio = 2;
  addTearDown(tester.view.reset);
}

class _Socket implements LiveSocket {
  final controller = StreamController<dynamic>();

  @override
  int? closeCode;

  @override
  Stream<dynamic> get messages => controller.stream;

  @override
  void send(String data) {}

  @override
  Future<void> close() async {
    closeCode ??= 1000;
    if (!controller.isClosed) await controller.close();
  }
}

Future<void> tab(WidgetTester tester, String label) async {
  await tester.tap(find.descendant(of: find.byType(NavigationBar), matching: find.text(label)));
  await settle(tester);
}

/// The Alerts tab's number ('' when none), selected or not.
String badge(WidgetTester tester) {
  final b = tester.widget<Badge>(
      find.byWidgetPredicate((w) => w is Badge && '${w.key}'.contains('tab.alerts.badge')).first);
  return b.isLabelVisible ? (b.label! as Text).data! : '';
}

void main() {
  testWidgets('the Alerts badge follows the live connection, and opening Alerts marks them read', (tester) async {
    phone(tester);
    var unread = 2;
    final api = FakeApi({
      ...chatRoutes(),
      ...alertRoutes(),
      'GET /alerts/unread': (_, __) => FakeResponse(200, {'count': unread}),
    });
    final socket = _Socket();
    final services = await makeServices(api, liveConnector: (_, __) async => socket);
    await pumpApp(tester, services, home: const TabShell());
    unawaited(services.alerts.refreshUnread());
    services.live.start();
    await settle(tester);
    expect(badge(tester), '2');

    // A new alert: the server says so on the live connection, the number reloads.
    unread = 3;
    socket.controller.add('{"type":"alert","postId":"p1"}');
    await settle(tester);
    expect(badge(tester), '3');

    // Never more than 99, like the website.
    unread = 140;
    socket.controller.add('{"type":"alert"}');
    await settle(tester);
    expect(badge(tester), '99');

    // Opening Alerts: the list loads and everything is marked read once.
    await tab(tester, 'Alerts');
    expect(api.count('GET /alerts/sections'), 1);
    expect(api.count('POST /alerts/read'), 1);
    expect(badge(tester), '');
    // The "New" section still shows which rows were new.
    expect(find.text('New'), findsOneWidget);
    expect(find.byKey(const Key('alert.dot')), findsNWidgets(3));

    // Another alert while the list is shown: list and number reload, no second mark-read.
    unread = 1;
    socket.controller.add('{"type":"alert"}');
    await settle(tester);
    expect(api.count('GET /alerts/sections'), 2);
    expect(api.count('POST /alerts/read'), 1);
    expect(badge(tester), '1');

    // Opening the tab again marks them read again.
    await tab(tester, 'Home');
    await tab(tester, 'Alerts');
    expect(api.count('POST /alerts/read'), 2);
    await services.live.stop();
  });

  testWidgets('rows say who and what like the website, and open the post or group', (tester) async {
    phone(tester);
    final api = FakeApi({...chatRoutes(), ...alertRoutes()});
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const TabShell(initialTab: alertsTab));
    await settle(tester);
    expect(api.count('GET /alerts/sections'), 1);
    expect(services.alerts.error, isNull);
    expect(find.byKey(const Key('alert.g-like')), findsOneWidget);

    String row(String key) {
      final text = tester.widget<Text>(find.descendant(of: find.byKey(Key('alert.$key')), matching: find.byKey(const Key('alert.text'))));
      return text.textSpan!.toPlainText().replaceAll(RegExp('[\u2068\u2069]'), '');
    }

    final list = find.descendant(of: find.byKey(const Key('alerts.list')), matching: find.byType(Scrollable)).first;
    Future<void> scrollTo(Finder target, double step) async {
      await tester.scrollUntilVisible(target, step, scrollable: list);
      await settle(tester);
    }

    expect(row('g-like'), 'Laith Haddad, Dana Farouk and 3 others liked your post 4 min');
    expect(row('g-follow'), 'Dana Farouk and Laith Haddad started following you 3 h');
    expect(row('g-invite'), 'Omar Saleh invited you to join Amman Night Runs 1 h');
    expect(find.text('«وين كان هالمكان؟»'), findsOneWidget);
    expect(find.text('Today'), findsOneWidget);

    await scrollTo(find.byKey(const Key('alert.g-follow3')), 200);
    expect(row('g-follow3'), 'رانيا خليل, Omar Saleh and 1 other started following you 3 d');
    expect(find.text('This week'), findsOneWidget);
    await scrollTo(find.text('Earlier'), 200);
    expect(row('g-request'), startsWith('Dana Farouk asked to join نادي سيارات عمّان Dec'));

    // Rows open the post or the group.
    await scrollTo(find.byKey(const Key('alert.g-like')), -200);
    await tester.tap(find.byKey(const Key('alert.g-like')));
    await settle(tester);
    expect(find.byType(PostScreen), findsOneWidget);
    await tester.pageBack();
    // The page's closing animation.
    await tester.pump(const Duration(seconds: 1));
    await settle(tester);
    await tester.tap(find.byKey(const Key('alert.g-invite')));
    await settle(tester);
    expect(find.byType(GroupPageScreen), findsOneWidget);
  });

  testWidgets('no alerts and a failed load', (tester) async {
    phone(tester);
    var fail = true;
    final api = FakeApi({
      ...chatRoutes(),
      ...alertRoutes(),
      'GET /alerts/sections': (_, __) => fail
          ? FakeResponse(500, problem(500, 'internal'))
          : const FakeResponse(200, {'sections': [], 'nextCursor': null, 'hasUnread': false, 'moreHistory': false}),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const TabShell(initialTab: alertsTab));
    expect(find.text('Try again'), findsOneWidget);
    fail = false;
    await tester.tap(find.text('Try again'));
    await settle(tester);
    expect(find.text('No alerts yet'), findsOneWidget);
    expect(find.text('Likes, replies and follows will show up here.'), findsOneWidget);
    expect(api.count('POST /alerts/read'), 0);
  });

  test('pages that go on with the same section join into one', () {
    final a = [AlertSection(key: 'new', groups: [AlertGroup.fromJson(alertGroupJson('1', 'like', actors: [laith], ago: Duration.zero, targetType: 'post', targetId: 'p'))])];
    final b = [
      AlertSection(key: 'new', groups: [AlertGroup.fromJson(alertGroupJson('2', 'like', actors: [dana], ago: Duration.zero, targetType: 'post', targetId: 'p'))]),
      AlertSection(key: 'today', groups: const []),
    ];
    final joined = joinSections(a, b);
    expect(joined.map((s) => s.key), ['new', 'today']);
    expect(joined.first.groups.map((g) => g.key), ['1', '2']);
    expect(a.first.groups, hasLength(1));
  });

  test('the time zone header is an IANA name the server knows', () {
    expect(timeZoneHeader(const Duration(hours: 3)), 'Etc/GMT-3');
    expect(timeZoneHeader(const Duration(hours: -5)), 'Etc/GMT+5');
    expect(timeZoneHeader(Duration.zero), 'UTC');
    expect(timeZoneHeader(const Duration(hours: 5, minutes: 30)), 'Asia/Kolkata');
    expect(timeZoneHeader(const Duration(hours: 5, minutes: 45)), 'Asia/Kathmandu');
    expect(timeZoneHeader(const Duration(hours: -3, minutes: -30)), 'America/St_Johns');
    expect(timeZoneHeader(const Duration(minutes: 17)), 'UTC');
  });

  group('Notifications', () {
    testWidgets('asks the phone only when the switch is turned on, then saves this phone', (tester) async {
      phone(tester);
      final api = FakeApi(alertRoutes());
      final platform = FakePushPlatform();
      final services = await makeServices(api, pushPlatform: platform);
      await pumpApp(tester, services, home: const NotificationsScreen());
      expect(platform.asked, 0);
      expect(find.text('Turn on to hear about messages, comments and more.'), findsOneWidget);

      await tester.tap(find.byKey(const Key('notifications.phone')));
      await settle(tester);
      expect(platform.asked, 1);
      expect(api.count('PUT /push/device'), 1);
      final sent = api.requests.lastWhere((r) => r.path == '/push/device').data as Map;
      expect(sent, {'platform': 'android', 'token': 'fcm-token-for-tests-0123456789'});
      expect(find.text('Revo can tell you when something happens.'), findsOneWidget);

      // A push while the app is open reloads the Alerts number.
      final before = api.count('GET /alerts/unread');
      platform.pushes.add(null);
      await settle(tester);
      expect(api.count('GET /alerts/unread'), before + 1);

      await tester.tap(find.byKey(const Key('notifications.phone')));
      await settle(tester);
      expect(api.count('DELETE /push/device'), 1);
      expect(platform.deleted, 1);
    });

    testWidgets('a "no" from the phone shows how to allow it', (tester) async {
      phone(tester);
      final api = FakeApi(alertRoutes());
      final platform = FakePushPlatform(answer: PushPermission.denied);
      final services = await makeServices(api, pushPlatform: platform);
      await pumpApp(tester, services, home: const NotificationsScreen());
      await tester.tap(find.byKey(const Key('notifications.phone')));
      await settle(tester);
      expect(find.textContaining('Notifications are blocked for Revo'), findsOneWidget);
      expect(api.count('PUT /push/device'), 0);
    });

    testWidgets('a build without push says so; the settings still save with the phone time zone', (tester) async {
      phone(tester);
      final api = FakeApi(alertRoutes());
      final services = await makeServices(api, pushPlatform: const NoPushPlatform());
      await pumpApp(tester, services, home: const NotificationsScreen());
      expect(find.text("Notifications aren't ready yet. Try again later."), findsOneWidget);
      expect(find.byKey(const Key('notifications.phone')), findsNothing);
      expect(find.text('From'), findsOneWidget);

      await tester.tap(find.byKey(const Key('notifications.likes')));
      await settle(tester);
      final sent = api.requests.lastWhere((r) => r.method == 'PUT' && r.path == '/push/settings').data as Map;
      expect(sent['likes'], false);
      expect(sent['follows'], false);
      expect(sent['tzOffset'], testNow.timeZoneOffset.inMinutes);
    });
  });
}
