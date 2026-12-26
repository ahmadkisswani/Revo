import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../../api/api_client.dart';
import '../../../api/api_error.dart';
import '../../../api/models.dart';
import 'auth_repository.dart';

enum SessionStatus { loading, signedOut, needsVerify, signedIn, offline }

/// Who is signed in. The server decides; this only remembers the answer.
class SessionController extends ChangeNotifier {
  SessionController(ApiClient client, this._auth) : _client = client {
    _subscription = client.signedOut.listen((_) => _set(SessionStatus.signedOut, null));
  }

  final ApiClient _client;
  final AuthRepository _auth;
  late final StreamSubscription<void> _subscription;

  SessionStatus status = SessionStatus.loading;
  SessionUser? user;

  Future<void> start() async {
    _set(SessionStatus.loading, user);
    await _client.load();
    if (!_client.hasTokens) {
      _set(SessionStatus.signedOut, null);
      return;
    }
    try {
      _apply(await _auth.session());
    } on ApiException catch (error) {
      _set(error.status == 401 ? SessionStatus.signedOut : SessionStatus.offline, null);
    }
  }

  Future<void> signIn(String email, String password) async =>
      _apply(await _auth.signIn(email: email, password: password));

  Future<void> signUp(String name, String email, String password, {required bool publicLinks}) async =>
      _apply(await _auth.signUp(displayName: name, email: email, password: password, publicLinks: publicLinks));

  Future<void> verify(String code) async => _apply(await _auth.verifyEmail(code));

  Future<void> sendCodeAgain() => _auth.sendCodeAgain();

  Future<void> signOut() async {
    await _auth.signOut();
    _set(SessionStatus.signedOut, null);
  }

  void _apply(SessionUser next) =>
      _set(next.emailVerified ? SessionStatus.signedIn : SessionStatus.needsVerify, next);

  void _set(SessionStatus next, SessionUser? nextUser) {
    if (status == next && user == nextUser) return;
    status = next;
    user = nextUser;
    notifyListeners();
  }

  @override
  void dispose() {
    unawaited(_subscription.cancel());
    super.dispose();
  }
}
