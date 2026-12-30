import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:revo/api/api_client.dart';
import 'package:revo/api/device.dart';
import 'package:revo/api/live.dart';
import 'package:revo/api/models.dart';
import 'package:revo/api/storage.dart';

import '../support/fake_api.dart';

class FakeSocket implements LiveSocket {
  FakeSocket(this.headers);

  final Map<String, String> headers;
  final _controller = StreamController<dynamic>();
  final sent = <String>[];

  @override
  int? closeCode;

  @override
  Stream<dynamic> get messages => _controller.stream;

  @override
  void send(String data) => sent.add(data);

  void serverSends(String data) => _controller.add(data);

  /// The server (or the network) ends the connection.
  void drop(int code) {
    closeCode = code;
    unawaited(_controller.close());
  }

  @override
  Future<void> close() async {
    closeCode ??= 1000;
    if (!_controller.isClosed) await _controller.close();
  }
}

class FakeTimer implements Timer {
  FakeTimer(this.delay, this.callback);

  final Duration delay;
  final void Function() callback;
  bool _active = true;

  @override
  bool get isActive => _active;

  @override
  void cancel() => _active = false;

  @override
  int get tick => 0;

  void fire() {
    if (!_active) return;
    _active = false;
    callback();
  }
}

/// Lets the futures and stream events in flight finish.
Future<void> flush() async {
  for (var i = 0; i < 20; i++) {
    await Future<void>.delayed(Duration.zero);
  }
}

class Harness {
  Harness._(this.client, this.api, this.live);

  final ApiClient client;
  final FakeApi api;
  final LiveConnection live;
  final sockets = <FakeSocket>[];
  final timers = <FakeTimer>[];

  /// Connect attempts that fail (no network) while true.
  bool offline = false;

  /// Connect attempts that get HTTP 401 (the token was refused) while true.
  bool unauthorized = false;

  /// Reconnect timers still waiting (the ping timers are not counted).
  List<FakeTimer> get waiting => timers.where((t) => t.isActive && t.delay != const Duration(seconds: 25)).toList();

  static Future<Harness> make(Map<String, FakeHandler> routes) async {
    final api = FakeApi(routes);
    final tokens = TokenStore(MemoryStore());
    await tokens.write(AppTokens.fromJson(tokensJson('a1', 'r1-long-enough-refresh-token')));
    final client = ApiClient(
      baseUrl: 'https://revo.test',
      tokens: tokens,
      device: const DeviceIdentity(id: 'device-test-123', name: 'Test phone'),
      adapter: api,
    );
    await client.load();
    late Harness harness;
    final live = LiveConnection(
      client: client,
      connector: (url, headers) async {
        expect(url.toString(), 'wss://revo.test/api/v1/live');
        if (harness.offline) throw Exception('offline');
        if (harness.unauthorized) {
          harness.unauthorized = false;
          throw const LiveUnauthorized();
        }
        final socket = FakeSocket(headers);
        harness.sockets.add(socket);
        return socket;
      },
      schedule: (delay, callback) {
        final timer = FakeTimer(delay, callback);
        harness.timers.add(timer);
        return timer;
      },
    );
    harness = Harness._(client, api, live);
    return harness;
  }
}

void main() {
  test('opens with the access token and passes the server signals on', () async {
    final h = await Harness.make({});
    final signals = <LiveSignal>[];
    h.live.signals.listen(signals.add);
    h.live.start();
    await flush();

    expect(h.sockets, hasLength(1));
    expect(h.sockets.single.headers['Authorization'], 'Bearer a1');
    expect(h.sockets.single.headers['X-Revo-Client'], 'web');
    expect(h.live.isOpen.value, isTrue);

    h.sockets.single.serverSends('{"type":"chat","chatId":"c1"}');
    h.sockets.single.serverSends('pong');
    h.sockets.single.serverSends('not json');
    await flush();
    expect(signals.map((s) => '${s.type}:${s.chatId}'), ['chat:c1']);
    await h.live.stop();
  });

  test('a drop reconnects after 2 s, 4 s, 8 s ... and a reconnect asks to reload what is shown', () async {
    final h = await Harness.make({});
    final signals = <LiveSignal>[];
    h.live.signals.listen(signals.add);
    h.live.start();
    await flush();

    h.offline = true;
    h.sockets.single.drop(1006);
    await flush();
    expect(h.live.isOpen.value, isFalse);
    expect(h.waiting.single.delay, const Duration(seconds: 2));

    h.waiting.single.fire();
    await flush();
    expect(h.waiting.single.delay, const Duration(seconds: 4));

    h.offline = false;
    h.waiting.single.fire();
    await flush();
    expect(h.sockets, hasLength(2));
    expect(h.live.isOpen.value, isTrue);
    expect(h.live.retry, 0);
    expect(signals.single.type, 'resync');
    expect(h.waiting, isEmpty);
    await h.live.stop();
  });

  test('backoff grows to 30 s and stays there', () {
    expect(LiveConnection.backoff(1), const Duration(seconds: 2));
    expect(LiveConnection.backoff(2), const Duration(seconds: 4));
    expect(LiveConnection.backoff(4), const Duration(seconds: 16));
    expect(LiveConnection.backoff(5), const Duration(seconds: 30));
    expect(LiveConnection.backoff(50), const Duration(seconds: 30));
  });

  test('close 4401: one refresh, then straight back with the new token', () async {
    final h = await Harness.make({
      'POST /auth/token/refresh': (_, __) => FakeResponse(200, tokensJson('a2', 'r2-long-enough-refresh-token')),
    });
    h.live.start();
    await flush();

    h.sockets.single.drop(4401);
    await flush();

    expect(h.api.count('POST /auth/token/refresh'), 1);
    expect(h.sockets, hasLength(2));
    expect(h.sockets.last.headers['Authorization'], 'Bearer a2');
    expect(h.waiting, isEmpty);
    expect(h.client.hasTokens, isTrue);
    await h.live.stop();
  });

  test('close 4401 while requests also get 401: still only one refresh', () async {
    final h = await Harness.make({
      'POST /auth/token/refresh': (_, __) async {
        await Future<void>.delayed(const Duration(milliseconds: 5));
        return FakeResponse(200, tokensJson('a2', 'r2-long-enough-refresh-token'));
      },
      'GET /inbox': (request, __) => request.headers['Authorization'] == 'Bearer a2'
          ? const FakeResponse(200, {'items': [], 'unreadCount': 0})
          : FakeResponse(401, problem(401, 'unauthenticated')),
    });
    h.live.start();
    await flush();

    h.sockets.single.drop(4401);
    final calls = [h.client.getJson('/inbox'), h.client.getJson('/inbox')];
    await Future.wait(calls);
    await Future<void>.delayed(const Duration(milliseconds: 20));
    await flush();

    expect(h.api.count('POST /auth/token/refresh'), 1);
    expect(h.sockets.last.headers['Authorization'], 'Bearer a2');
    await h.live.stop();
  });

  test('close 4401 and the refresh is refused: signed out, no reconnect', () async {
    final h = await Harness.make({
      'POST /auth/token/refresh': (_, __) => FakeResponse(401, problem(401, 'unauthenticated')),
    });
    var signedOut = 0;
    h.client.signedOut.listen((_) => signedOut++);
    h.live.start();
    await flush();

    h.sockets.single.drop(4401);
    await flush();

    expect(signedOut, 1);
    expect(h.client.hasTokens, isFalse);
    expect(h.live.running, isFalse);
    expect(h.sockets, hasLength(1));
    expect(h.waiting, isEmpty);
  });

  test('close 4401 and the refresh cannot reach the server: keeps the sign-in, tries again later', () async {
    final h = await Harness.make({
      'POST /auth/token/refresh': (_, __) => FakeResponse(503, problem(503, 'unavailable')),
    });
    h.live.start();
    await flush();

    h.sockets.single.drop(4401);
    await flush();

    expect(h.client.hasTokens, isTrue);
    expect(h.waiting.single.delay, const Duration(seconds: 2));
    await h.live.stop();
    expect(h.waiting, isEmpty);
  });

  test('stop closes the socket and nothing reconnects', () async {
    final h = await Harness.make({});
    h.live.start();
    await flush();
    await h.live.stop();
    await flush();
    expect(h.sockets.single.closeCode, 1000);
    expect(h.waiting, isEmpty);
    expect(h.sockets, hasLength(1));
  });

  test('a ping every 25 s keeps the connection open', () async {
    final h = await Harness.make({});
    h.live.start();
    await flush();
    final ping = h.timers.firstWhere((t) => t.delay == const Duration(seconds: 25));
    ping.fire();
    expect(h.sockets.single.sent, ['ping']);
    await h.live.stop();
  });

  test('HTTP 401 when the socket opens: one refresh, then straight back with the new token', () async {
    final h = await Harness.make({
      'POST /auth/token/refresh': (_, __) => FakeResponse(200, tokensJson('a2', 'r2-long-enough-refresh-token')),
    });
    h.unauthorized = true;
    h.live.start();
    await flush();

    expect(h.api.count('POST /auth/token/refresh'), 1);
    expect(h.sockets, hasLength(1));
    expect(h.sockets.single.headers['Authorization'], 'Bearer a2');
    expect(h.waiting, isEmpty);
    await h.live.stop();
  });

  test('HTTP 401 when the socket opens and the refresh is refused: signed out, no 30 s retries', () async {
    final h = await Harness.make({
      'POST /auth/token/refresh': (_, __) => FakeResponse(401, problem(401, 'unauthenticated')),
    });
    var signedOut = 0;
    h.client.signedOut.listen((_) => signedOut++);
    h.unauthorized = true;
    h.live.start();
    await flush();

    expect(signedOut, 1);
    expect(h.live.running, isFalse);
    expect(h.sockets, isEmpty);
    expect(h.waiting, isEmpty);
  });

  test('pause (background) closes the socket and stops the ping and reconnects; resume reopens and reloads',
      () async {
    final h = await Harness.make({});
    final signals = <LiveSignal>[];
    h.live.signals.listen(signals.add);
    h.live.start();
    await flush();

    await h.live.pause();
    await flush();
    expect(h.sockets.single.closeCode, 1000);
    expect(h.live.isOpen.value, isFalse);
    expect(h.timers.where((t) => t.isActive), isEmpty, reason: 'no ping or reconnect timer in the background');
    expect(h.live.running, isTrue, reason: 'still signed in');

    // A drop while in the background does not start a reconnect either.
    h.live.wake();
    await flush();
    expect(h.sockets, hasLength(1));

    h.live.resume();
    await flush();
    expect(h.sockets, hasLength(2));
    expect(h.live.isOpen.value, isTrue);
    expect(signals.map((s) => s.type), ['resync']);
    await h.live.stop();
  });

  test('pause while a reconnect waits: the timer is cancelled', () async {
    final h = await Harness.make({});
    h.live.start();
    await flush();
    h.sockets.single.drop(1006);
    await flush();
    expect(h.waiting, hasLength(1));

    await h.live.pause();
    expect(h.waiting, isEmpty);
    h.live.resume();
    await flush();
    expect(h.sockets, hasLength(2));
    await h.live.stop();
  });
}
