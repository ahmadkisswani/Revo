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

  /// Goes up on [clear] (sign-out): a load that started before it is dropped when it ends, so
  /// the last person's Inbox never comes back on a shared phone.
  int _generation = 0;

  int get unreadCount => data?.unreadCount ?? 0;

  /// One load at a time; a call while one runs loads once more after it.
  Future<void> load() {
    if (_running != null) {
      _again = true;
      return _running!;
    }
    final generation = _generation;
    late final Future<void> running;
    running = _load(generation).whenComplete(() {
      if (identical(_running, running)) _running = null;
    });
    return _running = running;
  }

  Future<void> _load(int generation) async {
    do {
      _again = false;
      loading = true;
      notifyListeners();
      InboxData? loaded;
      Object? failed;
      try {
        loaded = await _chats.inbox();
      } on Object catch (e) {
        failed = e;
      }
      // Cleared (signed out) while this was loading: the answer is someone else's.
      if (generation != _generation) return;
      data = failed == null ? loaded : data;
      error = failed;
      loading = false;
      notifyListeners();
    } while (_again);
  }

  /// Signed out: forget everything, including a load still on its way.
  void clear() {
    _generation++;
    _running = null;
    _again = false;
    data = null;
    error = null;
    loading = false;
    notifyListeners();
  }

  @override
  void dispose() {
    unawaited(_subscription.cancel());
    super.dispose();
  }
}
