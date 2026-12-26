import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../../api/live.dart';
import 'chat_models.dart';
import 'chats_repository.dart';

/// The Inbox list and its unread number (for the tab). Reloads when the live connection says a
/// chat or Market conversation changed, or when it comes back after a drop.
class InboxController extends ChangeNotifier {
  InboxController(this._chats, Stream<LiveSignal> signals) {
    _subscription = signals.where((s) => s.touchesInbox).listen((_) => unawaited(load()));
  }

  final ChatsRepository _chats;
  late final StreamSubscription<LiveSignal> _subscription;

  InboxData? data;
  Object? error;
  bool loading = false;
  Future<void>? _running;
  bool _again = false;

  int get unreadCount => data?.unreadCount ?? 0;

  /// One load at a time; a call while one runs loads once more after it.
  Future<void> load() {
    if (_running != null) {
      _again = true;
      return _running!;
    }
    return _running = _load().whenComplete(() => _running = null);
  }

  Future<void> _load() async {
    do {
      _again = false;
      loading = true;
      notifyListeners();
      try {
        data = await _chats.inbox();
        error = null;
      } on Object catch (e) {
        error = e;
      }
      loading = false;
      notifyListeners();
    } while (_again);
  }

  /// Signed out: forget everything.
  void clear() {
    data = null;
    error = null;
    notifyListeners();
  }

  @override
  void dispose() {
    unawaited(_subscription.cancel());
    super.dispose();
  }
}
