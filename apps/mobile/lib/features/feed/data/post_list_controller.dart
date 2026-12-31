import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../../api/models.dart';
import 'feed_repository.dart';

/// A list of posts with pages, pull-to-refresh and likes. Used by Home and Me.
class PostListController extends ChangeNotifier {
  PostListController(this._load, this._feed, {this.dropUnsaved = false}) {
    _purge = _feed.purged.listen(_dropPerson);
  }

  late final StreamSubscription<String> _purge;
  bool _disposed = false;

  /// Someone I blocked: their posts leave this list now, then it reloads from the server.
  void _dropPerson(String accountId) {
    if (_disposed) return;
    items = [for (final item in items) if (item.author.id != accountId) item];
    notifyListeners();
    unawaited(refresh());
  }

  @override
  void notifyListeners() {
    if (!_disposed) super.notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    unawaited(_purge.cancel());
    super.dispose();
  }

  final Future<ResultPage<Post>> Function(String? cursor) _load;
  final FeedRepository _feed;

  /// The Saved page: a post I unsave leaves the list.
  final bool dropUnsaved;
  final Set<String> saving = {};

  List<Post> items = const [];
  String? _cursor;
  bool loading = false;
  bool loaded = false;
  Object? error;
  final Set<String> liking = {};

  bool get hasMore => _cursor != null;

  Future<void> refresh() async {
    loading = true;
    error = null;
    notifyListeners();
    try {
      final page = await _load(null);
      items = page.items;
      _cursor = page.nextCursor;
      loaded = true;
    } on Object catch (e) {
      error = e;
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> more() async {
    final cursor = _cursor;
    if (loading || cursor == null) return;
    loading = true;
    notifyListeners();
    try {
      final page = await _load(cursor);
      items = [...items, ...page.items];
      _cursor = page.nextCursor;
    } on Object catch (e) {
      error = e;
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  /// Likes or unlikes; the count shown is the server's answer. Throws if it failed.
  Future<void> toggleLike(Post post) async {
    if (!liking.add(post.id)) return;
    notifyListeners();
    try {
      final state = await _feed.setLike(post.id, liked: !post.likedByMe);
      replace(post.withLike(state));
    } finally {
      liking.remove(post.id);
      notifyListeners();
    }
  }

  /// Saves or unsaves; the bookmark shows the server's answer. Throws if it failed.
  Future<void> toggleSave(Post post) async {
    if (!saving.add(post.id)) return;
    notifyListeners();
    try {
      final saved = await _feed.setSaved(post.id, saved: !post.savedByMe);
      if (!saved && dropUnsaved) {
        remove(post.id);
      } else {
        replace(post.withSaved(saved));
      }
    } finally {
      saving.remove(post.id);
      notifyListeners();
    }
  }

  /// Deletes (only offered when the server said canDelete). Throws if it failed.
  Future<void> delete(Post post) async {
    await _feed.delete(post.id);
    remove(post.id);
  }

  void remove(String id) {
    items = [for (final item in items) if (item.id != id) item];
    notifyListeners();
  }

  void replace(Post post) {
    items = [for (final item in items) item.id == post.id ? post : item];
    notifyListeners();
  }
}
