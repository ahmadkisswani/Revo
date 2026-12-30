import '../../../api/api_client.dart';
import '../../../api/models.dart';

String _s(Object? v) => v is String ? v : '';
int _i(Object? v) => v is num ? v.toInt() : 0;
List<Json> _list(Object? v) => v is List ? v.whereType<Map<String, dynamic>>().toList() : const [];

/// `ExploreTopic`: a chip, with its words in both languages from the server.
class ExploreTopic {
  const ExploreTopic(this.id, this.en, this.ar);

  factory ExploreTopic.fromJson(Json json) {
    final label = json['label'] is Map<String, dynamic> ? json['label'] as Json : const <String, dynamic>{};
    return ExploreTopic(_s(json['id']), _s(label['en']), _s(label['ar']));
  }

  final String id;
  final String en;
  final String ar;

  String label(String language) => language == 'ar' ? ar : en;
}

/// `ExploreItem`: one square on the grid.
class ExploreItem {
  const ExploreItem({required this.postId, required this.photoUrl, required this.photoCount, required this.likeCount});

  factory ExploreItem.fromJson(Json json) => ExploreItem(
        postId: _s(json['postId']),
        photoUrl: _s(json['photoUrl']),
        photoCount: _i(json['photoCount']),
        likeCount: _i(json['likeCount']),
      );

  final String postId;
  final String photoUrl;
  final int photoCount;
  final int likeCount;
}

/// `TrendingTag`.
class TrendingTag {
  const TrendingTag(this.tag, this.people);

  factory TrendingTag.fromJson(Json json) => TrendingTag(_s(json['tag']), _i(json['people']));

  final String tag;
  final int people;
}

/// `Suggestion`: a person to follow and why (ADR 0023).
class Suggestion {
  const Suggestion({required this.id, required this.name, this.avatarUrl, required this.reason});

  factory Suggestion.fromJson(Json json) => Suggestion(
        id: _s(json['id']),
        name: _s(json['displayName']),
        avatarUrl: json['avatarUrl'] is String ? json['avatarUrl'] as String : null,
        reason: json['reason'] is Map<String, dynamic> ? json['reason'] as Json : const {},
      );

  final String id;
  final String name;
  final String? avatarUrl;

  /// {kind: friends, via, count} | {kind: car, car} | {kind: taste} | {kind: popular}
  final Json reason;
}

/// Explore, hashtags and people to follow. Topics, order and what is left out are the server's.
class ExploreRepository {
  ExploreRepository(this._client);

  final ApiClient _client;

  Future<List<ExploreTopic>> topics() async =>
      _list((await _client.getJson('/posts/explore/topics'))['topics']).map(ExploreTopic.fromJson).toList();

  Future<ResultPage<ExploreItem>> explore(String topic, {String? cursor}) async {
    final json = await _client.getJson('/posts/explore', query: {
      if (topic != 'all') 'topic': topic,
      if (cursor != null) 'cursor': cursor,
    });
    return ResultPage(
      _list(json['items']).map(ExploreItem.fromJson).toList(),
      json['nextCursor'] is String ? json['nextCursor'] as String : null,
    );
  }

  Future<List<TrendingTag>> trending() async =>
      _list((await _client.getJson('/posts/tags', query: {'limit': 12}))['tags']).map(TrendingTag.fromJson).toList();

  Future<ResultPage<Post>> tagPosts(String tag, {String? cursor}) async => postPageFromJson(
        await _client.getJson('/posts/tags/${Uri.encodeComponent(tag)}', query: {if (cursor != null) 'cursor': cursor}),
      );

  Future<List<Suggestion>> suggestions({int limit = 10}) async =>
      _list((await _client.getJson('/people/suggestions', query: {'limit': limit}))['people'])
          .map(Suggestion.fromJson)
          .toList();

  Future<void> follow(String id) async => _client.send('PUT', '/people/id/$id/follow');

  /// Never suggested again.
  Future<void> hide(String id) async => _client.send('PUT', '/people/suggestions/$id/hide');
}
