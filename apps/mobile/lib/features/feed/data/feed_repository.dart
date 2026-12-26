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
}
