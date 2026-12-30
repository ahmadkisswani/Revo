import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';

import 'api_client.dart';
import 'api_error.dart';

/// One open WebSocket, as the live connection sees it (a fake one in tests).
abstract class LiveSocket {
  /// Text frames from the server; done when the socket closes.
  Stream<dynamic> get messages;

  /// Why it closed (4401: the sign-in or the access token ended). Null while open.
  int? get closeCode;

  void send(String data);

  Future<void> close();
}

/// Opens a socket to [url] with [headers] (the access token goes in Authorization).
typedef LiveConnector = Future<LiveSocket> Function(Uri url, Map<String, String> headers);

/// Starts a timer (a fake clock in tests).
typedef LiveScheduler = Timer Function(Duration delay, void Function() callback);

/// The server refused to open the socket with HTTP 401: the access token or the sign-in ended
/// while the socket was down.
class LiveUnauthorized implements Exception {
  const LiveUnauthorized();
}

/// The real connector (dart:io).
Future<LiveSocket> ioLiveConnector(Uri url, Map<String, String> headers) async {
  try {
    return _IoSocket(await WebSocket.connect(url.toString(), headers: headers));
  } on WebSocketException catch (e) {
    // dart:io: "... was not upgraded to websocket, HTTP status code: 401".
    if (e.message.contains('status code: 401')) throw const LiveUnauthorized();
    rethrow;
  }
}

class _IoSocket implements LiveSocket {
  _IoSocket(this._socket);

  final WebSocket _socket;

  @override
  Stream<dynamic> get messages => _socket;

  @override
  int? get closeCode => _socket.closeCode;

  @override
  void send(String data) => _socket.add(data);

  @override
  Future<void> close() => _socket.close();
}

/// What the server says changed (`LiveSignal` in packages/contracts).
class LiveSignal {
  const LiveSignal(this.type, {this.chatId, this.conversationId, this.accountId});

  /// Back after a drop: signals may have been missed, so reload what is shown.
  static const resync = LiveSignal('resync');

  static LiveSignal? fromJson(Object? json) {
    if (json is! Map<String, dynamic> || json['type'] is! String) return null;
    String? text(String key) => json[key] is String ? json[key] as String : null;
    return LiveSignal(
      json['type'] as String,
      chatId: text('chatId'),
      conversationId: text('conversationId'),
      accountId: text('accountId'),
    );
  }

  /// "alert", "message" (Market), "chat", "sync", "blocked", or [resync].
  final String type;
  final String? chatId;
  final String? conversationId;
  final String? accountId;

  /// Alerts or their number may have changed.
  bool get touchesAlerts => type == 'alert' || type == 'resync' || type == 'sync';

  /// Something in the Inbox may have changed.
  bool get touchesInbox => type == 'chat' || type == 'message' || type == 'blocked' || type == 'resync' || type == 'sync';
}

/// Keeps one live connection (GET /api/v1/live) open while signed in, like the website's
/// useLiveUpdates (ADR 0012, 0074):
/// - signs in with the phone's access token (refreshed first if it is about to run out);
/// - when it drops it comes back by itself, waiting 2 s, 4 s, ... up to 30 s;
/// - close code 4401 means the token or the sign-in ended: it asks the client's single shared
///   refresh for new tokens and reconnects at once. If the refresh is refused, the client has
///   already ended the sign-in and this stops. Offline refreshes wait like any other drop.
///   A 401 when the socket opens is handled the same way (not retried every 30 s forever);
/// - in the background ([pause]) the socket, ping and reconnect timers stop (battery and radio);
///   [resume] opens it again and tells the screens to reload what they show.
class LiveConnection {
  LiveConnection({
    required ApiClient client,
    LiveConnector? connector,
    LiveScheduler? schedule,
    this.pingEvery = const Duration(seconds: 25),
  })  : _client = client,
        _connector = connector ?? ioLiveConnector,
        _schedule = schedule ?? Timer.new;

  final ApiClient _client;
  final LiveConnector _connector;
  final LiveScheduler _schedule;
  final Duration pingEvery;

  final _signals = StreamController<LiveSignal>.broadcast();

  /// Whether the connection is open now.
  final ValueNotifier<bool> isOpen = ValueNotifier(false);

  Stream<LiveSignal> get signals => _signals.stream;

  bool _running = false;
  bool _paused = false;
  bool _connecting = false;
  bool _wasOpen = false;
  int _retry = 0;
  int _authCloses = 0;
  int _generation = 0;
  LiveSocket? _socket;
  Timer? _reconnect;
  Timer? _ping;

  /// How many reconnects in a row are waiting (for tests).
  int get retry => _retry;

  bool get running => _running;

  bool get paused => _paused;

  /// The wait before reconnect number [retry] (1, 2, ...): 2 s, 4 s, 8 s ... at most 30 s.
  static Duration backoff(int retry) =>
      Duration(milliseconds: math.min(30000, 1000 * math.pow(2, math.max(1, retry)).toInt()));

  Uri get _url {
    final origin = Uri.parse(_client.origin);
    return origin.replace(scheme: origin.scheme == 'https' ? 'wss' : 'ws', path: '/api/v1/live');
  }

  void start() {
    if (_running) return;
    _running = true;
    _retry = 0;
    _authCloses = 0;
    unawaited(_connect());
  }

  Future<void> stop() async {
    _running = false;
    _paused = false;
    _wasOpen = false;
    await _close();
  }

  /// The app went to the background: close the socket and stop the ping and reconnect timers.
  /// The sign-in stays; [resume] comes back (and asks the screens to reload).
  Future<void> pause() async {
    if (_paused) return;
    _paused = true;
    await _close();
  }

  /// The app came back to the front: connect now instead of waiting.
  void resume() {
    _paused = false;
    wake();
  }

  Future<void> _close() async {
    _generation++;
    _connecting = false;
    _reconnect?.cancel();
    _ping?.cancel();
    final socket = _socket;
    _socket = null;
    isOpen.value = false;
    await socket?.close();
  }

  /// Reconnect now instead of waiting (when running, not paused and not already open).
  void wake() {
    if (!_running || _paused || isOpen.value || _connecting) return;
    _reconnect?.cancel();
    _retry = 0;
    unawaited(_connect());
  }

  Future<void> _connect() async {
    if (!_running || _paused) return;
    final generation = ++_generation;
    _connecting = true;
    final token = await _client.freshAccessToken();
    if (generation != _generation || !_running) return;
    if (token == null) {
      // Signed out: nothing to connect as.
      _connecting = false;
      _running = false;
      return;
    }
    final LiveSocket socket;
    try {
      socket = await _connector(_url, _client.liveHeaders(token));
    } on LiveUnauthorized {
      if (generation != _generation) return;
      _connecting = false;
      await _refreshAndReconnect(generation, token);
      return;
    } on Object {
      if (generation != _generation) return;
      _connecting = false;
      _waitAndRetry();
      return;
    }
    if (generation != _generation || !_running) {
      unawaited(socket.close());
      return;
    }
    _connecting = false;
    _socket = socket;
    _retry = 0;
    isOpen.value = true;
    if (_wasOpen) _signals.add(LiveSignal.resync);
    _wasOpen = true;
    _ping?.cancel();
    _ping = _periodic(socket, generation);
    socket.messages.listen(
      (data) => _onData(data),
      onError: (Object _) {},
      onDone: () => unawaited(_onClosed(generation, socket, token)),
      cancelOnError: false,
    );
  }

  Timer _periodic(LiveSocket socket, int generation) => _schedule(pingEvery, () {
        if (generation != _generation || _socket != socket) return;
        try {
          socket.send('ping');
        } on Object {
          // closing; onDone follows
        }
        _ping = _periodic(socket, generation);
      });

  void _onData(Object? data) {
    if (data is! String || data == 'pong') return;
    _authCloses = 0;
    try {
      final signal = LiveSignal.fromJson(jsonDecode(data));
      if (signal != null) _signals.add(signal);
    } on FormatException {
      // ignore anything unexpected
    }
  }

  Future<void> _onClosed(int generation, LiveSocket socket, String usedToken) async {
    if (generation != _generation) return;
    _ping?.cancel();
    _socket = null;
    isOpen.value = false;
    if (!_running) return;
    if (socket.closeCode == 4401) {
      await _refreshAndReconnect(generation, usedToken);
      return;
    }
    _waitAndRetry();
  }

  /// The token was refused (close 4401 or HTTP 401 on open): the client's one shared refresh,
  /// then straight back. A refused refresh has ended the sign-in, so this stops.
  Future<void> _refreshAndReconnect(int generation, String usedToken) async {
    _authCloses++;
    try {
      await _client.refreshFor(usedToken);
    } on SignedOutException {
      // The refresh was refused: the client ended the sign-in (and told the app).
      _running = false;
      return;
    } on ApiException {
      _waitAndRetry();
      return;
    }
    if (generation != _generation || !_running) return;
    // New tokens: straight back, unless the server keeps refusing them.
    if (_authCloses < 3) {
      unawaited(_connect());
    } else {
      _waitAndRetry();
    }
  }

  void _waitAndRetry() {
    if (!_running || _paused) return;
    _retry++;
    _reconnect?.cancel();
    _reconnect = _schedule(backoff(_retry), () => unawaited(_connect()));
  }

  Future<void> dispose() async {
    await stop();
    await _signals.close();
    isOpen.dispose();
  }
}
