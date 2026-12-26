import '../../../api/api_client.dart';
import '../../../api/models.dart';

/// The market filters, the same chips as the website. The server does the filtering.
class MarketFilter {
  const MarketFilter({this.category, this.kind});

  final String? category;
  final String? kind;

  static const all = MarketFilter();
  static const carsSale = MarketFilter(category: 'car', kind: 'sale');
  static const carsRent = MarketFilter(category: 'car', kind: 'rent');
  static const parts = MarketFilter(category: 'part');
  static const chips = [all, carsSale, carsRent, parts];
}

/// Talks to /market. Every rule (who sees what, blocks, closed listings) is the API's.
class MarketRepository {
  MarketRepository(this._client);

  final ApiClient _client;

  Future<ResultPage<Listing>> browse(MarketFilter filter, {String? q, String? cursor}) async {
    final words = q?.trim() ?? '';
    return listingPageFromJson(await _client.getJson('/market/listings', query: {
      if (filter.category != null) 'category': filter.category,
      if (filter.kind != null) 'kind': filter.kind,
      if (words.isNotEmpty) 'q': words,
      if (cursor != null) 'cursor': cursor,
    }));
  }

  /// A 404 (gone, or a block between us) comes back as an ApiException with status 404.
  Future<Listing> listing(String id) async => Listing.fromJson(await _client.getJson('/market/listings/$id'));

  Future<Set<String>> savedIds() async =>
      listingsFromJson((await _client.getJson('/market/saved'))['listings']).map((l) => l.id).toSet();

  /// Returns what the server says: saved or not.
  Future<bool> setSaved(String id, {required bool saved}) async {
    final json = saved
        ? await _client.putJson('/market/listings/$id/save')
        : await _client.deleteJson('/market/listings/$id/save');
    return json['savedByMe'] == true;
  }

  /// Starts (or continues) the conversation with the seller.
  Future<Conversation> messageSeller(String listingId, String body) async =>
      Conversation.fromJson(await _client.postJson('/market/listings/$listingId/messages', {'body': body}));

  Future<Thread> thread(String conversationId) async =>
      Thread.fromJson(await _client.getJson('/market/conversations/$conversationId/messages'));

  Future<ChatMessage> reply(String conversationId, String body) async =>
      ChatMessage.fromJson(await _client.postJson('/market/conversations/$conversationId/messages', {'body': body}));
}
