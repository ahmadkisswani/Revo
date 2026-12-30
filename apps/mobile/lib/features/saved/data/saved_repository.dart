import '../../../api/api_client.dart';
import '../../../api/models.dart';

/// Saved posts and listings: private, only I see them (ADR 0045).
class SavedRepository {
  SavedRepository(this._client);

  final ApiClient _client;

  Future<ResultPage<Post>> posts({String? cursor}) async =>
      postPageFromJson(await _client.getJson('/posts/saved', query: {if (cursor != null) 'cursor': cursor}));

  Future<List<Listing>> listings() async => listingsFromJson((await _client.getJson('/market/saved'))['listings']);
}
