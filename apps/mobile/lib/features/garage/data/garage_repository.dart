import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../../../api/api_client.dart';
import '../../../api/models.dart';

/// Copy of MAX_CARS_PER_GARAGE (packages/contracts), only so "Add a car" hides like on the
/// website when the garage is full. The server still decides (`garage.full`).
/// test/garage/garage_limits_test.dart fails when they drift.
const maxCarsPerGarage = 5;

/// `Car` (packages/contracts).
class Car {
  const Car({
    required this.id,
    required this.ownerId,
    required this.make,
    required this.model,
    required this.year,
    this.nickname,
    this.photoUrl,
    this.mine = false,
  });

  factory Car.fromJson(Json json) => Car(
        id: json['id'] is String ? json['id'] as String : '',
        ownerId: json['ownerId'] is String ? json['ownerId'] as String : '',
        make: json['make'] is String ? json['make'] as String : '',
        model: json['model'] is String ? json['model'] as String : '',
        year: json['year'] is num ? (json['year'] as num).toInt() : 0,
        nickname: json['nickname'] is String && (json['nickname'] as String).isNotEmpty ? json['nickname'] as String : null,
        photoUrl: json['photoUrl'] is String ? json['photoUrl'] as String : null,
        mine: json['mine'] == true,
      );

  final String id;
  final String ownerId;
  final String make;
  final String model;
  final int year;
  final String? nickname;
  final String? photoUrl;

  /// The server says I own it (ADR 0054): only then the owner's buttons show.
  final bool mine;

  /// carName() from packages/contracts, kept whole in Arabic text (carLabel, ADR 0071).
  String get title => '\u2068$year ${make.trim()} ${model.trim()}\u2069';
}

/// What the add-car form sends (carInput: make, model, year, nickname).
class CarInput {
  const CarInput({required this.make, required this.model, required this.year, this.nickname = ''});

  final String make;
  final String model;

  /// The picked year as text ('' when none was picked); the server checks it.
  final String year;
  final String nickname;

  Json toJson() => {
        'make': make.trim(),
        'model': model.trim(),
        'year': int.tryParse(year) ?? year,
        if (nickname.trim().isNotEmpty) 'nickname': nickname.trim(),
      };
}

/// What a VIN tells (every field may be missing).
class VinDetails {
  const VinDetails({this.make, this.model, this.year});

  factory VinDetails.fromJson(Json json) => VinDetails(
        make: json['make'] is String ? json['make'] as String : null,
        model: json['model'] is String ? json['model'] as String : null,
        year: json['year'] is num ? (json['year'] as num).toInt() : null,
      );

  final String? make;
  final String? model;
  final int? year;

  bool get empty => make == null && model == null && year == null;
}

List<Car> _cars(Object? data) =>
    data is List ? data.whereType<Map<String, dynamic>>().map(Car.fromJson).toList() : const [];

/// /garage, the same calls as apps/web/src/api/garage.ts.
class GarageRepository {
  GarageRepository(this._client);

  final ApiClient _client;

  Future<List<Car>> myCars() async => _cars(await _client.send('GET', '/garage/me'));

  /// Someone's garage (their profile).
  Future<List<Car>> personCars(String accountId) async => _cars(await _client.send('GET', '/garage/people/$accountId'));

  Future<Car> car(String id) async => Car.fromJson(await _client.getJson('/garage/cars/$id'));

  Future<Car> add(CarInput input) async => Car.fromJson(await _client.postJson('/garage/cars', input.toJson()));

  Future<void> remove(String id) => _client.send('DELETE', '/garage/cars/$id');

  Future<VinDetails> vin(String vin) async =>
      VinDetails.fromJson(await _client.getJson('/garage/vin/${Uri.encodeComponent(vin.trim())}'));

  /// The body is the photo itself, already made smaller and cleaned of hidden data by the
  /// picker (ADR 0076).
  Future<Car> uploadPhoto(String id, Uint8List bytes) async {
    final json = await sendPhoto(_client, 'PUT', '/garage/cars/$id/photo', bytes);
    return Car.fromJson(json);
  }
}

/// PUT a photo as the request body (like the website's `upload()`), for the car photo and the
/// profile picture. The token is made fresh first: a body can be sent only once.
Future<Json> sendPhoto(ApiClient client, String method, String path, Uint8List bytes) async {
  await client.freshAccessToken();
  final data = await client.send(
    method,
    path,
    data: Stream<List<int>>.value(bytes),
    headers: {Headers.contentTypeHeader: 'image/jpeg', Headers.contentLengthHeader: '${bytes.length}'},
  );
  return data is Map<String, dynamic> ? data : const {};
}
