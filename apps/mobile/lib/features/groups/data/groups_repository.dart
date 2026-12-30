import '../../../api/api_client.dart';
import '../../../api/models.dart';
import 'group_models.dart';

/// Talks to /groups. Who may see, join or moderate is the API's (ADR 0030, 0054).
class GroupsRepository {
  GroupsRepository(this._client);

  final ApiClient _client;

  /// Search by name or car; with no words, suggestions (without the groups I'm in).
  Future<List<Group>> find(String q) async =>
      groupsFromJson((await _client.getJson('/groups', query: {if (q.isNotEmpty) 'q': q}))['groups']);

  Future<List<Group>> mine() async => groupsFromJson((await _client.getJson('/groups/mine'))['groups']);

  /// A 404 (gone, or a block between us) comes back as an ApiException with status 404.
  Future<Group> group(String id) async => Group.fromJson(await _client.getJson('/groups/$id'));

  Future<Group> join(String id) async => Group.fromJson(await _client.postJson('/groups/$id/join', null));

  Future<void> leave(String id) async => _client.send('POST', '/groups/$id/leave');

  /// [which]: "active", "pending" (requests) or "banned".
  Future<List<GroupMember>> members(String id, String which) async =>
      membersFromJson((await _client.getJson('/groups/$id/members', query: {'which': which}))['members']);

  Future<void> moderate(String id, String member, String action) async =>
      _client.send('POST', '/groups/$id/members/$member', data: {'action': action, 'hours': 24});

  Future<ResultPage<Post>> posts(String id, {String? cursor}) async => postPageFromJson(
        await _client.getJson('/groups/$id/posts', query: {if (cursor != null) 'cursor': cursor}),
      );
}
