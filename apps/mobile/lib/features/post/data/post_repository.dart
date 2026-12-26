import '../../../api/api_client.dart';
import '../../../api/models.dart';

class PostRepository {
  PostRepository(this._client);

  final ApiClient _client;

  Future<Post> post(String id) async => Post.fromJson(await _client.getJson('/posts/$id'));

  Future<ResultPage<PostComment>> comments(String postId, {String? cursor}) async => commentPageFromJson(
        await _client.getJson('/posts/$postId/comments', query: {if (cursor != null) 'cursor': cursor}),
      );

  Future<PostComment> addComment(String postId, String body) async =>
      PostComment.fromJson(await _client.postJson('/posts/$postId/comments', {'body': body}));
}
