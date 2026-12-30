import 'dart:async';

import 'package:flutter/foundation.dart';

import 'alert_models.dart';
import 'alerts_repository.dart';
import 'push_platform.dart';

/// The switch "On this phone", like the website's push states.
enum PushState { loading, unavailable, blocked, off, on }

/// Settings → Notifications (ADR 0032, 0080). Push is opt-in: the phone's permission dialog
/// appears only when the person turns the switch on. Who gets told about what is the API's.
class PushController extends ChangeNotifier {
  PushController(this._repo, this._platform, {DateTime Function()? now}) : _now = now ?? DateTime.now;

  final AlertsRepository _repo;
  final PushPlatform _platform;
  final DateTime Function() _now;

  PushState state = PushState.loading;
  PushPrefs? prefs;
  Object? prefsError;
  bool busy = false;

  /// "blocked", "notReady" or "failed" after the switch did not work.
  String? failed;

  final _received = StreamController<void>.broadcast();
  final _opened = StreamController<void>.broadcast();
  final List<StreamSubscription<dynamic>> _subscriptions = [];
  int _generation = 0;

  /// A push arrived while the app is open (the Alerts number reloads).
  Stream<void> get received => _received.stream;

  /// A push was tapped (the app shows Alerts).
  Stream<void> get opened => _opened.stream;

  /// Signed in: if this phone already gets pushes, listen for them. Nothing starts otherwise.
  Future<void> start() async {
    if (!_platform.available) return;
    final generation = _generation;
    try {
      if (await _repo.deviceOn() && generation == _generation) _listen();
    } on Object {
      // Offline: tried again on the next start.
    }
  }

  /// The Notifications screen opened.
  Future<void> load() async {
    final generation = _generation;
    failed = null;
    await Future.wait([_loadState(generation), _loadPrefs(generation)]);
  }

  Future<void> _loadState(int generation) async {
    PushState next;
    try {
      if (!_platform.available) {
        next = PushState.unavailable;
      } else if (await _platform.permission() == PushPermission.denied) {
        next = PushState.blocked;
      } else {
        next = await _repo.deviceOn() ? PushState.on : PushState.off;
      }
    } on Object {
      next = PushState.off;
    }
    if (generation != _generation) return;
    state = next;
    notifyListeners();
  }

  Future<void> _loadPrefs(int generation) async {
    try {
      final loaded = await _repo.pushPrefs();
      if (generation != _generation) return;
      prefs = loaded;
      prefsError = null;
    } on Object catch (e) {
      if (generation != _generation) return;
      prefsError = e;
    }
    notifyListeners();
  }

  /// The switch. On: ask the phone (only now), then save this phone's token. Off: forget it.
  Future<void> turn(bool on) async {
    if (busy) return;
    busy = true;
    failed = null;
    notifyListeners();
    try {
      if (on) {
        final permission = await _platform.requestPermission();
        if (permission != PushPermission.granted) {
          failed = 'blocked';
          state = PushState.blocked;
        } else {
          final token = await _platform.token();
          if (token == null) {
            failed = 'notReady';
          } else {
            await _repo.saveDevice(_platform.platform, token);
            state = PushState.on;
            _listen();
          }
        }
      } else {
        await _repo.removeDevice();
        _stopListening();
        await _platform.deleteToken().catchError((_) {});
        state = PushState.off;
      }
    } on Object {
      failed = 'failed';
    }
    busy = false;
    notifyListeners();
  }

  /// One switch or hour changed; the phone's own time zone goes with it, so quiet hours follow
  /// the person when they travel (like the website).
  Future<void> set(Map<String, Object> change) async {
    final current = prefs;
    if (current == null) return;
    final next = current.copyWith({...change, 'tzOffset': _now().timeZoneOffset.inMinutes});
    prefs = next;
    notifyListeners();
    try {
      prefs = await _repo.savePushPrefs(next);
    } on Object {
      prefs = current;
      failed = 'failed';
    }
    notifyListeners();
  }

  void _listen() {
    if (_subscriptions.isNotEmpty) return;
    _subscriptions
      ..add(_platform.received.listen((_) => _received.add(null), onError: (_) {}))
      ..add(_platform.opened.listen((_) => _opened.add(null), onError: (_) {}))
      ..add(_platform.tokenChanges.listen((token) {
        if (state != PushState.off) unawaited(_repo.saveDevice(_platform.platform, token).catchError((_) {}));
      }, onError: (_) {}));
  }

  void _stopListening() {
    for (final s in _subscriptions) {
      unawaited(s.cancel());
    }
    _subscriptions.clear();
  }

  /// Signed out: the server already forgot this phone; the token is deleted too, so the next
  /// person on this phone must turn push on themselves.
  void clear() {
    _generation++;
    final wasListening = _subscriptions.isNotEmpty;
    _stopListening();
    if (wasListening) unawaited(_platform.deleteToken().catchError((_) {}));
    state = PushState.loading;
    prefs = null;
    prefsError = null;
    failed = null;
    busy = false;
    notifyListeners();
  }

  @override
  void dispose() {
    _stopListening();
    unawaited(_received.close());
    unawaited(_opened.close());
    super.dispose();
  }
}
