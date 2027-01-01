import 'fake_api.dart';
import 'market_fixtures.dart';
import 'test_app.dart';

String ago(Duration d) => testNow.subtract(d).toIso8601String();

Map<String, Object?> chatSummary(
  String id, {
  String name = 'Laith Haddad',
  String preview = 'See you at the meet tonight?',
  bool unread = false,
  bool lastFromMe = false,
  String status = 'open',
  bool needsAnswer = false,
  Duration lastAgo = const Duration(minutes: 5),
}) =>
    {
      'id': id,
      'with': {'id': 'u-$id', 'name': name, 'avatarUrl': null},
      'status': status,
      'needsAnswer': needsAnswer,
      'lastAt': ago(lastAgo),
      'preview': preview,
      'lastFromMe': lastFromMe,
      'unread': unread,
    };

Map<String, Object?> message(String id, String body, Duration before,
        {bool mine = false, List<Object?> media = const [], List<Object?> reactions = const [], String? myReaction}) =>
    {
      'id': id,
      'senderId': mine ? 'me' : 'u-c1',
      'mine': mine,
      'body': body,
      'media': media,
      'reactions': reactions,
      'myReaction': myReaction,
      'createdAt': ago(before),
    };

final inboxJson = {
  'items': [
    {'type': 'chat', 'at': ago(const Duration(minutes: 5)), 'unread': true, 'chat': chatSummary('c1', unread: true)},
    {
      'type': 'market',
      'at': ago(const Duration(hours: 2)),
      'unread': false,
      'conversation': {
        'id': 'cv1',
        'listingId': 'l1',
        'listingTitle': '1998 Toyota Supra',
        'with': {'id': 'u-dana', 'name': 'Dana Farouk'},
        'myRole': 'seller',
        'lastMessage': {'body': 'Is the price final?', 'fromMe': false, 'at': ago(const Duration(hours: 2))},
        'unread': false,
      },
    },
    {
      'type': 'chat',
      'at': ago(const Duration(hours: 5)),
      'unread': false,
      'chat': chatSummary('c2', name: 'سارة الخطيب', preview: 'تمام، نلتقي عند الدوار السابع', lastFromMe: true, lastAgo: const Duration(hours: 5)),
    },
    {
      'type': 'chat',
      'at': ago(const Duration(days: 1)),
      'unread': false,
      'chat': chatSummary('c3', name: 'Omar Saleh', preview: '[photo]', lastAgo: const Duration(days: 1)),
    },
    {
      'type': 'chat',
      'at': ago(const Duration(days: 3)),
      'unread': false,
      'chat': chatSummary('c4', name: '', preview: '[voice]', lastAgo: const Duration(days: 3)),
    },
  ],
  'unreadCount': 1,
  'requests': {
    'count': 2,
    'preview': [chatSummary('r1', name: 'Rami Nasser'), chatSummary('r2', name: 'Noor Ali')],
  },
};

final threadJson = {
  'chat': chatSummary('c1', unread: true),
  'items': [
    message('m1', 'Saw your Supra at the Dead Sea run. Clean build!', const Duration(days: 1, hours: 2)),
    message('m2', 'Thanks! 2JZ, single turbo now.', const Duration(days: 1, hours: 1), mine: true, reactions: [
      {'emoji': '😂', 'accountId': 'u-c1'},
      {'emoji': '❤️', 'accountId': 'me'},
    ], myReaction: '❤️'),
    message('m3', '', const Duration(days: 1), media: [
      {'kind': 'listing', 'id': 'l1', 'url': '/market/l1'},
    ]),
    message('m4', 'مرحبا! هل ستأتي إلى لقاء الليلة؟ meet at 9 PM', const Duration(minutes: 40)),
    message('m5', '', const Duration(minutes: 30), media: [
      {'kind': 'voice', 'url': '/api/v1/chats/c1/media/v1', 'ms': 14000, 'peaks': [4, 9, 14, 20, 26, 18, 12, 8, 16, 24, 30, 22, 14, 9, 5, 11, 19, 27, 21, 13]},
    ]),
    message('m6', 'Yes, see you there 👍', const Duration(minutes: 10), mine: true, reactions: [
      {'emoji': '👍', 'accountId': 'u-c1'},
    ]),
  ],
  'nextCursor': null,
  'otherReadAt': ago(const Duration(minutes: 8)),
};

/// /inbox and /chats answers for widget tests and screenshots (with the Market ones).
Map<String, FakeHandler> chatRoutes() => {
      ...marketRoutes(),
      'GET /inbox': (_, __) => FakeResponse(200, inboxJson),
      'GET /chats/c1': (_, __) => FakeResponse(200, threadJson),
      'GET /gifs': (_, __) => FakeResponse(200, gifsJson),
      'POST /chats/c1/read': (_, __) => const FakeResponse(204),
      'GET /market/conversations/cv1/messages': (_, __) => FakeResponse(200, {
            'conversation': {
              'id': 'cv1',
              'listingId': 'l1',
              'listingTitle': '1998 Toyota Supra',
              'with': {'id': 'u-dana', 'name': 'Dana Farouk'},
            },
            'messages': [
              {'id': 'k1', 'fromMe': false, 'body': 'Hi, is the Supra still for sale?', 'createdAt': ago(const Duration(hours: 3))},
              {'id': 'k2', 'fromMe': true, 'body': 'Yes, come see it this weekend.', 'createdAt': ago(const Duration(hours: 2, minutes: 30))},
              {'id': 'k3', 'fromMe': false, 'body': 'Is the price final?', 'createdAt': ago(const Duration(hours: 2))},
            ],
          }),
    };

Map<String, Object?> gifJson(String id, String title) => {
      'id': id,
      'url': 'https://media.giphy.test/$id.gif',
      'previewUrl': 'https://media.giphy.test/$id-small.gif',
      'width': 200,
      'height': 150,
      'title': title,
    };

final gifsJson = {
  'enabled': true,
  'items': [for (var i = 1; i <= 9; i++) gifJson('g$i', 'Drift $i')],
  'next': null,
};
