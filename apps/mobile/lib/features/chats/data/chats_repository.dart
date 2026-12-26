import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../../../api/api_client.dart';
import 'chat_models.dart';

/// The same limits as packages/contracts (MAX_CHAT_PHOTOS, MAX_PHOTO_BYTES). The server checks
/// them again and its answer is what counts; the app only avoids sending what will be refused.
const maxChatPhotos = 4;
const maxPhotoBytes = 5 * 1024 * 1024;

/// A photo picked to send.
class OutgoingPhoto {
  const OutgoingPhoto(this.bytes, this.name);

  final Uint8List bytes;
  final String name;
}

/// Talks to /inbox and /chats (ADR 0029, 0054). Every rule (blocks, requests, who can write)
/// is the API's.
class ChatsRepository {
  ChatsRepository(this._client);

  final ApiClient _client;

  Future<InboxData> inbox() async => InboxData.fromJson(await _client.getJson('/inbox'));

  Future<List<ChatSummary>> requests() async {
    final json = await _client.getJson('/chats', query: {'box': 'requests'});
    final list = json['chats'];
    return list is List ? list.whereType<Map<String, dynamic>>().map(ChatSummary.fromJson).toList() : const [];
  }

  /// A 404 (not in the chat, or gone) comes back as an ApiException with status 404.
  Future<ChatThreadPage> thread(String id, {String? cursor}) async =>
      ChatThreadPage.fromJson(await _client.getJson('/chats/$id', query: {if (cursor != null) 'cursor': cursor}));

  Future<void> markRead(String id) => _client.send('POST', '/chats/$id/read');

  Future<void> answer(String id, {required bool accept}) =>
      _client.send('POST', '/chats/$id/${accept ? 'accept' : 'decline'}');

  /// Text and photos in one message (multipart, like the website).
  Future<ThreadMessage> send(String id, String body, List<OutgoingPhoto> photos) async {
    // A form can be sent only once, so the token is made fresh first (no 401 retry needed).
    await _client.freshAccessToken();
    final form = FormData()..fields.add(MapEntry('body', body));
    for (final photo in photos) {
      form.files.add(MapEntry('photos', MultipartFile.fromBytes(photo.bytes, filename: photo.name)));
    }
    final json = await _client.send('POST', '/chats/$id/messages', data: form);
    return ThreadMessage.fromChatJson(json is Map<String, dynamic> ? json : const {});
  }

  /// A voice note's bytes (only the two people in the chat can load it).
  Future<Uint8List> media(String url) async {
    final response = await _client.dio.get<List<int>>(
      url.replaceFirst('/api/v1', ''),
      options: Options(responseType: ResponseType.bytes),
    );
    return Uint8List.fromList(response.data ?? const []);
  }
}
