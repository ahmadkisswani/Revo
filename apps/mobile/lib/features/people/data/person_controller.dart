import 'dart:math' as math;

import 'package:flutter/foundation.dart';

import '../../../api/models.dart';
import 'people_repository.dart';

/// One person's profile page state, like useProfile + useToggleFollow + useToggleBlock on the
/// website: follow shows at once and is put right by the server's answer (or reloaded if it
/// failed); block takes the server's answer and also ends my follow.
class PersonController extends ChangeNotifier {
  PersonController(this._repo, this.id, {this.onBlocked});

  final PeopleRepository _repo;
  final String id;

  /// Told after a block, so the person's posts leave the phone's lists (ADR 0069).
  final void Function(String id)? onBlocked;

  Profile? profile;
  Object? error;
  bool loading = false;
  bool following = false;
  bool blocking = false;
  bool _disposed = false;

  void _changed() {
    if (!_disposed) notifyListeners();
  }

  Future<void> load() async {
    loading = true;
    error = null;
    _changed();
    try {
      profile = await _repo.profile(id);
    } on Object catch (failure) {
      error = failure;
    } finally {
      loading = false;
      _changed();
    }
  }

  /// Follow or unfollow. Throws if the server said no (after putting the page right).
  Future<void> toggleFollow() async {
    final before = profile;
    if (before == null || following) return;
    final want = !before.followedByMe;
    following = true;
    profile = before.copyWith(
      followedByMe: want,
      followersCount: math.max(0, before.followersCount + (want ? 1 : -1)),
    );
    _changed();
    try {
      final state = await _repo.follow(id, following: want);
      profile = profile?.copyWith(followedByMe: state.followedByMe, followersCount: state.followersCount);
    } on Object {
      profile = before;
      // Like the website (onError: refetch): the server's state wins.
      await load();
      rethrow;
    } finally {
      following = false;
      _changed();
    }
  }

  /// Block or unblock. Blocking also ends my follow (the server does it too).
  Future<void> setBlocked(bool block) async {
    final before = profile;
    if (before == null || blocking) return;
    blocking = true;
    _changed();
    try {
      final blocked = await _repo.block(id, blocking: block);
      profile = profile?.copyWith(blockedByMe: blocked, followedByMe: blocked ? false : profile?.followedByMe);
      if (blocked) onBlocked?.call(id);
    } finally {
      blocking = false;
      _changed();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
