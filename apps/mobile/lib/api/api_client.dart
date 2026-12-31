import 'dart:async';

import 'package:dio/dio.dart';

import 'api_error.dart';
import 'device.dart';
import 'models.dart';
import 'storage.dart';

/// Talks to /api/v1 with phone sign-in tokens (ADR 0074).
///
/// - Every request sends `X-Revo-Client: web` and `X-Revo-Device-Id`.
/// - Signed-in requests send `Authorization: Bearer <access token>`.
/// - On a 401 the access token is refreshed and the request is sent again, once.
/// - Only ONE refresh runs at a time; every request that needs one waits for the same one.
///   (Parallel refreshes with the same token look like a stolen token and end the sign-in.)
/// - When the refresh itself answers 401 the sign-in is over: tokens are deleted and
///   [signedOut] fires. Other failures (offline, 429, 5xx) keep the tokens.
class ApiClient {
  ApiClient({
    required String baseUrl,
    required TokenStore tokens,
    required this.device,
    HttpClientAdapter? adapter,
    String Function()? language,
    DateTime Function()? clock,
  })  : _tokenStore = tokens,
        _language = language ?? (() => 'en'),
        _clock = clock ?? DateTime.now,
        origin = baseUrl {
    final options = BaseOptions(
      baseUrl: '$baseUrl/api/v1',
      connectTimeout: const Duration(seconds: 15),
      receiveTimeout: const Duration(seconds: 30),
      contentType: Headers.jsonContentType,
    );
    dio = Dio(options);
    _refreshDio = Dio(options);
    if (adapter != null) {
      dio.httpClientAdapter = adapter;
      _refreshDio.httpClientAdapter = adapter;
    }
    dio.interceptors.add(_AuthInterceptor(this));
  }

  /// The site the API lives on, for photo and avatar paths ("/api/v1/photos/...").
  final String origin;
  final DeviceIdentity device;
  late final Dio dio;
  late final Dio _refreshDio;
  final TokenStore _tokenStore;
  final String Function() _language;
  final DateTime Function() _clock;

  AppTokens? _tokens;
  Future<AppTokens>? _refreshing;
  final _signedOut = StreamController<void>.broadcast();

  /// Fires when the sign-in ended (refresh refused, or [signOut]).
  Stream<void> get signedOut => _signedOut.stream;

  bool get hasTokens => _tokens != null;

  /// Headers for loading private files (chat photos, voice notes) outside dio, e.g. Image.network.
  Map<String, String> mediaHeaders() => {
        ..._baseHeaders(),
        if (_tokens != null) 'Authorization': 'Bearer ${_tokens!.accessToken}',
      };

  /// An access token good for at least [margin] more, for the live connection and uploads.
  /// Uses the single shared refresh. Null when signed out. Offline: the current token.
  Future<String?> freshAccessToken({Duration margin = const Duration(seconds: 60)}) async {
    final tokens = _tokens;
    if (tokens == null) return null;
    if (!tokens.accessExpiresAt.isBefore(_clock().add(margin))) return tokens.accessToken;
    try {
      return (await refreshFor(tokens.accessToken)).accessToken;
    } on SignedOutException {
      return null;
    } on ApiException {
      return tokens.accessToken;
    }
  }

  /// The headers a live connection (WebSocket) sends.
  Map<String, String> liveHeaders(String accessToken) => {..._baseHeaders(), 'Authorization': 'Bearer $accessToken'};

  /// Reads saved tokens. Call once at start.
  Future<void> load() async => _tokens = await _tokenStore.read();

  /// A full URL for a path the API returned, or the URL itself if it already is one.
  String resolve(String pathOrUrl) => pathOrUrl.startsWith('/') ? '$origin$pathOrUrl' : pathOrUrl;

  Map<String, String> _baseHeaders() => {
        'X-Revo-Client': 'web',
        'X-Revo-Device-Id': device.id,
        'Accept-Language': _language(),
        // The server counts days (Alerts: Today, This week) in the phone's time zone (ADR 0055).
        'X-Revo-TZ': timeZoneHeader(_clock().timeZoneOffset),
      };

  /// Sends a request and returns the decoded body (null for 204). Throws [ApiException].
  Future<dynamic> send(
    String method,
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    bool auth = true,
    Map<String, String>? headers,
    void Function(int sent, int total)? onSendProgress,
  }) async {
    try {
      final response = await dio.request<dynamic>(
        path,
        data: data,
        queryParameters: query,
        options: Options(method: method, headers: headers, extra: {'auth': auth}),
        onSendProgress: onSendProgress,
      );
      return response.data;
    } on DioException catch (error) {
      throw ApiException.fromDio(error);
    }
  }

  Future<Json> getJson(String path, {Map<String, dynamic>? query}) async =>
      _asJson(await send('GET', path, query: query));

  Future<Json> postJson(String path, Object? data) async => _asJson(await send('POST', path, data: data));

  Future<Json> putJson(String path, [Object? data]) async => _asJson(await send('PUT', path, data: data));

  Future<Json> deleteJson(String path) async => _asJson(await send('DELETE', path));

  static Json _asJson(dynamic data) => data is Map<String, dynamic> ? data : const {};

  /// Sign in, sign up or reset a password: same endpoints as the website, with the token
  /// switch. Saves the tokens and returns the rest of the answer (the user).
  Future<Json> startSession(String path, Json body) async {
    final data = _asJson(await send(
      'POST',
      path,
      data: body,
      auth: false,
      headers: {
        'X-Revo-Session': 'token',
        'X-Revo-Device-Name': Uri.encodeComponent(device.name),
      },
    ));
    final rawTokens = data['tokens'];
    final tokens = rawTokens is Map<String, dynamic> ? AppTokens.fromJson(rawTokens) : null;
    if (tokens == null || !tokens.isValid) {
      throw const ApiException(status: 500, code: 'internal');
    }
    _tokens = tokens;
    await _tokenStore.write(tokens);
    return Map.of(data)..remove('tokens');
  }

  /// Ends this phone's sign-in on the server (best effort) and forgets the tokens.
  Future<void> signOut() async {
    if (_tokens != null) {
      try {
        await send('POST', '/auth/sign-out');
      } on ApiException {
        // Offline or already ended: the tokens are deleted below either way.
      }
    }
    await _endSignIn();
  }

  Future<void> _endSignIn() async {
    final had = _tokens != null;
    _tokens = null;
    await _tokenStore.clear();
    if (had) _signedOut.add(null);
  }

  /// The single shared refresh. [usedAccess] is the access token the caller sent; if the
  /// tokens changed since, another request already refreshed and the new ones are returned.
  Future<AppTokens> refreshFor(String usedAccess) {
    final current = _tokens;
    if (current == null) return Future.error(const SignedOutException());
    if (current.accessToken != usedAccess) return Future.value(current);
    return _refreshing ??= _refresh(current).whenComplete(() => _refreshing = null);
  }

  Future<AppTokens> _refresh(AppTokens current) async {
    final Response<dynamic> response;
    try {
      response = await _refreshDio.post<dynamic>(
        '/auth/token/refresh',
        data: {'refreshToken': current.refreshToken},
        options: Options(headers: _baseHeaders()),
      );
    } on DioException catch (error) {
      if (error.response?.statusCode == 401) {
        await _endSignIn();
        throw const SignedOutException();
      }
      throw ApiException.fromDio(error);
    }
    final tokens = AppTokens.fromJson(_asJson(response.data));
    if (!tokens.isValid) throw const ApiException(status: 500, code: 'internal');
    // Signed out while the refresh was on its way: keep it that way.
    if (_tokens == null) throw const SignedOutException();
    _tokens = tokens;
    await _tokenStore.write(tokens);
    return tokens;
  }
}

class _AuthInterceptor extends Interceptor {
  _AuthInterceptor(this.client);

  final ApiClient client;

  @override
  Future<void> onRequest(RequestOptions options, RequestInterceptorHandler handler) async {
    options.headers.addAll(client._baseHeaders());
    if (options.extra['auth'] != false) {
      var tokens = client._tokens;
      // Refresh a little before the access token runs out, so most requests never see a 401.
      if (tokens != null &&
          options.extra['retried'] != true &&
          tokens.accessExpiresAt.isBefore(client._clock().add(const Duration(seconds: 30)))) {
        try {
          tokens = await client.refreshFor(tokens.accessToken);
        } on SignedOutException catch (error) {
          return handler.reject(DioException(requestOptions: options, error: error));
        } on ApiException {
          // Offline or rate-limited: try with the current token; a 401 retries later.
        }
      }
      if (tokens != null) {
        options.headers['Authorization'] = 'Bearer ${tokens.accessToken}';
        options.extra['usedAccess'] = tokens.accessToken;
      }
    }
    handler.next(options);
  }

  @override
  Future<void> onError(DioException err, ErrorInterceptorHandler handler) async {
    final options = err.requestOptions;
    final used = options.extra['usedAccess'];
    if (err.response?.statusCode != 401 || used is! String || options.extra['retried'] == true) {
      return handler.next(err);
    }
    try {
      final fresh = await client.refreshFor(used);
      options.extra['retried'] = true;
      options.headers['Authorization'] = 'Bearer ${fresh.accessToken}';
      final retry = await client.dio.fetch<dynamic>(options);
      return handler.resolve(retry);
    } on DioException catch (error) {
      return handler.next(error);
    } on SignedOutException catch (error) {
      return handler.next(DioException(requestOptions: options, response: err.response, error: error));
    } on ApiException catch (error) {
      return handler.next(DioException(requestOptions: options, response: err.response, error: error));
    }
  }
}

/// The phone's time zone as an IANA name for `X-Revo-TZ`. Dart knows only the current offset,
/// not the zone's name, so a whole-hour offset becomes "Etc/GMT-3" (IANA writes the sign the
/// other way: that is UTC+3), and a half- or quarter-hour offset becomes a real zone that has
/// that offset now (India is Asia/Kolkata). Days only need the offset of today, so any zone with
/// the same offset now counts them right. Anything else falls back to UTC, the server's default.
String timeZoneHeader(Duration offset) {
  final minutes = offset.inMinutes;
  if (minutes % 60 != 0) return _partHourZones[minutes] ?? 'UTC';
  if (minutes == 0 || minutes.abs() > 14 * 60 || minutes < -12 * 60) return 'UTC';
  final hours = minutes ~/ 60;
  return 'Etc/GMT${hours > 0 ? '-' : '+'}${hours.abs()}';
}

/// Zones whose offset is not whole hours, by minutes east of UTC.
const _partHourZones = {
  -570: 'Pacific/Marquesas',
  -210: 'America/St_Johns',
  -150: 'America/St_Johns',
  210: 'Asia/Tehran',
  270: 'Asia/Kabul',
  330: 'Asia/Kolkata',
  345: 'Asia/Kathmandu',
  390: 'Asia/Yangon',
  525: 'Australia/Eucla',
  570: 'Australia/Darwin',
  630: 'Australia/Adelaide',
  765: 'Pacific/Chatham',
  825: 'Pacific/Chatham',
};
