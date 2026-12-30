import 'dart:typed_data';

import '../../../api/api_client.dart';
import '../../../api/models.dart';
import '../../garage/data/garage_repository.dart';

/// `FollowState`: what the server says after a follow or unfollow.
class FollowState {
  const FollowState({required this.followersCount, required this.followedByMe});

  factory FollowState.fromJson(Json json) => FollowState(
        followersCount: json['followersCount'] is num ? (json['followersCount'] as num).toInt() : 0,
        followedByMe: json['followedByMe'] == true,
      );

  final int followersCount;
  final bool followedByMe;
}

/// /people (profiles, follow, block, avatar), the same calls as apps/web/src/api/people.ts.
/// Every rule (who can see whom, blocks) is the API's.
class PeopleRepository {
  PeopleRepository(this._client);

  final ApiClient _client;

  /// Someone's profile with "do I follow them". A 404: not there, or they blocked me.
  Future<Profile> profile(String id) async => Profile.fromJson(await _client.getJson('/people/id/$id'));

  Future<FollowState> follow(String id, {required bool following}) async => FollowState.fromJson(
        following ? await _client.putJson('/people/id/$id/follow') : await _client.deleteJson('/people/id/$id/follow'),
      );

  /// Returns blockedByMe as the server says it.
  Future<bool> block(String id, {required bool blocking}) async {
    final json =
        blocking ? await _client.putJson('/people/id/$id/block') : await _client.deleteJson('/people/id/$id/block');
    return json['blockedByMe'] == true;
  }

  /// [direction] is 'followers' or 'following'.
  Future<ResultPage<PersonSummary>> follows(String id, String direction, {String? cursor}) async => peoplePageFromJson(
        await _client.getJson('/people/id/$id/$direction', query: {if (cursor != null) 'cursor': cursor}),
      );

  Future<List<Listing>> listings(String id) async => listingsFromJson(await _client.send('GET', '/market/people/$id/listings'));

  /// "Message": opens (or finds) the chat with this person; returns its id.
  Future<String> openChat(String to) async {
    final json = await _client.postJson('/chats', {'to': to});
    return json['id'] is String ? json['id'] as String : '';
  }

  Future<Profile> updateMe({required String displayName, required String bio}) async {
    final json = await _client.send('PATCH', '/people/me', data: {'displayName': displayName, 'bio': bio});
    return Profile.fromJson(json is Map<String, dynamic> ? json : const {});
  }

  Future<Profile> setAvatar(Uint8List bytes) async =>
      Profile.fromJson(await sendPhoto(_client, 'PUT', '/people/me/avatar', bytes));

  Future<Profile> removeAvatar() async => Profile.fromJson(await _client.deleteJson('/people/me/avatar'));

  /// "Use your Google photo" (ADR 0039): is there one to offer.
  Future<bool> googlePhotoAvailable() async => (await _client.getJson('/people/me/google-photo'))['available'] == true;

  Future<Profile> useGooglePhoto() async => Profile.fromJson(await _client.postJson('/people/me/avatar/google', null));
}
