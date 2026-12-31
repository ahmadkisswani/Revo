import 'dart:async';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:revo/api/models.dart';
import 'package:revo/features/feed/ui/home_screen.dart';
import 'package:revo/features/post/ui/post_screen.dart';
import 'package:revo/features/settings/data/export_files.dart';
import 'package:revo/features/settings/ui/account_parts.dart';
import 'package:revo/features/settings/ui/delete_account_screen.dart';
import 'package:revo/features/settings/ui/devices_screen.dart';
import 'package:revo/features/settings/ui/public_links.dart';
import 'package:revo/shared/widgets.dart';
import 'package:revo/features/settings/ui/settings_parts.dart';
import 'package:revo/features/settings/ui/settings_screen.dart';
import 'package:revo/features/settings/ui/standing_screen.dart';

import '../support/fake_api.dart';
import '../support/settings_fixtures.dart';
import '../support/test_app.dart';

void phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(780, 1688);
  tester.view.devicePixelRatio = 2;
  addTearDown(tester.view.reset);
}

Map<String, Object?> _comment(String id, String author, List<Map<String, Object?>> replies) => {
      'id': id,
      'parentId': null,
      'author': {'id': author, 'name': author, 'avatarUrl': null},
      'body': 'hi from $author',
      'createdAt': '2026-12-26T11:00:00Z',
      'editedAt': null,
      'replies': replies,
    };

void main() {
  testWidgets('shared links are off until I say yes, and the switch saves my answer', (tester) async {
    phone(tester);
    Object? sent;
    final api = FakeApi({
      ...settingsRoutes(),
      'PUT /people/me/public-links': (_, body) {
        sent = body;
        return FakeResponse(200, linksJson(allowed: true, decidedAt: '2026-12-26T12:00:00Z'));
      },
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const PublicLinksScreen());
    final toggle = tester.widget<SwitchListTile>(find.byKey(const Key('links.toggle')));
    expect(toggle.value, isFalse);
    expect(api.count('PUT /people/me/public-links'), 0);

    await tester.tap(find.byKey(const Key('links.toggle')));
    await settle(tester);
    expect(sent, {'allowed': true});
    expect(tester.widget<SwitchListTile>(find.byKey(const Key('links.toggle'))).value, isTrue);
    expect(find.textContaining('Your choice was saved on'), findsOneWidget);
  });

  testWidgets('Home asks once about shared links; "Not now" saves no and hides the card', (tester) async {
    phone(tester);
    Object? sent;
    final api = FakeApi({
      ...settingsRoutes(askNow: true),
      'GET /posts/feed': (_, __) => const FakeResponse(200, {'items': [], 'nextCursor': null}),
      'PUT /people/me/public-links': (_, body) {
        sent = body;
        return FakeResponse(200, linksJson(decidedAt: '2026-12-26T12:00:00Z'));
      },
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const HomeScreen());
    expect(find.byKey(const Key('links.ask')), findsOneWidget);
    await tester.tap(find.byKey(const Key('links.notNow')));
    await settle(tester);
    expect(sent, {'allowed': false});
    expect(find.byKey(const Key('links.ask')), findsNothing);
  });

  testWidgets('Home card "Yes" saves yes and hides the card', (tester) async {
    phone(tester);
    Object? sent;
    final api = FakeApi({
      ...settingsRoutes(askNow: true),
      'GET /posts/feed': (_, __) => const FakeResponse(200, {'items': [], 'nextCursor': null}),
      'PUT /people/me/public-links': (_, body) {
        sent = body;
        return FakeResponse(200, linksJson(allowed: true, decidedAt: '2026-12-26T12:00:00Z'));
      },
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const HomeScreen());
    await tester.tap(find.byKey(const Key('links.yes')));
    await settle(tester);
    expect(sent, {'allowed': true});
    expect(find.byKey(const Key('links.ask')), findsNothing);
  });

  testWidgets('no Home card when the server does not ask (askNow false)', (tester) async {
    phone(tester);
    final api = FakeApi({
      ...settingsRoutes(),
      'GET /posts/feed': (_, __) => const FakeResponse(200, {'items': [], 'nextCursor': null}),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const HomeScreen());
    expect(api.count('GET /people/me/public-links'), 1);
    expect(find.byKey(const Key('links.ask')), findsNothing);
  });

  testWidgets('the suspended banner shows on screens opened on top too, and opens the appeal', (tester) async {
    phone(tester);
    final api = FakeApi({
      ...settingsRoutes(),
      'GET /auth/session': (_, __) => const FakeResponse(200, {
            'id': 'u-me',
            'username': 'me',
            'displayName': 'Me',
            'email': 'me@example.com',
            'emailVerified': true,
            'suspendedUntil': '2027-01-02T12:00:00Z',
          }),
    });
    final services = await makeServices(api);
    // Not awaited here: the fake API answers while the app is pumped.
    unawaited(services.session.start());
    await pumpApp(tester, services, home: const DevicesScreen());
    await settle(tester);
    expect(find.byKey(const Key('suspended.banner')), findsOneWidget);
    await tester.tap(find.byKey(const Key('suspended.appeal')));
    await settle(tester);
    expect(find.byType(AppealScreen), findsOneWidget);
    expect(find.byKey(const Key('suspended.banner')), findsOneWidget);
    expect(find.byKey(const Key('appeal.text')), findsOneWidget);
  });

  testWidgets('standing shows each decision in plain words, and one can be appealed', (tester) async {
    phone(tester);
    Object? sent;
    var appeal = false;
    final api = FakeApi({
      ...settingsRoutes(),
      'GET /appeals/mine': (_, __) => FakeResponse(200, {
            'appeal': appeal ? {'status': 'open', 'createdAt': '2026-12-26T12:00:00Z'} : null,
          }),
      'POST /appeals': (_, body) {
        sent = body;
        appeal = true;
        return const FakeResponse(204);
      },
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const StandingScreen());
    expect(find.text('Strikes in the last 30 days: 1'), findsOneWidget);
    // A4: a person looks at it (the website's human-review message).
    expect(find.text('A photo or spam decision: a person will look at it.'), findsOneWidget);
    expect(find.byKey(const Key('decision.d2.appeal')), findsNothing);

    await tester.tap(find.byKey(const Key('decision.d1.appeal')));
    await settle(tester);
    expect(tester.widget<FilledButton>(find.byKey(const Key('appeal.send'))).onPressed, isNull);
    await tester.enterText(find.byKey(const Key('appeal.text')), 'It was a joke between friends.');
    await settle(tester);
    await tester.tap(find.byKey(const Key('appeal.send')));
    await settle(tester);
    expect(sent, {'text': 'It was a joke between friends.', 'decisionId': 'd1'});
    expect(find.byKey(const Key('appeal.waiting')), findsOneWidget);
    expect(api.count('GET /people/me/standing'), 2);
  });

  testWidgets('an appeal too soon after a rejection says to wait', (tester) async {
    phone(tester);
    final api = FakeApi({
      ...settingsRoutes(),
      'POST /appeals': (_, __) => FakeResponse(409, {...problem(409, 'conflict'), 'detail': 'appeal.wait'}),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const StandingScreen());
    await tester.tap(find.byKey(const Key('decision.d1.appeal')));
    await settle(tester);
    await tester.enterText(find.byKey(const Key('appeal.text')), 'Please look again at this.');
    await settle(tester);
    await tester.tap(find.byKey(const Key('appeal.send')));
    await settle(tester);
    expect(find.byKey(const Key('appeal.waiting')), findsNothing);
    expect(find.byType(FormMessage), findsOneWidget);
  });

  testWidgets('devices: sign out another device after asking, then the list reloads', (tester) async {
    phone(tester);
    final revoked = <String>[];
    final api = FakeApi({
      ...settingsRoutes(),
      'DELETE /auth/devices/s2': (_, __) {
        revoked.add('s2');
        return const FakeResponse(204);
      },
      'DELETE /auth/devices/s3': (_, __) {
        revoked.add('s3');
        return const FakeResponse(204);
      },
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const DevicesScreen());
    expect(find.text('Chrome on Windows'), findsOneWidget);
    expect(find.byKey(const Key('device.s1.signOut')), findsNothing);

    await tester.tap(find.byKey(const Key('device.s2.signOut')));
    await settle(tester);
    expect(revoked, isEmpty);
    await tester.tap(find.byKey(const Key('devices.signOutYes')));
    await settle(tester);
    expect(revoked, ['s2']);
    expect(api.count('GET /auth/devices'), 2);

    await tester.tap(find.byKey(const Key('devices.signOutOthers')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('devices.othersYes')));
    await settle(tester);
    expect(revoked, ['s2', 's2', 's3']);
    // This phone is never signed out from here.
    expect(api.count('DELETE /auth/devices/s1'), 0);
  });

  testWidgets('sign out all others goes on past a failure and says how many are left', (tester) async {
    phone(tester);
    final api = FakeApi({
      ...settingsRoutes(),
      'DELETE /auth/devices/s2': (_, __) => FakeResponse(500, problem(500, 'internal')),
      'DELETE /auth/devices/s3': (_, __) => const FakeResponse(204),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const DevicesScreen());
    await tester.tap(find.byKey(const Key('devices.signOutOthers')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('devices.othersYes')));
    await settle(tester);
    expect(api.count('DELETE /auth/devices/s2'), 1);
    expect(api.count('DELETE /auth/devices/s3'), 1);
    expect(api.count('DELETE /auth/devices/s1'), 0);
    expect(find.textContaining('1 could not be signed out'), findsOneWidget);
  });

  testWidgets('delete account: code by email, then the final button, then the grace date', (tester) async {
    phone(tester);
    Object? code;
    final api = FakeApi({
      'POST /auth/delete/code': (_, __) => const FakeResponse(200, {'sent': true}),
      'POST /auth/delete': (_, body) {
        code = body;
        if ((body as Map)['code'] != '123456') return FakeResponse(400, problem(400, 'validation', {'code': 'code.wrong'}));
        return const FakeResponse(200, {'deleteAfter': '2027-01-25T12:00:00Z'});
      },
      'POST /auth/sign-out': (_, __) => const FakeResponse(204),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const DeleteAccountScreen());
    expect(find.byKey(const Key('delete.confirm')), findsNothing);
    await tester.tap(find.byKey(const Key('delete.sendCode')));
    await settle(tester);
    expect(api.count('POST /auth/delete/code'), 1);

    await tester.enterText(find.byKey(const Key('delete.code')), '000000');
    await tester.ensureVisible(find.byKey(const Key('delete.confirm')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('delete.confirm')));
    await settle(tester);
    expect(find.byType(FormMessage), findsOneWidget);

    await tester.enterText(find.byKey(const Key('delete.code')), '123456');
    // The error now sits above the field: bring the button into view first.
    await tester.ensureVisible(find.byKey(const Key('delete.confirm')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('delete.confirm')));
    await settle(tester);
    expect(code, {'code': '123456'});
    expect(find.textContaining('January 25, 2027'), findsOneWidget);
    await tester.ensureVisible(find.byKey(const Key('delete.ok')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('delete.ok')));
    await settle(tester);
    expect(api.count('POST /auth/sign-out'), 1);
  });

  testWidgets('delete account: too many codes says to wait', (tester) async {
    phone(tester);
    final api = FakeApi({'POST /auth/delete/code': (_, __) => FakeResponse(429, problem(429, 'rate_limited'))});
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const DeleteAccountScreen());
    await tester.tap(find.byKey(const Key('delete.sendCode')));
    await settle(tester);
    expect(find.byKey(const Key('delete.code')), findsNothing);
    expect(find.byType(FormMessage), findsOneWidget);
  });

  testWidgets('settings search finds rows by name and says when nothing matches', (tester) async {
    phone(tester);
    final services = await makeServices(FakeApi(settingsRoutes()));
    await pumpApp(tester, services, home: const SettingsScreen());
    expect(find.byKey(const Key('settings.profile')), findsOneWidget);
    await tester.enterText(find.byKey(const Key('settings.search')), 'devi');
    await settle(tester);
    expect(find.byKey(const Key('settings.devices')), findsOneWidget);
    expect(find.byKey(const Key('settings.profile')), findsNothing);
    await tester.enterText(find.byKey(const Key('settings.search')), 'zzzz');
    await settle(tester);
    expect(find.byType(Hint), findsOneWidget);
    expect(find.byKey(const Key('settings.signOut')), findsNothing);
  });

  testWidgets('download my data saves the same file as the website', (tester) async {
    phone(tester);
    final dir = Directory.systemTemp.createTempSync('revo-export-');
    addTearDown(() => dir.deleteSync(recursive: true));
    final api = FakeApi({'GET /people/me/export': (_, __) => const FakeResponse(200, {'account': {'id': 'u-me'}})});
    final services = await makeServices(api, exportFiles: ExportFiles(folder: () async => dir));
    await pumpApp(tester, services, home: const DownloadDataScreen());
    await tester.runAsync(() async {
      await tester.tap(find.byKey(const Key('data.download')));
      await Future<void>.delayed(const Duration(milliseconds: 200));
    });
    await settle(tester);
    final file = File('${dir.path}/revo-data-2026-12-26.json');
    expect(file.existsSync(), isTrue);
    expect(file.readAsStringSync(), contains('"u-me"'));
    expect(find.textContaining('revo-data-2026-12-26.json'), findsOneWidget);
  });

  test('the data file is saved in the private folder and deleted on sign-out', () async {
    final dir = Directory.systemTemp.createTempSync('revo-export-');
    addTearDown(() => dir.deleteSync(recursive: true));
    File('${dir.path}/draft.json').writeAsStringSync('{}');
    final files = ExportFiles(folder: () async => dir);
    final path = await files.save('revo-data-2026-12-26.json', '{"a":1}');
    expect(path, '${dir.path}/revo-data-2026-12-26.json');
    expect(File(path).readAsStringSync(), '{"a":1}');

    final api = FakeApi({'POST /auth/sign-out': (_, __) => const FakeResponse(204)});
    final services = await makeServices(api, exportFiles: files);
    await services.session.signOut();
    expect(File(path).existsSync(), isFalse);
    // Only Revo's data files: anything else in the folder stays.
    expect(File('${dir.path}/draft.json').existsSync(), isTrue);
  });

  test('a blocked person\'s comments and replies leave the thread', () {
    final comments = [
      PostComment.fromJson(_comment('c1', 'u-dana', [_comment('c2', 'u-sami', const [])])),
      PostComment.fromJson(_comment('c3', 'u-sami', [_comment('c4', 'u-dana', const [])])),
    ];
    final left = dropCommentsBy(comments, 'u-sami');
    expect(left.map((c) => c.id), ['c1']);
    expect(left.single.replies, isEmpty);
  });

  testWidgets('blocking someone clears their comments from an open post at once', (tester) async {
    phone(tester);
    final api = FakeApi({
      'GET /posts/p1': (_, __) => const FakeResponse(200, {
            'id': 'p1',
            'kind': 'post',
            'author': {'id': 'u-laith', 'name': 'Laith', 'avatarUrl': null},
            'body': 'Sunday run',
            'photoUrls': <String>[],
            'car': null,
            'likeCount': 0,
            'commentCount': 2,
            'likedByMe': false,
            'savedByMe': false,
            'createdAt': '2026-12-26T11:00:00Z',
            'editedAt': null,
            'mine': false,
            'canEdit': false,
            'canDelete': false,
          }),
      'GET /posts/p1/comments': (_, __) => FakeResponse(200, {
            'items': [_comment('c1', 'u-dana', const []), _comment('c3', 'u-sami', const [])],
            'nextCursor': null,
          }),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const PostScreen(postId: 'p1'));
    expect(find.text('hi from u-sami'), findsOneWidget);
    services.feed.purgePerson('u-sami');
    await settle(tester);
    expect(find.text('hi from u-sami'), findsNothing);
    expect(find.text('hi from u-dana'), findsOneWidget);
  });
}
