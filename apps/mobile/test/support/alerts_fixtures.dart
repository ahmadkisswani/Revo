import 'dart:async';

import 'package:revo/features/alerts/data/push_platform.dart';

import 'fake_api.dart';
import 'test_app.dart';

String _ago(Duration d) => testNow.subtract(d).toIso8601String();

Map<String, Object?> _actor(String id, String name) => {'id': id, 'name': name, 'avatarUrl': null};

Map<String, Object?> alertGroupJson(
  String key,
  String kind, {
  required List<Map<String, Object?>> actors,
  int? count,
  String? snippet,
  Map<String, String>? group,
  required Duration ago,
  bool unread = false,
  required String targetType,
  required String targetId,
}) =>
    {
      'key': key,
      'kind': kind,
      'actors': actors,
      'count': count ?? actors.length,
      'postId': targetType == 'post' ? targetId : null,
      'group': group,
      'snippet': snippet,
      'latestAt': _ago(ago),
      'unread': unread,
      'target': {'type': targetType, 'id': targetId},
    };

final laith = _actor('u-laith', 'Laith Haddad');
final dana = _actor('u-dana', 'Dana Farouk');
final omar = _actor('u-omar', 'Omar Saleh');
final rania = _actor('u-rania', 'رانيا خليل');

/// Every kind the website shows, in all four sections.
Map<String, Object?> alertSectionsJson({bool hasUnread = true}) => {
      'sections': [
        {
          'key': 'new',
          'groups': [
            alertGroupJson('g-like', 'like',
                actors: [laith, dana, omar], count: 5, ago: const Duration(minutes: 4), unread: true, targetType: 'post', targetId: 'p1'),
            alertGroupJson('g-comment', 'comment',
                actors: [rania], snippet: 'وين كان هالمكان؟', ago: const Duration(minutes: 20), unread: true, targetType: 'post', targetId: 'p1'),
            alertGroupJson('g-invite', 'group_invite',
                actors: [omar], group: {'id': 'g1', 'name': 'Amman Night Runs'}, ago: const Duration(hours: 1), unread: true,
                targetType: 'group', targetId: 'g1'),
          ],
        },
        {
          'key': 'today',
          'groups': [
            alertGroupJson('g-follow', 'follow', actors: [dana, laith], ago: const Duration(hours: 3), targetType: 'followers', targetId: 'u-me'),
            alertGroupJson('g-reply', 'reply',
                actors: [laith], snippet: 'See you at the seventh circle', ago: const Duration(hours: 5), targetType: 'post', targetId: 'p1'),
          ],
        },
        {
          'key': 'week',
          'groups': [
            alertGroupJson('g-mention', 'mention', actors: [omar], ago: const Duration(days: 2), targetType: 'post', targetId: 'p1'),
            alertGroupJson('g-follow3', 'follow', actors: [rania, omar, dana], count: 3, ago: const Duration(days: 3), targetType: 'followers', targetId: 'u-me'),
          ],
        },
        {
          'key': 'earlier',
          'groups': [
            alertGroupJson('g-request', 'group_request',
                actors: [dana], group: {'id': 'g1', 'name': 'نادي سيارات عمّان'}, ago: const Duration(days: 12), targetType: 'group', targetId: 'g1'),
          ],
        },
      ],
      'nextCursor': null,
      'timeZone': 'Etc/GMT-3',
      'hasUnread': hasUnread,
      'moreHistory': false,
    };

const pushPrefsJson = {
  'likes': true,
  'comments': true,
  'follows': false,
  'messages': true,
  'groups': true,
  'quiet': true,
  'quietFrom': 23,
  'quietTo': 7,
  'tzOffset': 180,
};

Map<String, FakeHandler> alertRoutes({int unread = 3}) => {
      'GET /alerts/sections': (_, __) => FakeResponse(200, alertSectionsJson()),
      'GET /alerts/unread': (_, __) => FakeResponse(200, {'count': unread}),
      'POST /alerts/read': (_, __) => const FakeResponse(204),
      'GET /push/settings': (_, __) => const FakeResponse(200, pushPrefsJson),
      'PUT /push/settings': (_, body) => FakeResponse(200, body),
      'GET /push/device': (_, __) => const FakeResponse(200, {'on': false}),
      'PUT /push/device': (_, __) => const FakeResponse(204),
      'DELETE /push/device': (_, __) => const FakeResponse(204),
    };

/// A phone push service in tests: counts what the app asked.
class FakePushPlatform implements PushPlatform {
  FakePushPlatform({this.available = true, this.answer = PushPermission.granted, this.current = PushPermission.notAsked});

  @override
  final bool available;
  PushPermission answer;
  PushPermission current;
  int asked = 0;
  int deleted = 0;
  final tokens = StreamController<String>.broadcast();
  final pushes = StreamController<void>.broadcast();
  final taps = StreamController<void>.broadcast();

  @override
  String get platform => 'android';
  @override
  Future<PushPermission> permission() async => current;
  @override
  Future<PushPermission> requestPermission() async {
    asked++;
    return current = answer;
  }

  @override
  Future<String?> token() async => 'fcm-token-for-tests-0123456789';
  @override
  Future<void> deleteToken() async => deleted++;
  @override
  Stream<String> get tokenChanges => tokens.stream;
  @override
  Stream<void> get received => pushes.stream;
  @override
  Stream<void> get opened => taps.stream;
}
