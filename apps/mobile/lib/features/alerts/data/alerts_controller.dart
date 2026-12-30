import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../../api/live.dart';
import 'alert_models.dart';
import 'alerts_repository.dart';

/// The Alerts list and the number on its tab, like the website's useAlerts / useUnreadAlerts:
/// - the number reloads when the live connection says an alert came (or after a drop);
/// - opening the tab loads the list and, when the server says something is unread, marks all
///   read once (the "New" section still shows which rows were new);
/// - the list also reloads on a live alert while it is loaded.
class AlertsController extends ChangeNotifier {
  AlertsController(this._repo, Stream<LiveSignal> signals) {
    _subscription = signals.where((s) => s.touchesAlerts).listen((_) {
      unawaited(refreshUnread());
      if (sections != null) unawaited(load());
    });
  }

  final AlertsRepository _repo;
  late final StreamSubscription<LiveSignal> _subscription;

  int unreadCount = 0;
  List<AlertSection>? sections;
  String? nextCursor;
  Object? error;
  bool loading = false;
  bool loadingMore = false;

  /// Marked read since the tab was last opened.
  bool _marked = false;

  /// Goes up on [clear] (sign-out): answers that started before it are dropped.
  int _generation = 0;

  /// Goes up when the number changes here (marked read): an older unread answer is dropped.
  int _unreadVersion = 0;
  int _listVersion = 0;

  /// The number for the tab (the badge shows at most 99, like the website).
  Future<void> refreshUnread() async {
    final generation = _generation;
    final version = _unreadVersion;
    try {
      final count = await _repo.unread();
      if (generation != _generation || version != _unreadVersion) return;
      unreadCount = count;
      notifyListeners();
    } on Object {
      // The number stays; the next signal or opening the tab tries again.
    }
  }

  /// The Alerts tab was opened: load the newest page and mark them read once.
  Future<void> opened() {
    _marked = false;
    return load();
  }

  Future<void> load() async {
    final generation = _generation;
    final version = ++_listVersion;
    loading = true;
    notifyListeners();
    try {
      final page = await _repo.sections();
      if (generation != _generation || version != _listVersion) return;
      sections = page.sections;
      nextCursor = page.nextCursor;
      error = null;
      if (page.hasUnread && !_marked) unawaited(_markRead(generation));
    } on Object catch (e) {
      if (generation != _generation || version != _listVersion) return;
      error = e;
    }
    loading = false;
    notifyListeners();
  }

  Future<void> loadMore() async {
    final cursor = nextCursor;
    if (cursor == null || loadingMore || loading) return;
    final generation = _generation;
    final version = _listVersion;
    loadingMore = true;
    notifyListeners();
    try {
      final page = await _repo.sections(cursor: cursor);
      if (generation != _generation || version != _listVersion) return;
      sections = joinSections(sections ?? const [], page.sections);
      nextCursor = page.nextCursor;
    } on Object {
      // Scrolling to the end again tries again.
    } finally {
      if (generation == _generation) {
        loadingMore = false;
        notifyListeners();
      }
    }
  }

  Future<void> _markRead(int generation) async {
    _marked = true;
    try {
      await _repo.markAllRead();
      if (generation != _generation) return;
      _unreadVersion++;
      unreadCount = 0;
      notifyListeners();
    } on Object {
      _marked = false;
    }
  }

  /// Signed out: forget everything, including answers still on their way.
  void clear() {
    _generation++;
    unreadCount = 0;
    sections = null;
    nextCursor = null;
    error = null;
    loading = false;
    loadingMore = false;
    _marked = false;
    notifyListeners();
  }

  @override
  void dispose() {
    unawaited(_subscription.cancel());
    super.dispose();
  }
}
