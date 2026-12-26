import '../../../api/api_client.dart';
import '../../../api/models.dart';

class ProfileRepository {
  ProfileRepository(this._client);

  final ApiClient _client;

  Future<Profile> me() async => Profile.fromJson(await _client.getJson('/people/me'));

  Future<ResultPage<Post>> postsBy(String accountId, {String? cursor}) async => postPageFromJson(
        await _client.getJson('/posts/people/$accountId', query: {if (cursor != null) 'cursor': cursor}),
      );
}
