import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'models.dart';

/// Small key-value storage. On phones it is the Keychain (iOS) or the Keystore-backed
/// storage (Android); tests use [MemoryStore].
abstract class KeyValueStore {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class SecureStore implements KeyValueStore {
  SecureStore([FlutterSecureStorage? storage]) : _storage = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) => _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

class MemoryStore implements KeyValueStore {
  final Map<String, String> values = {};

  @override
  Future<String?> read(String key) async => values[key];

  @override
  Future<void> write(String key, String value) async => values[key] = value;

  @override
  Future<void> delete(String key) async => values.remove(key);
}

/// The sign-in tokens (ADR 0074), kept only in secure storage, never in logs.
class TokenStore {
  TokenStore(this._store);

  static const _key = 'revo.tokens';
  final KeyValueStore _store;

  Future<AppTokens?> read() async {
    final raw = await _store.read(_key);
    if (raw == null) return null;
    try {
      final tokens = AppTokens.fromJson(jsonDecode(raw) as Json);
      return tokens.isValid ? tokens : null;
    } on Object {
      return null;
    }
  }

  Future<void> write(AppTokens tokens) => _store.write(_key, jsonEncode(tokens.toJson()));

  Future<void> clear() => _store.delete(_key);
}
