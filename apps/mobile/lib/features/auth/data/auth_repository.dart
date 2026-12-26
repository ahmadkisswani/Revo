import '../../../api/api_client.dart';
import '../../../api/models.dart';

/// Sign-in endpoints (same as the website, with phone tokens: ADR 0074).
class AuthRepository {
  AuthRepository(this._client);

  final ApiClient _client;

  Future<SessionUser> signIn({required String email, required String password}) async =>
      SessionUser.fromJson(await _client.startSession('/auth/sign-in', {'email': email, 'password': password}));

  /// [publicLinks] is the shared-links box: unticked unless the person ticks it (ADR 0073).
  Future<SessionUser> signUp({
    required String displayName,
    required String email,
    required String password,
    required bool publicLinks,
  }) async =>
      SessionUser.fromJson(await _client.startSession('/auth/sign-up', {
        'displayName': displayName,
        'email': email,
        'password': password,
        'publicLinks': publicLinks,
      }));

  Future<SessionUser> session() async => SessionUser.fromJson(await _client.getJson('/auth/session'));

  Future<SessionUser> verifyEmail(String code) async =>
      SessionUser.fromJson(await _client.postJson('/auth/email/verify', {'code': code}));

  Future<void> sendCodeAgain() async => _client.send('POST', '/auth/email/code');

  Future<void> signOut() => _client.signOut();
}
