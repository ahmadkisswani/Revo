import 'dart:convert';

import 'package:dio/dio.dart';

/// The refresh token was refused (401): the sign-in has ended and the app must sign in again.
class SignedOutException implements Exception {
  const SignedOutException();
}

/// Every failed call, from the API's problem details (RFC 9457 plus a stable `code`).
/// `status` 0 means no answer (offline).
class ApiException implements Exception {
  const ApiException({required this.status, required this.code, this.fields = const {}, this.detail});

  factory ApiException.fromDio(DioException error) {
    if (error.error is SignedOutException) {
      return const ApiException(status: 401, code: 'unauthenticated');
    }
    if (error.error is ApiException) return error.error as ApiException;
    final response = error.response;
    if (response == null) return const ApiException(status: 0, code: 'offline');
    var data = response.data;
    if (data is String && data.isNotEmpty) {
      try {
        data = jsonDecode(data);
      } on FormatException {
        data = null;
      }
    }
    final status = response.statusCode ?? 0;
    if (data is Map<String, dynamic>) {
      final fields = <String, String>{};
      final rawFields = data['fields'];
      if (rawFields is Map) {
        rawFields.forEach((key, value) {
          if (key is String && value is String) fields[key] = value;
        });
      }
      return ApiException(
        status: status,
        code: data['code'] is String ? data['code'] as String : 'internal',
        fields: fields,
        detail: data['detail'] is String ? data['detail'] as String : null,
      );
    }
    return ApiException(status: status, code: status == 429 ? 'rate_limited' : 'internal');
  }

  final int status;
  final String code;

  /// Field name to a message code, e.g. {"email": "email.invalid"}.
  final Map<String, String> fields;
  final String? detail;

  @override
  String toString() => 'ApiException($status, $code)';
}
