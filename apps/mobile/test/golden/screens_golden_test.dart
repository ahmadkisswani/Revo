@Tags(['golden'])
library;

import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:revo/api/models.dart';
import 'package:revo/features/alerts/ui/notifications_screen.dart';
import 'package:revo/features/auth/ui/sign_in_screen.dart';
import 'package:revo/features/auth/ui/sign_up_screen.dart';
import 'package:revo/features/chats/ui/thread_screen.dart';
import 'package:revo/features/compose/ui/compose_screen.dart';
import 'package:revo/features/compose/ui/edit_post_screen.dart';
import 'package:revo/features/explore/ui/explore_screen.dart';
import 'package:revo/features/explore/ui/tag_screen.dart';
import 'package:revo/features/garage/ui/add_car_screen.dart';
import 'package:revo/features/garage/ui/car_screen.dart';
import 'package:revo/features/garage/ui/garage_screen.dart';
import 'package:revo/features/groups/ui/group_page_screen.dart';
import 'package:revo/features/groups/ui/groups_screen.dart';
import 'package:revo/features/legal/ui/legal_screen.dart';
import 'package:revo/features/market/ui/listing_screen.dart';
import 'package:revo/features/people/ui/follows_screen.dart';
import 'package:revo/features/people/ui/profile_screen.dart';
import 'package:revo/features/post/ui/post_screen.dart';
import 'package:revo/features/profile/ui/edit_profile_screen.dart';
import 'package:revo/features/settings/ui/about_you_screen.dart';
import 'package:revo/features/settings/ui/account_parts.dart';
import 'package:revo/features/settings/ui/delete_account_screen.dart';
import 'package:revo/features/settings/ui/devices_screen.dart';
import 'package:revo/features/settings/ui/public_links.dart';
import 'package:revo/features/settings/ui/settings_screen.dart';
import 'package:revo/features/settings/ui/standing_screen.dart';
import 'package:revo/features/saved/ui/saved_screen.dart';
import 'package:revo/features/shell/ui/tab_shell.dart';

import '../support/alerts_fixtures.dart';
import '../support/chat_fixtures.dart';
import '../support/fake_api.dart';
import '../support/groups_fixtures.dart';
import '../support/people_fixtures.dart';
import '../support/settings_fixtures.dart';
import '../support/test_app.dart';

/// Screenshots of every screen in English and Arabic, dark and light, on a 390x844 phone.
/// CI runs `flutter test --tags golden --update-goldens` and uploads test/golden/goldens/
/// so they can be compared with the website's screenshots. They are not committed.
void main() {
  setUpAll(loadFonts);

  final screens = <String, Widget Function()>{
    'sign-in': () => const SignInScreen(),
    'sign-up': () => const SignUpScreen(),
    'home': () => const TabShell(),
    'post': () => const PostScreen(postId: 'p1'),
    'me': () => const TabShell(initialTab: 4),
    'market': () => const TabShell(initialTab: 1),
    'listing': () => const ListingScreen(listingId: 'l1'),
    'listing-part': () => const ListingScreen(listingId: 'l3'),
    'inbox': () => const TabShell(initialTab: 3),
    'thread': () => const ThreadScreen.chat(chatId: 'c1'),
    'thread-market': () => const ThreadScreen.market(conversationId: 'cv1'),
    'compose': () => const ComposeScreen(),
    'compose-question': () => const ComposeScreen(question: true),
    'edit-post': () => EditPostScreen(
          post: Post.fromJson(_post('p9', 'Ahmad Kisswani', 'New tyres on the GR86.', car: '2022 Toyota GR86')),
        ),
    'post-mine': () => const PostScreen(postId: 'p9'),
    'groups': () => const GroupsScreen(),
    'group': () => const GroupPageScreen(groupId: 'g1'),
    'group-private': () => const GroupPageScreen(groupId: 'g3'),
    'explore': () => const ExploreScreen(),
    'tag': () => const TagScreen(tag: 'sundayrun'),
    'saved': () => const SavedScreen(),
    'alerts': () => const TabShell(initialTab: alertsTab),
    'notifications': () => const NotificationsScreen(),
    'garage': () => const GarageScreen(),
    'add-car': () => const AddCarScreen(),
    'car': () => const CarScreen(carId: 'car2'),
    'car-mine': () => const CarScreen(carId: 'car1'),
    'profile': () => const ProfileScreen(personId: 'u-laith'),
    'profile-blocked': () => const ProfileScreen(personId: 'u-blocked'),
    'profile-gone': () => const ProfileScreen(personId: 'u-gone'),
    'followers': () => const FollowsScreen(personId: 'u-laith', direction: 'followers'),
    'edit-profile': () => const EditProfileScreen(),
    'settings': () => const SettingsScreen(),
    'settings-about': () => const AboutYouScreen(),
    'settings-devices': () => const DevicesScreen(),
    'settings-language': () => const SettingsLanguageScreen(),
    'settings-appearance': () => const SettingsThemeScreen(),
    'settings-interests': () => const InterestsScreen(),
    'settings-blocked': () => const BlockedScreen(),
    'settings-standing': () => const StandingScreen(),
    'settings-links': () => const PublicLinksScreen(),
    'settings-data': () => const DownloadDataScreen(),
    'settings-delete': () => const DeleteAccountScreen(),
    'privacy': () => const LegalScreen(kind: LegalKind.privacy),
    'terms': () => const LegalScreen(kind: LegalKind.terms),
    'help': () => const LegalScreen(kind: LegalKind.help),
  };

  for (final language in ['en', 'ar']) {
    for (final dark in [true, false]) {
      for (final entry in screens.entries) {
        final name = '${entry.key}-$language-${dark ? 'dark' : 'light'}';
        testWidgets(name, (tester) async {
          tester.view.physicalSize = const Size(780, 1688);
          tester.view.devicePixelRatio = 2;
          addTearDown(tester.view.reset);
          final services = await makeServices(
            fixtureApi(),
            language: language,
            theme: dark ? ThemeMode.dark : ThemeMode.light,
            signedIn: !entry.key.startsWith('sign'),
            pushPlatform: FakePushPlatform(),
          );
          await pumpApp(tester, services, home: entry.value());
          await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/$name.png'));
        });
      }
    }
  }
}

/// Real letters instead of the test font's boxes: DejaVu Sans (Latin and Arabic, on every
/// Ubuntu runner) as the default family, and the Material icons from the Flutter SDK.
Future<void> loadFonts() async {
  Future<void> load(String family, List<String> paths) async {
    final loader = FontLoader(family);
    var any = false;
    for (final path in paths) {
      final file = File(path);
      if (file.existsSync()) {
        loader.addFont(file.readAsBytes().then((bytes) => ByteData.view(bytes.buffer)));
        any = true;
      }
    }
    if (any) await loader.load();
  }

  const dejavu = '/usr/share/fonts/truetype/dejavu';
  await load('Roboto', ['$dejavu/DejaVuSans.ttf', '$dejavu/DejaVuSans-Bold.ttf']);

  final roots = <String>[
    if (Platform.environment['FLUTTER_ROOT'] != null) Platform.environment['FLUTTER_ROOT']!,
    // flutter_tester lives in <flutter>/bin/cache/artifacts/engine/<platform>/
    File(Platform.resolvedExecutable).parent.parent.parent.parent.parent.parent.path,
  ];
  const icons = 'bin/cache/artifacts/material_fonts/MaterialIcons-Regular.otf';
  final found = roots.map((root) => '$root/$icons').where((path) => File(path).existsSync());
  await load('MaterialIcons', found.take(1).toList());
}

Map<String, Object?> _author(String id, String name) => {'id': id, 'name': name, 'avatarUrl': null};

Map<String, Object?> _post(String id, String author, String body, {String? car, int likes = 0, int comments = 0, bool liked = false, int minutesAgo = 5}) => {
      'id': id,
      'kind': 'post',
      'author': _author('u-$author', author),
      'body': body,
      'photoUrls': <String>[],
      'car': car == null ? null : {'id': 'c-$id', 'title': car, 'photoUrl': null},
      'likeCount': likes,
      'commentCount': comments,
      'likedByMe': liked,
      'savedByMe': false,
      'createdAt': testNow.subtract(Duration(minutes: minutesAgo)).toIso8601String(),
      'editedAt': null,
      'mine': false,
      'canEdit': false,
      'canDelete': false,
    };

FakeApi fixtureApi() {
  final feed = {
    'items': [
      _post('p1', 'Laith Haddad', 'Sunday morning run to the Dead Sea road. Who is coming next week? #sundayrun',
          car: '1998 Toyota Supra', likes: 4, comments: 1),
      _post('p2', 'Dana Farouk', 'تغيير زيت في البيت. 5W-30 تخليقي بالكامل.', car: '2016 Honda Civic', likes: 12, liked: true, minutesAgo: 90),
      _post('p3', 'Omar Saleh', 'Best place in Amman for a wheel alignment?', comments: 7, minutesAgo: 60 * 26),
    ],
    'nextCursor': null,
  };
  return FakeApi({
    ...chatRoutes(),
    ...groupRoutes(),
    ...exploreRoutes(),
    ...savedRoutes(),
    ...alertRoutes(),
    ...peopleRoutes(),
    ...settingsRoutes(),
    'GET /posts/feed': (_, __) => FakeResponse(200, feed),
    'GET /posts/p1': (_, __) => FakeResponse(200, (feed['items']! as List).first),
    'GET /posts/p1/comments': (_, __) => FakeResponse(200, {
          'canPin': false,
          'items': [
            {
              'id': 'c1',
              'postId': 'p1',
              'parentId': null,
              'author': _author('u-dana', 'Dana Farouk'),
              'body': 'Where was this?',
              'createdAt': testNow.subtract(const Duration(minutes: 3)).toIso8601String(),
              'editedAt': null,
              'likeCount': 0,
              'likedByMe': false,
              'pinned': false,
              'canEdit': false,
              'canDelete': false,
              'replies': [
                {
                  'id': 'c2',
                  'postId': 'p1',
                  'parentId': 'c1',
                  'author': _author('u-laith', 'Laith Haddad'),
                  'body': 'طريق البحر الميت',
                  'createdAt': testNow.subtract(const Duration(minutes: 1)).toIso8601String(),
                  'editedAt': null,
                  'likeCount': 0,
                  'likedByMe': false,
                  'pinned': false,
                  'canEdit': false,
                  'canDelete': false,
                  'replies': <Object>[],
                },
              ],
            },
          ],
          'nextCursor': null,
        }),
    'GET /people/me': (_, __) => const FakeResponse(200, {
          'id': 'u-me',
          'username': 'ahmad',
          'displayName': 'Ahmad Kisswani',
          'bio': 'GR86 on weekends, Corolla on weekdays.',
          'joinedAt': '2026-01-01T00:00:00Z',
          'followersCount': 128,
          'followingCount': 54,
          'followedByMe': false,
          'blockedByMe': false,
          'avatarUrl': null,
          'postsCount': 1,
          'isMe': true,
        }),
    'GET /garage/me': (_, __) => FakeResponse(200, [
          carJson('car1', 'u-me', 'Toyota', 'GR86', 2022, nickname: 'Weekend car', mine: true),
          carJson('car3', 'u-me', 'Toyota', 'Corolla', 2019, mine: true),
        ]),
    'GET /posts/p9': (_, __) => FakeResponse(200, {
          ..._post('p9', 'Ahmad Kisswani', 'New tyres on the GR86.', car: '2022 Toyota GR86', likes: 9, minutesAgo: 60 * 30),
          'mine': true,
          'canEdit': true,
          'canDelete': true,
        }),
    'GET /posts/p9/comments': (_, __) => const FakeResponse(200, {'canPin': false, 'items': [], 'nextCursor': null}),
    'GET /posts/people/u-me': (_, __) => FakeResponse(200, {
          'items': [_post('p9', 'Ahmad Kisswani', 'New tyres on the GR86.', car: '2022 Toyota GR86', likes: 9, comments: 2, minutesAgo: 60 * 30)],
          'nextCursor': null,
        }),
  });
}
