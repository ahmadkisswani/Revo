import 'fake_api.dart';
import 'groups_fixtures.dart' show postJson;

Map<String, Object?> profileJson(
  String id,
  String name,
  String username, {
  String? bio,
  bool followed = false,
  bool blocked = false,
  bool isMe = false,
  int followers = 12,
  int following = 4,
  int posts = 1,
}) =>
    {
      'id': id,
      'username': username,
      'displayName': name,
      'bio': bio,
      'joinedAt': '2026-01-01T00:00:00Z',
      'followersCount': followers,
      'followingCount': following,
      'followedByMe': followed,
      'blockedByMe': blocked,
      'avatarUrl': null,
      'postsCount': posts,
      'isMe': isMe,
    };

Map<String, Object?> carJson(String id, String owner, String make, String model, int year,
        {String? nickname, bool mine = false}) =>
    {
      'id': id,
      'ownerId': owner,
      'make': make,
      'model': model,
      'year': year,
      'nickname': nickname,
      'photoUrl': null,
      'createdAt': '2026-06-01T00:00:00Z',
      'mine': mine,
    };

const _empty = {'items': <Object>[], 'nextCursor': null};

/// Laith (someone I can follow), Dana, someone I blocked, someone gone, and my own garage.
Map<String, FakeHandler> peopleRoutes() => {
      'GET /people/id/u-laith': (_, __) => FakeResponse(
            200,
            profileJson('u-laith', 'Laith Haddad', 'laith', bio: 'Supra A80, Dead Sea road on Sundays.', followers: 41, following: 18, posts: 1),
          ),
      'GET /posts/people/u-laith': (_, __) => FakeResponse(200, {
            'items': [postJson('lp1', 'Laith Haddad', 'Sunday run, who is in? #sundayrun', likes: 6)],
            'nextCursor': null,
          }),
      'GET /garage/people/u-laith': (_, __) => FakeResponse(200, [
            carJson('car2', 'u-laith', 'Toyota', 'Supra', 1998, nickname: 'The white one'),
          ]),
      'GET /market/people/u-laith/listings': (_, __) => const FakeResponse(200, <Object>[]),
      'GET /people/id/u-laith/followers': (_, __) => const FakeResponse(200, {
            'items': [
              {'id': 'u-dana', 'username': 'dana', 'displayName': 'Dana Farouk'},
              {'id': 'u-rania', 'username': 'rania', 'displayName': 'رانيا خليل'},
            ],
            'nextCursor': null,
          }),
      'GET /people/id/u-laith/following': (_, __) => const FakeResponse(200, _empty),
      'GET /people/id/u-dana': (_, __) => FakeResponse(200, profileJson('u-dana', 'Dana Farouk', 'dana', posts: 0)),
      'GET /posts/people/u-dana': (_, __) => const FakeResponse(200, _empty),
      'GET /people/id/u-blocked': (_, __) => FakeResponse(200, profileJson('u-blocked', 'Omar Saleh', 'omar', blocked: true)),
      'GET /posts/people/u-blocked': (_, __) => const FakeResponse(200, _empty),
      'GET /people/id/u-gone': (_, __) => FakeResponse(404, problem(404, 'not_found')),
      'GET /posts/people/u-gone': (_, __) => FakeResponse(404, problem(404, 'not_found')),
      'GET /garage/cars/car1': (_, __) =>
          FakeResponse(200, carJson('car1', 'u-me', 'Toyota', 'GR86', 2022, nickname: 'Weekend car', mine: true)),
      'GET /garage/cars/car2': (_, __) =>
          FakeResponse(200, carJson('car2', 'u-laith', 'Toyota', 'Supra', 1998, nickname: 'The white one')),
      'GET /garage/people/u-me': (_, __) => FakeResponse(200, [
            carJson('car1', 'u-me', 'Toyota', 'GR86', 2022, nickname: 'Weekend car', mine: true),
          ]),
      'GET /market/people/u-me/listings': (_, __) => const FakeResponse(200, <Object>[]),
    };
