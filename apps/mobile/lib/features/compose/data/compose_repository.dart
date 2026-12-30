import 'package:dio/dio.dart';

import '../../../api/api_client.dart';
import '../../../api/models.dart';
import '../../chats/data/chats_repository.dart';

/// Copies of the server's limits (packages/contracts: MAX_POST_PHOTOS, MAX_POST_CHARS,
/// POPULAR_MAKES), only so the composer looks like the website's (4 photo places, the make
/// suggestions). test/compose/post_limits_test.dart fails when they drift. The server's errors
/// (`post.photos.full`, `post.body.tooLong`, ...) still decide and are shown as they come.
const maxPostPhotos = 4;
const maxPostChars = 2000;
const maxTopicChars = 40;
const popularMakes = [
  'Toyota', 'Hyundai', 'Kia', 'Nissan', 'Honda', 'Mercedes-Benz', 'BMW', 'Volkswagen', 'Ford', //
  'Chevrolet', 'Mitsubishi', 'Lexus', 'Mazda', 'Audi', 'Jeep', 'Land Rover', 'Porsche', 'Subaru',
  'Peugeot', 'Renault', 'Tesla', 'Volvo', 'Dodge', 'GMC', 'Suzuki', 'Skoda', 'Fiat', 'Jaguar',
  'Infiniti', 'Genesis', 'BYD', 'Chery', 'Geely', 'MG',
];

/// One of my cars (GET /garage/me), to say what a post is about.
class GarageCar {
  const GarageCar({required this.id, required this.make, required this.model, required this.year});

  factory GarageCar.fromJson(Json json) => GarageCar(
        id: json['id'] is String ? json['id'] as String : '',
        make: json['make'] is String ? json['make'] as String : '',
        model: json['model'] is String ? json['model'] as String : '',
        year: json['year'] is num ? (json['year'] as num).toInt() : 0,
      );

  final String id;
  final String make;
  final String model;
  final int year;

  /// carLabel() from packages/contracts: "1998 Toyota Supra" kept whole in Arabic text.
  String get label => '\u2068$year ${make.trim()} ${model.trim()}\u2069';
}

/// What a new post sends (the website's NewPost form, same fields).
class NewPostInput {
  const NewPostInput({
    required this.body,
    this.carId = '',
    this.photos = const [],
    this.groupId,
    this.question = false,
    this.topic = '',
    this.idempotencyKey,
  });

  final String body;
  final String carId;
  final List<OutgoingPhoto> photos;
  final String? groupId;
  final bool question;
  final String topic;

  /// One per draft (ADR 0078).
  final String? idempotencyKey;
}

/// POST, PATCH and DELETE /posts, the same calls as apps/web/src/api/posts.ts.
class ComposeRepository {
  ComposeRepository(this._client);

  final ApiClient _client;

  Future<List<GarageCar>> myCars() async {
    final data = await _client.send('GET', '/garage/me');
    return data is List ? data.whereType<Map<String, dynamic>>().map(GarageCar.fromJson).toList() : const [];
  }

  /// Words and photos in one multipart form, like the website. [onProgress] gets 0..1.
  Future<Post> create(NewPostInput input, {void Function(double)? onProgress}) async {
    // A form can be sent only once, so the token is made fresh first (no 401 retry needed).
    await _client.freshAccessToken();
    final form = FormData();
    if (input.body.trim().isNotEmpty) form.fields.add(MapEntry('body', input.body.trim()));
    if (input.carId.isNotEmpty) form.fields.add(MapEntry('carId', input.carId));
    final group = input.groupId;
    if (group != null && group.isNotEmpty) form.fields.add(MapEntry('groupId', group));
    if (input.question) form.fields.add(const MapEntry('question', '1'));
    if (input.question && input.topic.trim().isNotEmpty) form.fields.add(MapEntry('topic', input.topic.trim()));
    for (final (i, photo) in input.photos.indexed) {
      form.files.add(MapEntry('photos', MultipartFile.fromBytes(photo.bytes, filename: 'photo-$i.jpg')));
    }
    final json = await _client.send(
      'POST',
      '/posts',
      data: form,
      headers: {if (input.idempotencyKey != null) 'Idempotency-Key': input.idempotencyKey!},
      onSendProgress: onProgress == null ? null : (sent, total) => onProgress(total > 0 ? sent / total : 0),
    );
    return Post.fromJson(json is Map<String, dynamic> ? json : const {});
  }

  /// Only the words can be changed (updatePostInput); the server checks it is mine.
  Future<Post> edit(String id, String body) async {
    final json = await _client.send('PATCH', '/posts/$id', data: {'body': body});
    return Post.fromJson(json is Map<String, dynamic> ? json : const {});
  }

  Future<void> delete(String id) => _client.send('DELETE', '/posts/$id');
}
