import 'dart:async';
import 'dart:io' show Platform;

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';

/// What the phone allows.
enum PushPermission { granted, denied, notAsked }

/// The phone's push service (a fake one in tests).
abstract class PushPlatform {
  /// False when this build has no push set up: the switch explains it and stays off.
  bool get available;

  /// "android" or "ios", as PUT /push/device wants it.
  String get platform;

  /// What the phone allows now, without asking.
  Future<PushPermission> permission();

  /// Asks the person (the phone's own dialog). Only called when they turn the switch on.
  Future<PushPermission> requestPermission();

  /// This phone's push token, or null when there is none.
  Future<String?> token();

  /// Forgets the token (switch off, sign-out): the next account must turn it on itself.
  Future<void> deleteToken();

  /// A new token from the push service.
  Stream<String> get tokenChanges;

  /// A push arrived while the app is open.
  Stream<void> get received;

  /// The person tapped a push: the app opens Alerts.
  Stream<void> get opened;
}

/// No push in this build (or in tests).
class NoPushPlatform implements PushPlatform {
  const NoPushPlatform();

  @override
  bool get available => false;
  @override
  String get platform => 'android';
  @override
  Future<PushPermission> permission() async => PushPermission.notAsked;
  @override
  Future<PushPermission> requestPermission() async => PushPermission.denied;
  @override
  Future<String?> token() async => null;
  @override
  Future<void> deleteToken() async {}
  @override
  Stream<String> get tokenChanges => const Stream.empty();
  @override
  Stream<void> get received => const Stream.empty();
  @override
  Stream<void> get opened => const Stream.empty();
}

/// The Firebase project comes from CI secrets at build time (ADR 0080), never from a file in
/// the repo: `--dart-define=FIREBASE_API_KEY=... FIREBASE_APP_ID=... FIREBASE_SENDER_ID=...
/// FIREBASE_PROJECT_ID=...`. Without them push is off and the app works as before.
const _apiKey = String.fromEnvironment('FIREBASE_API_KEY');
const _appId = String.fromEnvironment('FIREBASE_APP_ID');
const _senderId = String.fromEnvironment('FIREBASE_SENDER_ID');
const _projectId = String.fromEnvironment('FIREBASE_PROJECT_ID');

/// Push through Firebase Cloud Messaging (Android first; iPhone needs an Apple account).
class FirebasePushPlatform implements PushPlatform {
  FirebasePushPlatform();

  /// True only when the build has the Firebase project and this is an Android phone.
  static bool get configured =>
      _apiKey.isNotEmpty && _appId.isNotEmpty && _senderId.isNotEmpty && _projectId.isNotEmpty && Platform.isAndroid;

  /// The real one when configured, otherwise none.
  static PushPlatform pick() => configured ? FirebasePushPlatform() : const NoPushPlatform();

  Future<FirebaseMessaging>? _ready;

  /// Firebase starts only when push is used: nothing runs for people who never turn it on.
  Future<FirebaseMessaging> _messaging() => _ready ??= () async {
        if (Firebase.apps.isEmpty) {
          await Firebase.initializeApp(
            options: const FirebaseOptions(
              apiKey: _apiKey,
              appId: _appId,
              messagingSenderId: _senderId,
              projectId: _projectId,
            ),
          );
        }
        final messaging = FirebaseMessaging.instance;
        // Pushes carry nothing; the app asks the server what happened.
        await messaging.setAutoInitEnabled(false);
        return messaging;
      }();

  static PushPermission _from(AuthorizationStatus status) => switch (status) {
        AuthorizationStatus.authorized || AuthorizationStatus.provisional => PushPermission.granted,
        AuthorizationStatus.denied => PushPermission.denied,
        _ => PushPermission.notAsked,
      };

  @override
  bool get available => configured;

  @override
  String get platform => Platform.isIOS ? 'ios' : 'android';

  @override
  Future<PushPermission> permission() async =>
      _from((await (await _messaging()).getNotificationSettings()).authorizationStatus);

  @override
  Future<PushPermission> requestPermission() async =>
      _from((await (await _messaging()).requestPermission()).authorizationStatus);

  @override
  Future<String?> token() async => (await _messaging()).getToken();

  @override
  Future<void> deleteToken() async {
    if (_ready == null) return;
    await (await _messaging()).deleteToken();
  }

  // Firebase must be started before its streams are used.
  @override
  Stream<String> get tokenChanges async* {
    yield* (await _messaging()).onTokenRefresh;
  }

  @override
  Stream<void> get received async* {
    await _messaging();
    yield* FirebaseMessaging.onMessage.map((_) {});
  }

  @override
  Stream<void> get opened async* {
    final messaging = await _messaging();
    // Opened from a push while the app was closed.
    if (await messaging.getInitialMessage() != null) yield null;
    yield* FirebaseMessaging.onMessageOpenedApp.map((_) {});
  }
}
