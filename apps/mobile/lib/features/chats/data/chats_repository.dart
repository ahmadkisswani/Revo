import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../../../api/api_client.dart';
import 'chat_models.dart';

/// Copies of the server's limits, only so the app does not send what will be refused. The source
/// is packages/contracts/src/index.ts (MAX_CHAT_PHOTOS, MAX_PHOTO_BYTES), used by
/// apps/api/src/modules/chats/routes.ts and lib/photos.ts. The API does not send them, so
/// test/chats/photo_limits_test.dart fails when they drift. The server's `photo.tooBig` and
/// `chat.tooManyPhotos` errors are still what counts and are shown as they come.
const maxChatPhotos = 4;
const maxPhotoBytes = 5 * 1024 * 1024;

/// A photo picked to send.
class OutgoingPhoto {
  const OutgoingPhoto(this.bytes, this.name);

  final Uint8List bytes;
  final String name;
}

/// A recorded voice note to send.
class OutgoingVoice {
  const OutgoingVoice(this.bytes, this.ms, this.peaks);

  final Uint8List bytes;
  final int ms;

  /// Loudness bars, 0–31 each (worked out on the phone, like the website).
  final List<int> peaks;
}

/// The quick reactions, the same six as the website. Source: CHAT_REACTIONS in
/// packages/contracts/src/index.ts; the server refuses any other (`chat.reaction`).
const chatReactions = ['❤️', '😂', '😮', '😢', '😡', '👍'];

/// The longest voice note (MAX_VOICE_MS in packages/contracts); the recorder stops by itself.
const maxVoiceMs = 120000;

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

  /// A voice note, like the website: the file as `voice`, its length and the loudness bars.
  /// The server checks the format (MP4/AAC here), the size and the 2 minutes.
  Future<ThreadMessage> sendVoice(String id, OutgoingVoice voice) async {
    await _client.freshAccessToken();
    final form = FormData()
      ..fields.add(const MapEntry('body', ''))
      ..fields.add(MapEntry('voiceMs', '${voice.ms}'));
    if (voice.peaks.isNotEmpty) form.fields.add(MapEntry('peaks', jsonEncode(voice.peaks)));
    form.files.add(MapEntry('voice', MultipartFile.fromBytes(voice.bytes, filename: 'voice')));
    final json = await _client.send('POST', '/chats/$id/messages', data: form);
    return ThreadMessage.fromChatJson(json is Map<String, dynamic> ? json : const {});
  }

  /// A GIF by its GIPHY id; the server checks it with GIPHY before keeping it.
  Future<ThreadMessage> sendGif(String id, String gifId) async {
    await _client.freshAccessToken();
    final form = FormData()
      ..fields.add(const MapEntry('body', ''))
      ..fields.add(MapEntry('gif', gifId));
    final json = await _client.send('POST', '/chats/$id/messages', data: form);
    return ThreadMessage.fromChatJson(json is Map<String, dynamic> ? json : const {});
  }

  /// React to a message, or take the reaction back with null (ADR 0037).
  Future<void> react(String id, String messageId, String? emoji) =>
      _client.send('PUT', '/chats/$id/messages/$messageId/reaction', data: {'emoji': emoji});

  /// Unsend my own message: gone for both (the server checks it is mine).
  Future<void> unsend(String id, String messageId) => _client.send('DELETE', '/chats/$id/messages/$messageId');

  /// GIF or sticker search through Revo (no key in the app); trending when [q] is empty.
  Future<GifPage> gifs({String q = '', int offset = 0, required String lang, bool stickers = false}) async =>
      GifPage.fromJson(await _client.getJson('/gifs', query: {
        'type': stickers ? 'stickers' : 'gifs',
        'lang': lang,
        'offset': '$offset',
        if (q.trim().isNotEmpty) 'q': q.trim(),
      }));

  /// A voice note's bytes (only the two people in the chat can load it).
  Future<Uint8List> media(String url) async {
    final response = await _client.dio.get<List<int>>(
      url.replaceFirst('/api/v1', ''),
      options: Options(responseType: ResponseType.bytes),
    );
    return Uint8List.fromList(response.data ?? const []);
  }
}
