import 'package:flutter/foundation.dart';

import 'group_models.dart';
import 'groups_repository.dart';

/// One group's page: the group, join / leave / cancel, and the member lists. After every action
/// the group is loaded again, so the buttons show what the server now says.
class GroupController extends ChangeNotifier {
  GroupController(this._repo, this.id);

  final GroupsRepository _repo;
  final String id;

  Group? group;
  Object? error;
  bool loading = false;
  bool acting = false;

  List<GroupMember> members = const [];
  List<GroupMember> requests = const [];
  List<GroupMember> banned = const [];
  bool membersLoaded = false;

  Future<void> load() async {
    loading = true;
    notifyListeners();
    try {
      group = await _repo.group(id);
      error = null;
    } on Object catch (e) {
      error = e;
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Future<void> _act(Future<void> Function() action) async {
    if (acting) return;
    acting = true;
    notifyListeners();
    try {
      await action();
      group = await _repo.group(id);
      if (membersLoaded) await loadMembers();
    } finally {
      acting = false;
      notifyListeners();
    }
  }

  /// Join (public), ask to join (private) or accept an invite. Throws if the server said no.
  Future<void> join() => _act(() async => group = await _repo.join(id));

  /// Leave, or take back a request.
  Future<void> leave() => _act(() => _repo.leave(id));

  Future<void> moderate(String member, String action) => _act(() => _repo.moderate(id, member, action));

  Future<void> loadMembers() async {
    final g = group;
    if (g == null || !g.canRead) return;
    final mod = g.canModerate;
    final results = await Future.wait([
      _repo.members(id, 'active'),
      if (mod) _repo.members(id, 'pending'),
      if (mod) _repo.members(id, 'banned'),
    ]);
    members = results[0];
    requests = mod ? results[1] : const [];
    banned = mod ? results[2] : const [];
    membersLoaded = true;
    notifyListeners();
  }
}
