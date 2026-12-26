import 'package:flutter/foundation.dart';

import '../../../api/models.dart';
import 'market_repository.dart';

/// The market feed: one filter chip, the search words, pages, pull-to-refresh.
class MarketController extends ChangeNotifier {
  MarketController(this._market);

  final MarketRepository _market;

  MarketFilter filter = MarketFilter.all;
  String query = '';
  List<Listing> items = const [];
  String? _cursor;
  bool loading = false;
  bool loaded = false;
  Object? error;
  int _generation = 0;

  bool get hasMore => _cursor != null;

  void choose(MarketFilter value) {
    if (identical(value, filter)) return;
    filter = value;
    refresh();
  }

  void search(String words) {
    if (words.trim() == query) return;
    query = words.trim();
    refresh();
  }

  Future<void> refresh() async {
    // An older answer (from the chip before) must not replace a newer one.
    final generation = ++_generation;
    loading = true;
    loaded = false;
    error = null;
    notifyListeners();
    try {
      final page = await _market.browse(filter, q: query, cursor: null);
      if (generation != _generation) return;
      items = page.items;
      _cursor = page.nextCursor;
      loaded = true;
    } on Object catch (e) {
      if (generation != _generation) return;
      error = e;
      items = const [];
    } finally {
      if (generation == _generation) {
        loading = false;
        notifyListeners();
      }
    }
  }

  Future<void> more() async {
    final cursor = _cursor;
    if (loading || cursor == null) return;
    final generation = _generation;
    loading = true;
    notifyListeners();
    try {
      final page = await _market.browse(filter, q: query, cursor: cursor);
      if (generation != _generation) return;
      items = [...items, ...page.items];
      _cursor = page.nextCursor;
    } on Object catch (e) {
      if (generation != _generation) return;
      error = e;
    } finally {
      if (generation == _generation) {
        loading = false;
        notifyListeners();
      }
    }
  }
}

/// Which listings I saved. Loaded once from /market/saved; each change is the server's answer.
class SavedListings extends ChangeNotifier {
  SavedListings(this._market);

  final MarketRepository _market;
  Set<String> _ids = {};
  final Set<String> busy = {};
  bool _loaded = false;

  bool isSaved(String id) => _ids.contains(id);

  Future<void> load({bool force = false}) async {
    if (_loaded && !force) return;
    try {
      _ids = await _market.savedIds();
      _loaded = true;
      notifyListeners();
    } on Object {
      // Not fatal: the buttons show "Save" until the next try.
    }
  }

  /// Throws if the server said no (the screen shows why).
  Future<void> toggle(String id) async {
    if (!busy.add(id)) return;
    notifyListeners();
    try {
      final saved = await _market.setSaved(id, saved: !isSaved(id));
      _ids = {..._ids}..remove(id);
      if (saved) _ids.add(id);
    } finally {
      busy.remove(id);
      notifyListeners();
    }
  }

  void clear() {
    _ids = {};
    _loaded = false;
  }
}
