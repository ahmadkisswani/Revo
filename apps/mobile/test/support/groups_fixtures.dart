import '../support/fake_api.dart';
import 'test_app.dart';

Map<String, Object?> groupJson(String id, String name,
        {bool public = true, Map<String, Object?>? me, int members = 12, String about = '', String rules = '', String? make, String? model}) =>
    {
      'id': id,
      'name': name,
      'about': about,
      'rules': rules,
      'make': make,
      'model': model,
      'visibility': public ? 'public' : 'private',
      'photoUrl': null,
      'memberCount': members,
      'createdAt': '2026-01-01T00:00:00Z',
      'me': me,
      'canRead': public || me?['status'] == 'active',
    };

Map<String, Object?> memberMe({String role = 'member', String status = 'active', bool canModerate = false}) =>
    {'role': role, 'status': status, 'mutedUntil': null, 'muted': false, 'canModerate': canModerate};

Map<String, Object?> postJson(String id, String author, String body,
        {bool mine = false, bool saved = false, int likes = 0, int comments = 0, String? groupId, int minutesAgo = 5}) =>
    {
      'id': id,
      'kind': 'post',
      'groupId': groupId,
      'author': {'id': 'u-$author', 'name': author, 'avatarUrl': null},
      'body': body,
      'photoUrls': <String>[],
      'car': null,
      'likeCount': likes,
      'commentCount': comments,
      'likedByMe': false,
      'savedByMe': saved,
      'createdAt': testNow.subtract(Duration(minutes: minutesAgo)).toIso8601String(),
      'editedAt': null,
      'mine': mine,
      'canEdit': mine,
      'canDelete': mine,
    };

/// A server that remembers joining and leaving, so the page shows what it now says.
Map<String, FakeHandler> groupRoutes() {
  Map<String, Object?>? supraMe;
  Map<String, Object?>? clubMe;
  return {
    'GET /groups/mine': (_, __) => FakeResponse(200, {
          'groups': [groupJson('g2', 'Amman Supra Owners', me: memberMe(role: 'owner', canModerate: true), members: 48, make: 'Toyota', model: 'Supra')],
        }),
    'GET /groups': (_, __) => FakeResponse(200, {
          'groups': [
            groupJson('g1', 'JDM Jordan', me: supraMe, members: 230, make: 'Toyota'),
            groupJson('g3', 'نادي سيارات الكلاسيك', public: false, me: clubMe, members: 1),
          ],
        }),
    'GET /groups/g1': (_, __) => FakeResponse(200, groupJson('g1', 'JDM Jordan',
        me: supraMe,
        members: 230 + (supraMe == null ? 0 : 1),
        about: 'Japanese cars in Jordan. Meets every Friday.',
        rules: 'Be kind. Car talk only.',
        make: 'Toyota')),
    'POST /groups/g1/join': (_, __) {
      supraMe = memberMe();
      return FakeResponse(200, groupJson('g1', 'JDM Jordan', me: supraMe, members: 231));
    },
    'POST /groups/g1/leave': (_, __) {
      supraMe = null;
      return const FakeResponse(204);
    },
    'GET /groups/g3': (_, __) => FakeResponse(200, groupJson('g3', 'نادي سيارات الكلاسيك', public: false, me: clubMe, members: 1)),
    'POST /groups/g3/join': (_, __) {
      clubMe = memberMe(status: 'pending');
      return FakeResponse(200, groupJson('g3', 'نادي سيارات الكلاسيك', public: false, me: clubMe, members: 1));
    },
    'POST /groups/g3/leave': (_, __) {
      clubMe = null;
      return const FakeResponse(204);
    },
    'GET /groups/g1/posts': (_, __) => FakeResponse(200, {
          'items': [
            postJson('gp1', 'Laith Haddad', 'Friday meet at Abdoun. Bring your JDM! #fridaymeet', groupId: 'g1', likes: 8, comments: 3),
            postJson('gp2', 'Dana Farouk', 'من يعرف محل قطع غيار لتويوتا؟', groupId: 'g1', minutesAgo: 120),
          ],
          'nextCursor': null,
        }),
    'GET /groups/g1/members': (_, __) => const FakeResponse(200, {
          'members': [
            {'id': 'u-laith', 'name': 'Laith Haddad', 'avatarUrl': null, 'role': 'owner', 'status': 'active', 'mutedUntil': null, 'actions': <String>[]},
            {'id': 'u-dana', 'name': 'Dana Farouk', 'avatarUrl': null, 'role': 'moderator', 'status': 'active', 'mutedUntil': null, 'actions': <String>[]},
          ],
        }),
    'GET /groups/g9': (_, __) => FakeResponse(404, problem(404, 'not_found')),
  };
}

Map<String, FakeHandler> exploreRoutes() => {
      'GET /posts/explore/topics': (_, __) => const FakeResponse(200, {
            'topics': [
              {'id': 'all', 'label': {'en': 'All', 'ar': 'الكل'}},
              {'id': 'jdm', 'label': {'en': 'JDM', 'ar': 'ياباني'}},
              {'id': 'classic', 'label': {'en': 'Classics', 'ar': 'كلاسيك'}},
              {'id': 'offroad', 'label': {'en': 'Off-road', 'ar': 'طرق وعرة'}},
            ],
          }),
      'GET /posts/explore': (_, __) => FakeResponse(200, {
            'items': [
              for (var i = 0; i < 7; i++)
                {'postId': 'e$i', 'photoUrl': '/photos/e$i', 'photoCount': i.isEven ? 3 : 1, 'likeCount': 10 + i},
            ],
            'nextCursor': null,
          }),
      'GET /posts/tags': (_, __) => const FakeResponse(200, {
            'tags': [
              {'tag': 'sundayrun', 'people': 14},
              {'tag': 'e46', 'people': 9},
              {'tag': 'تعديل', 'people': 3},
            ],
          }),
      'GET /posts/tags/sundayrun': (_, __) => FakeResponse(200, {
            'items': [postJson('p1', 'Laith Haddad', 'Sunday morning run to the Dead Sea road. #sundayrun', likes: 4, comments: 1)],
            'nextCursor': null,
          }),
      'GET /people/suggestions': (_, __) => const FakeResponse(200, {
            'people': [
              {'id': 'u-sami', 'username': 'sami', 'displayName': 'Sami Nasser', 'bio': null, 'avatarUrl': null, 'followersCount': 30, 'reason': {'kind': 'car', 'car': 'Toyota Supra'}},
              {'id': 'u-rania', 'username': 'rania', 'displayName': 'رانيا خليل', 'bio': null, 'avatarUrl': null, 'followersCount': 12, 'reason': {'kind': 'friends', 'via': 'Dana', 'count': 3}},
            ],
          }),
      'PUT /people/id/u-sami/follow': (_, __) => const FakeResponse(200, {'following': true}),
      'PUT /people/suggestions/u-rania/hide': (_, __) => const FakeResponse(204),
    };

Map<String, FakeHandler> savedRoutes() => {
      'GET /posts/saved': (_, __) => FakeResponse(200, {
            'items': [
              postJson('s1', 'Omar Saleh', 'Best place in Amman for a wheel alignment?', saved: true, comments: 7, minutesAgo: 60 * 26),
              postJson('s2', 'Dana Farouk', 'تغيير زيت في البيت. 5W-30 تخليقي بالكامل.', saved: true, likes: 12, minutesAgo: 90),
            ],
            'nextCursor': null,
          }),
      'GET /market/saved': (_, __) => const FakeResponse(200, {'listings': []}),
      'DELETE /posts/s1/save': (_, __) => const FakeResponse(200, {'savedByMe': false}),
    };
