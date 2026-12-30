import 'package:flutter/foundation.dart';

import '../../../api/models.dart';
import 'feed_repository.dart';

/// A list of posts with pages, pull-to-refresh and likes. Used by Home and Me.
class PostListController extends ChangeNotifier {
  PostListController(this._load, this._feed);

  final Future<ResultPage<Post>> Function(String? cursor) _load;
  final FeedRepository _feed;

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

  void remove(String id) {
    items = [for (final item in items) if (item.id != id) item];
    notifyListeners();
  }

  void replace(Post post) {
    items = [for (final item in items) item.id == post.id ? post : item];
    notifyListeners();
  }
}
