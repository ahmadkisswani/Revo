import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:revo/api/api_client.dart';
import 'package:revo/api/api_error.dart';
import 'package:revo/api/device.dart';
import 'package:revo/api/models.dart';
import 'package:revo/api/storage.dart';

import '../support/fake_api.dart';

const device = DeviceIdentity(id: 'device-test-123', name: "Ahmad's phone");

Future<(ApiClient, FakeApi, MemoryStore)> makeClient(FakeApi api, {AppTokens? saved}) async {
  final store = MemoryStore();
  final tokens = TokenStore(store);
  if (saved != null) await tokens.write(saved);
  final client = ApiClient(baseUrl: 'https://revo.test', tokens: tokens, device: device, adapter: api);
  await client.load();
  return (client, api, store);
}

AppTokens pair(String access, String refresh) => AppTokens.fromJson(tokensJson(access, refresh));

String? bearer(RequestOptions request) => request.headers['Authorization'] as String?;

void main() {
  group('headers', () {
    test('every request says it is the app and which device', () async {
      final api = FakeApi({'GET /people/me': (_, __) => const FakeResponse(200, {'id': 'me'})});
      final (client, _, _) = await makeClient(api, saved: pair('a1', 'r1-long-enough-refresh-token'));
      await client.getJson('/people/me');
      final headers = api.requests.single.headers;
      expect(headers['X-Revo-Client'], 'web');
      expect(headers['X-Revo-Device-Id'], device.id);
      expect(headers['Authorization'], 'Bearer a1');
    });

    test('sign-in asks for tokens, sends the device name URI-encoded and saves the tokens', () async {
      final api = FakeApi({
        'POST /auth/sign-in': (_, __) => FakeResponse(200, {
              'id': 'u1',
              'username': 'ahmad',
              'displayName': 'Ahmad',
              'email': 'a@revo.test',
              'emailVerified': true,
              'suspendedUntil': null,
              'tokens': tokensJson('a1', 'r1-long-enough-refresh-token'),
            }),
      });
      final (client, _, store) = await makeClient(api);
      final user = await client.startSession('/auth/sign-in', {'email': 'a@revo.test', 'password': 'x'});
      final request = api.requests.single;
      expect(request.headers['X-Revo-Session'], 'token');
      expect(request.headers['X-Revo-Device-Name'], Uri.encodeComponent("Ahmad's phone"));
      expect(request.headers.containsKey('Authorization'), isFalse);
      expect(user.containsKey('tokens'), isFalse);
      expect(client.hasTokens, isTrue);
      final saved = jsonDecode(store.values['revo.tokens']!) as Map<String, dynamic>;
      expect(saved['accessToken'], 'a1');
    });

    test('a wrong password (401 on sign-in) is an error, not a refresh', () async {
      final api = FakeApi({'POST /auth/sign-in': (_, __) => FakeResponse(401, problem(401, 'unauthenticated'))});
      final (client, _, _) = await makeClient(api);
      await expectLater(
        client.startSession('/auth/sign-in', {'email': 'a@revo.test', 'password': 'x'}),
        throwsA(isA<ApiException>().having((e) => e.code, 'code', 'unauthenticated')),
      );
      expect(api.count('POST /auth/token/refresh'), 0);
    });
  });

  group('refresh', () {
    test('401 -> refresh -> the request is sent again once, with the new token', () async {
      final api = FakeApi();
      api.routes['GET /people/me'] = (request, _) => bearer(request) == 'Bearer a2'
          ? const FakeResponse(200, {'id': 'me'})
          : FakeResponse(401, problem(401, 'unauthenticated'));
      api.routes['POST /auth/token/refresh'] = (request, body) {
        expect((body as Map)['refreshToken'], 'r1-long-enough-refresh-token');
        expect(request.headers['X-Revo-Device-Id'], device.id);
        expect(request.headers['X-Revo-Client'], 'web');
        return FakeResponse(200, tokensJson('a2', 'r2-long-enough-refresh-token'));
      };
      final (client, _, store) = await makeClient(api, saved: pair('a1', 'r1-long-enough-refresh-token'));

      final me = await client.getJson('/people/me');

      expect(me['id'], 'me');
      expect(api.count('GET /people/me'), 2);
      expect(api.count('POST /auth/token/refresh'), 1);
      expect(store.values['revo.tokens'], contains('r2-long-enough-refresh-token'));
    });

    test('a request that still gets 401 after the refresh is not retried again', () async {
      final api = FakeApi({
        'GET /people/me': (_, __) => FakeResponse(401, problem(401, 'unauthenticated')),
        'POST /auth/token/refresh': (_, __) => FakeResponse(200, tokensJson('a2', 'r2-long-enough-refresh-token')),
      });
      final (client, _, _) = await makeClient(api, saved: pair('a1', 'r1-long-enough-refresh-token'));
      await expectLater(client.getJson('/people/me'), throwsA(isA<ApiException>()));
      expect(api.count('GET /people/me'), 2);
      expect(api.count('POST /auth/token/refresh'), 1);
    });

    test('ONE refresh for many requests that get 401 at the same time', () async {
      final release = Completer<void>();
      final api = FakeApi();
      api.routes['GET /posts/feed'] = (request, _) => bearer(request) == 'Bearer a2'
          ? const FakeResponse(200, {'items': [], 'nextCursor': null})
          : FakeResponse(401, problem(401, 'unauthenticated'));
      api.routes['POST /auth/token/refresh'] = (_, __) async {
        await release.future; // keep the refresh in flight while the others arrive
        return FakeResponse(200, tokensJson('a2', 'r2-long-enough-refresh-token'));
      };
      final (client, _, _) = await makeClient(api, saved: pair('a1', 'r1-long-enough-refresh-token'));

      final calls = List.generate(5, (_) => client.getJson('/posts/feed'));
      await pumpEventQueue();
      release.complete();
      final results = await Future.wait(calls);

      expect(results, hasLength(5));
      expect(api.count('POST /auth/token/refresh'), 1);
    });

    test('an access token about to run out is refreshed before the request, once', () async {
      final api = FakeApi({
        'GET /posts/feed': (_, __) => const FakeResponse(200, {'items': [], 'nextCursor': null}),
        'POST /auth/token/refresh': (_, __) => FakeResponse(200, tokensJson('a2', 'r2-long-enough-refresh-token')),
      });
      final soon = AppTokens.fromJson(tokensJson('a1', 'r1-long-enough-refresh-token',
          accessExpires: DateTime.now().add(const Duration(seconds: 5))));
      final (client, _, _) = await makeClient(api, saved: soon);

      await Future.wait([client.getJson('/posts/feed'), client.getJson('/posts/feed')]);

      expect(api.count('POST /auth/token/refresh'), 1);
      expect(api.requests.where((r) => r.path.endsWith('/feed')).map(bearer), everyElement('Bearer a2'));
    });

    test('refresh refused (reuse, 401) -> signed out: tokens deleted, every waiting request fails', () async {
      final api = FakeApi({
        'GET /posts/feed': (_, __) => FakeResponse(401, problem(401, 'unauthenticated')),
        'POST /auth/token/refresh': (_, __) => FakeResponse(401, problem(401, 'unauthenticated')),
      });
      final (client, _, store) = await makeClient(api, saved: pair('a1', 'r1-long-enough-refresh-token'));
      var signedOut = 0;
      client.signedOut.listen((_) => signedOut++);

      final results = await Future.wait(List.generate(3, (_) async {
        try {
          await client.getJson('/posts/feed');
          return 'ok';
        } on ApiException catch (e) {
          return e.code;
        }
      }));

      expect(results, everyElement('unauthenticated'));
      expect(api.count('POST /auth/token/refresh'), 1);
      expect(client.hasTokens, isFalse);
      expect(store.values.containsKey('revo.tokens'), isFalse);
      await pumpEventQueue();
      expect(signedOut, 1);
    });

    test('429 or offline on refresh keeps the sign-in', () async {
      final api = FakeApi({
        'GET /posts/feed': (_, __) => FakeResponse(401, problem(401, 'unauthenticated')),
        'POST /auth/token/refresh': (_, __) => FakeResponse(429, problem(429, 'rate_limited')),
      });
      final (client, _, store) = await makeClient(api, saved: pair('a1', 'r1-long-enough-refresh-token'));
      await expectLater(
        client.getJson('/posts/feed'),
        throwsA(isA<ApiException>().having((e) => e.code, 'code', 'rate_limited')),
      );
      expect(client.hasTokens, isTrue);
      expect(store.values.containsKey('revo.tokens'), isTrue);
    });
  });

  test('device ids match the API check and are kept', () async {
    final store = MemoryStore();
    final first = await loadDevice(store);
    final second = await loadDevice(store);
    expect(first.id, matches(RegExp(r'^[A-Za-z0-9_-]{8,100}$')));
    expect(second.id, first.id);
  });

}
