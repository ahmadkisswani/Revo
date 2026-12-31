import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:revo/features/garage/ui/car_screen.dart';
import 'package:revo/features/garage/ui/garage_screen.dart';
import 'package:revo/features/people/data/person_controller.dart';
import 'package:revo/features/people/ui/follows_screen.dart';
import 'package:revo/features/people/ui/profile_screen.dart';
import 'package:revo/features/profile/ui/me_screen.dart';
import 'package:revo/features/settings/ui/settings_screen.dart';
import 'package:revo/api/models.dart';
import 'package:revo/features/feed/data/post_list_controller.dart';
import 'package:revo/features/post/ui/post_screen.dart';
import 'package:revo/features/shell/ui/tab_shell.dart';

import '../support/alerts_fixtures.dart';
import '../support/chat_fixtures.dart';
import '../support/fake_api.dart';
import '../support/groups_fixtures.dart' show postJson;
import '../support/people_fixtures.dart';
import '../support/test_app.dart';

void phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(780, 1688);
  tester.view.devicePixelRatio = 2;
  addTearDown(tester.view.reset);
}

/// The text on the open profile (earlier pages stay in the tree under it).
Finder onProfile(String text) => find.descendant(of: find.byType(ProfileScreen), matching: find.text(text));

String buttonText(WidgetTester tester, String key) {
  final button = tester.widget<ButtonStyleButton>(find.byKey(Key(key)));
  return (button.child! as Text).data!;
}

void main() {
  group('follow and block state', () {
    test('follow shows at once, then the server count', () async {
      final api = FakeApi({
        ...peopleRoutes(),
        'PUT /people/id/u-laith/follow': (_, __) => const FakeResponse(200, {'followersCount': 50, 'followedByMe': true}),
      });
      final services = await makeServices(api);
      final person = PersonController(services.people, 'u-laith');
      await person.load();
      expect(person.profile!.followedByMe, isFalse);
      expect(person.profile!.followersCount, 41);

      final done = person.toggleFollow();
      expect(person.profile!.followedByMe, isTrue);
      expect(person.profile!.followersCount, 42);
      await done;
      expect(person.profile!.followersCount, 50);
      expect(api.count('PUT /people/id/u-laith/follow'), 1);
    });

    test('a refused follow puts the page back and throws', () async {
      final api = FakeApi({
        ...peopleRoutes(),
        'PUT /people/id/u-laith/follow': (_, __) => FakeResponse(403, problem(403, 'person.blocked')),
      });
      final services = await makeServices(api);
      final person = PersonController(services.people, 'u-laith');
      await person.load();
      await expectLater(person.toggleFollow(), throwsA(anything));
      expect(person.profile!.followedByMe, isFalse);
      expect(person.profile!.followersCount, 41);
    });

    test('blocking takes the server answer and ends my follow', () async {
      final api = FakeApi({
        ...peopleRoutes(),
        'GET /people/id/u-laith': (_, __) =>
            FakeResponse(200, profileJson('u-laith', 'Laith Haddad', 'laith', followed: true)),
        'PUT /people/id/u-laith/block': (_, __) => const FakeResponse(200, {'blockedByMe': true}),
        'DELETE /people/id/u-laith/block': (_, __) => const FakeResponse(200, {'blockedByMe': false}),
      });
      final services = await makeServices(api);
      final person = PersonController(services.people, 'u-laith');
      await person.load();
      await person.setBlocked(true);
      expect(person.profile!.blockedByMe, isTrue);
      expect(person.profile!.followedByMe, isFalse);
      await person.setBlocked(false);
      expect(person.profile!.blockedByMe, isFalse);
    });
  });

  testWidgets('profile: Follow becomes Following; Message opens the chat', (tester) async {
    phone(tester);
    final api = FakeApi({
      ...peopleRoutes(),
      'PUT /people/id/u-laith/follow': (_, __) => const FakeResponse(200, {'followersCount': 42, 'followedByMe': true}),
      'POST /chats': (_, __) => const FakeResponse(200, {'id': 'c9'}),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ProfileScreen(personId: 'u-laith'));

    expect(find.text('@laith'), findsOneWidget);
    expect(find.text('Supra A80, Dead Sea road on Sundays.'), findsOneWidget);
    expect(buttonText(tester, 'profile.follow'), 'Follow');
    await tester.tap(find.byKey(const Key('profile.follow')));
    await settle(tester);
    expect(buttonText(tester, 'profile.follow'), 'Following');
    expect(find.text('42'), findsOneWidget);

    await tester.tap(find.byKey(const Key('profile.message')));
    await settle(tester);
    expect(api.count('POST /chats'), 1);
    expect((api.requests.lastWhere((r) => r.path.endsWith('/chats')).data as Map)['to'], 'u-laith');
  });

  testWidgets('block from the menu: asked first, then the notice and Unblock only', (tester) async {
    phone(tester);
    final api = FakeApi({
      ...peopleRoutes(),
      'PUT /people/id/u-laith/block': (_, __) => const FakeResponse(200, {'blockedByMe': true}),
      'DELETE /people/id/u-laith/block': (_, __) => const FakeResponse(200, {'blockedByMe': false}),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ProfileScreen(personId: 'u-laith'));

    await tester.tap(find.byKey(const Key('profile.menu')));
    await settle(tester);
    expect(find.byKey(const Key('menu.reportPerson')), findsOneWidget);
    await tester.tap(find.byKey(const Key('menu.block')));
    await settle(tester);
    expect(find.textContaining('Block \u2068Laith Haddad\u2069?'), findsOneWidget);
    expect(api.count('PUT /people/id/u-laith/block'), 0);
    await tester.tap(find.byKey(const Key('block.yes')));
    await settle(tester);
    expect(api.count('PUT /people/id/u-laith/block'), 1);
    expect(find.byKey(const Key('profile.blockedNotice')), findsOneWidget);
    expect(find.byKey(const Key('profile.follow')), findsNothing);
    expect(find.byKey(const Key('tab.posts')), findsNothing);

    await tester.tap(find.byKey(const Key('profile.unblock')));
    await settle(tester);
    expect(api.count('DELETE /people/id/u-laith/block'), 1);
    expect(find.byKey(const Key('profile.follow')), findsOneWidget);
  });

  testWidgets('someone who blocked me (404) is "not here"', (tester) async {
    phone(tester);
    final services = await makeServices(FakeApi(peopleRoutes()));
    await pumpApp(tester, services, home: const ProfileScreen(personId: 'u-gone'));
    expect(find.text('This person is not here.'), findsOneWidget);
    expect(find.byKey(const Key('profile.menu')), findsNothing);
  });

  testWidgets('report a person from the menu', (tester) async {
    phone(tester);
    final api = FakeApi({...peopleRoutes(), 'POST /reports': (_, __) => const FakeResponse(204)});
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ProfileScreen(personId: 'u-laith'));
    await tester.tap(find.byKey(const Key('profile.menu')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('menu.reportPerson')));
    await settle(tester);
    expect(find.text('Report this person'), findsOneWidget);
  });

  testWidgets('garage tab shows the cars; a car opens its page', (tester) async {
    phone(tester);
    final services = await makeServices(FakeApi(peopleRoutes()));
    await pumpApp(tester, services, home: const ProfileScreen(personId: 'u-laith'));
    await tester.tap(find.byKey(const Key('tab.garage')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('car.car2')));
    await settle(tester);
    expect(find.byKey(const Key('car.title')), findsOneWidget);
    // Not my car: no owner buttons.
    expect(find.byKey(const Key('car.remove')), findsNothing);
  });

  group('tapping a person opens their profile', () {
    testWidgets('from a feed post', (tester) async {
      phone(tester);
      final api = FakeApi({
        ...peopleRoutes(),
        'GET /posts/feed': (_, __) => FakeResponse(200, {
              'items': [
                {...postJson('p1', 'Laith Haddad', 'Sunday run'), 'author': {'id': 'u-laith', 'name': 'Laith Haddad', 'avatarUrl': null}},
              ],
              'nextCursor': null,
            }),
        'GET /people/suggestions': (_, __) => const FakeResponse(200, {'people': []}),
      });
      final services = await makeServices(api);
      await pumpApp(tester, services, home: const TabShell());
      await tester.tap(find.byKey(const Key('author.p1')));
      await settle(tester);
      expect(find.byType(ProfileScreen), findsOneWidget);
      expect(find.text('@laith'), findsOneWidget);
    });

    testWidgets('from a comment', (tester) async {
      phone(tester);
      final api = FakeApi({
        ...peopleRoutes(),
        'GET /posts/p1': (_, __) => FakeResponse(200, postJson('p1', 'Laith Haddad', 'Sunday run')),
        'GET /posts/p1/comments': (_, __) => FakeResponse(200, {
              'items': [
                {
                  'id': 'cm1',
                  'parentId': null,
                  'author': {'id': 'u-dana', 'name': 'Dana Farouk', 'avatarUrl': null},
                  'body': 'Where?',
                  'createdAt': testNow.toIso8601String(),
                  'editedAt': null,
                  'replies': <Object>[],
                },
              ],
              'nextCursor': null,
            }),
      });
      final services = await makeServices(api);
      await pumpApp(tester, services, home: const PostScreen(postId: 'p1'));
      await tester.tap(find.byKey(const Key('commentAuthor.cm1')));
      await settle(tester);
      expect(find.text('@dana'), findsOneWidget);
    });

    testWidgets('from a followers list', (tester) async {
      phone(tester);
      final services = await makeServices(FakeApi(peopleRoutes()));
      await pumpApp(tester, services, home: const FollowsScreen(personId: 'u-laith', direction: 'followers'));
      expect(find.text('@rania'), findsOneWidget);
      await tester.tap(find.byKey(const Key('person.u-dana')));
      await settle(tester);
      expect(onProfile('@dana'), findsOneWidget);
    });

    testWidgets('from a profile\'s followers count', (tester) async {
      phone(tester);
      final services = await makeServices(FakeApi(peopleRoutes()));
      await pumpApp(tester, services, home: const ProfileScreen(personId: 'u-laith'));
      await tester.tap(find.byKey(const Key('stat.followers')));
      await settle(tester);
      expect(find.byType(FollowsScreen), findsOneWidget);
      expect(find.text('Dana Farouk'), findsOneWidget);
    });

    testWidgets('from a "started following you" alert (the followers list)', (tester) async {
      phone(tester);
      final api = FakeApi({
        ...chatRoutes(),
        ...alertRoutes(),
        ...peopleRoutes(),
        'GET /people/id/u-me': (_, __) => FakeResponse(200, profileJson('u-me', 'Ahmad Kisswani', 'ahmad', isMe: true)),
        'GET /people/id/u-me/followers': (_, __) => const FakeResponse(200, {
              'items': [
                {'id': 'u-laith', 'username': 'laith', 'displayName': 'Laith Haddad'},
              ],
              'nextCursor': null,
            }),
      });
      final services = await makeServices(api);
      await pumpApp(tester, services, home: const TabShell(initialTab: alertsTab));
      await settle(tester);
      await tester.tap(find.byKey(const Key('alert.g-follow')));
      await settle(tester);
      expect(find.byType(FollowsScreen), findsOneWidget);
      await tester.tap(find.byKey(const Key('person.u-laith')));
      await settle(tester);
      expect(onProfile('@laith'), findsOneWidget);
    });
  });

  testWidgets('my garage: add a car sends the form and the list reloads', (tester) async {
    phone(tester);
    var cars = <Object>[];
    final api = FakeApi({
      ...peopleRoutes(),
      'GET /garage/me': (_, __) => FakeResponse(200, cars),
      'POST /garage/cars': (_, body) {
        cars = [carJson('car7', 'u-me', 'Toyota', 'Supra', 1998, mine: true)];
        return FakeResponse(201, cars.first);
      },
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const GarageScreen());
    expect(find.text('Add the car you drive. Your feed will then show posts and questions from owners of the same model.'),
        findsOneWidget);
    await tester.tap(find.byKey(const Key('garage.add')));
    await settle(tester);
    await tester.enterText(find.byKey(const Key('car.make')), 'Toyota');
    await tester.enterText(find.byKey(const Key('car.model')), 'Supra');
    await tester.tap(find.byKey(const Key('car.save')));
    await settle(tester);
    final body = api.requests.lastWhere((r) => r.method == 'POST').data as Map;
    expect(body['make'], 'Toyota');
    expect(body['model'], 'Supra');
    expect(find.byKey(const Key('car.car7')), findsOneWidget);
  });

  testWidgets('my car: remove asks first, then goes', (tester) async {
    phone(tester);
    final api = FakeApi({...peopleRoutes(), 'DELETE /garage/cars/car1': (_, __) => const FakeResponse(204)});
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const CarScreen(carId: 'car1'));
    expect(find.byKey(const Key('car.changePhoto')), findsOneWidget);
    await tester.tap(find.byKey(const Key('car.remove')));
    await settle(tester);
    expect(find.text('Remove this car from your garage? Its photo is deleted too.'), findsOneWidget);
    expect(api.count('DELETE /garage/cars/car1'), 0);
    await tester.tap(find.byKey(const Key('car.removeYes')));
    await settle(tester);
    expect(api.count('DELETE /garage/cars/car1'), 1);
  });

  test('after a block, that person\'s posts leave the post lists at once, then the list reloads', () async {
    var blocked = false;
    Map<String, Object?> by(String id, String author) => {...postJson(id, author, 'x'), 'author': {'id': author, 'name': author}};
    final api = FakeApi({
      ...peopleRoutes(),
      'PUT /people/id/u-laith/block': (_, __) {
        blocked = true;
        return const FakeResponse(200, {'blockedByMe': true});
      },
    });
    final services = await makeServices(api);
    var loads = 0;
    final list = PostListController((_) async {
      loads++;
      return ResultPage([if (!blocked) Post.fromJson(by('a', 'u-laith')), Post.fromJson(by('b', 'u-dana'))], null);
    }, services.feed);
    await list.refresh();
    expect(list.items.map((p) => p.author.id), ['u-laith', 'u-dana']);

    final person = PersonController(services.people, 'u-laith', onBlocked: services.feed.purgePerson);
    await person.load();
    await person.setBlocked(true);
    await Future<void>.delayed(Duration.zero);
    expect(list.items.map((p) => p.author.id), ['u-dana']);
    await Future<void>.delayed(const Duration(milliseconds: 10));
    expect(loads, 2);
    expect(list.items.map((p) => p.author.id), ['u-dana']);
    list.dispose();
  });

  testWidgets('sign out asks first, like the website', (tester) async {
    phone(tester);
    final api = FakeApi({'POST /auth/sign-out': (_, __) => const FakeResponse(204)});
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const SettingsScreen());
    // "Signed in as" is the last line: scroll to it, so Sign out above it is on screen too.
    await tester.scrollUntilVisible(find.byKey(const Key('settings.email')), 200, scrollable: find.byType(Scrollable).first);
    await settle(tester);
    expect(find.byKey(const Key('settings.email')), findsOneWidget);
    await tester.tap(find.byKey(const Key('settings.signOut')));
    await settle(tester);
    expect(find.text('Are you sure you want to sign out?'), findsOneWidget);
    expect(api.count('POST /auth/sign-out'), 0);
    await tester.tap(find.byKey(const Key('settings.signOutYes')));
    await settle(tester);
    expect(api.count('POST /auth/sign-out'), 1);
  });

  testWidgets('my own profile: Edit opens my Me page, like the website', (tester) async {
    phone(tester);
    final api = FakeApi({
      ...peopleRoutes(),
      'GET /people/id/u-me': (_, __) => FakeResponse(200, profileJson('u-me', 'Ahmad Kisswani', 'ahmad', isMe: true)),
      'GET /people/me': (_, __) => FakeResponse(200, profileJson('u-me', 'Ahmad Kisswani', 'ahmad', isMe: true)),
      'GET /posts/people/u-me': (_, __) => const FakeResponse(200, {'items': [], 'nextCursor': null}),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ProfileScreen(personId: 'u-me'));
    expect(find.byKey(const Key('profile.follow')), findsNothing);
    await tester.tap(find.byKey(const Key('profile.edit')));
    await settle(tester);
    expect(find.byType(MeScreen), findsOneWidget);
    expect(find.byKey(const Key('me.edit')), findsOneWidget);
  });
}
