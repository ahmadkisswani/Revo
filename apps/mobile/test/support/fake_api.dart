import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';

/// One answer from the fake server.
class FakeResponse {
  const FakeResponse(this.status, [this.body]);

  final int status;
  final Object? body;
}

typedef FakeHandler = FutureOr<FakeResponse> Function(RequestOptions request, Object? body);

/// A fake /api/v1 for tests: no network. Routes are "METHOD /path" (path after /api/v1).
class FakeApi implements HttpClientAdapter {
  FakeApi([Map<String, FakeHandler>? routes]) : routes = routes ?? {};

  final Map<String, FakeHandler> routes;
  final List<RequestOptions> requests = [];

  int count(String route) => requests.where((r) => '${r.method} ${_path(r)}' == route).length;

  static String _path(RequestOptions r) => r.uri.path.replaceFirst('/api/v1', '');

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    requests.add(options);
    final route = '${options.method} ${_path(options)}';
    final handler = routes[route];
    if (handler == null) {
      return _json(404, {'type': 'about:blank', 'title': 'Not found', 'status': 404, 'code': 'not_found'});
    }
    final answer = await handler(options, options.data);
    return _json(answer.status, answer.body);
  }

  ResponseBody _json(int status, Object? body) => ResponseBody.fromString(
        body == null ? '' : jsonEncode(body),
        status,
        headers: {
          Headers.contentTypeHeader: [status >= 400 ? 'application/problem+json' : Headers.jsonContentType],
        },
      );

  @override
  void close({bool force = false}) {}
}

Map<String, Object?> problem(int status, String code, [Map<String, String>? fields]) => {
      'type': 'about:blank',
      'title': code,
      'status': status,
      'code': code,
      if (fields != null) 'fields': fields,
    };

Map<String, Object?> tokensJson(String access, String refresh, {DateTime? accessExpires}) => {
      'accessToken': access,
      'accessExpiresAt': (accessExpires ?? DateTime.now().add(const Duration(minutes: 15))).toUtc().toIso8601String(),
      'refreshToken': refresh,
      'refreshExpiresAt': DateTime.now().add(const Duration(days: 60)).toUtc().toIso8601String(),
    };
