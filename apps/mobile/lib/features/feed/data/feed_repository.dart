import '../../../api/api_client.dart';
import '../../../api/models.dart';

class FeedRepository {
  FeedRepository(this._client);

  final ApiClient _client;

  /// [scope] is "foryou" or "following"; the server ranks and filters.
  Future<ResultPage<Post>> feed(String scope, {String? cursor}) async => postPageFromJson(
        await _client.getJson('/posts/feed', query: {'scope': scope, if (cursor != null) 'cursor': cursor}),
      );

  Future<LikeState> setLike(String postId, {required bool liked}) async => LikeState.fromJson(
        liked ? await _client.putJson('/posts/$postId/like') : await _client.deleteJson('/posts/$postId/like'),
      );

  /// Save (bookmark) or unsave; returns what the server says.
  Future<bool> setSaved(String postId, {required bool saved}) async {
    final json =
        saved ? await _client.putJson('/posts/$postId/save') : await _client.deleteJson('/posts/$postId/save');
    return json['savedByMe'] == true;
  }

  /// Only offered when the server said canDelete (the author, or a moderator of its group).
  Future<void> delete(String postId) async => _client.send('DELETE', '/posts/$postId');
}

/// Reports (ADR 0031), from a post card, a group, ...
class ReportRepository {
  ReportRepository(this._client);

  final ApiClient _client;

  /// [kind] "post", "group", ...; [reason] one of [reportReasons].
  Future<void> report({required String kind, required String targetId, required String reason, String? note}) async =>
      _client.send('POST', '/reports', data: {
        'kind': kind,
        'targetId': targetId,
        'reason': reason,
        if (note != null && note.isNotEmpty) 'note': note,
      });
}

/// packages/contracts REPORT_REASONS, in the same order.
const reportReasons = ['spam', 'hate', 'harassment', 'sexual', 'violence', 'scam', 'other'];
