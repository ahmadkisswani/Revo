import 'dart:async';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:revo/api/api_client.dart';
import 'package:revo/api/device.dart';
import 'package:revo/api/live.dart';
import 'package:revo/api/models.dart';
import 'package:revo/api/storage.dart';
import 'package:revo/app.dart';
import 'package:revo/app_scope.dart';
import 'package:revo/features/alerts/data/push_platform.dart';
import 'package:revo/features/chats/data/photo_picker.dart';
import 'package:revo/features/compose/data/draft_store.dart';
import 'package:revo/features/settings/data/export_files.dart';
import 'package:revo/features/settings/data/settings_controller.dart';

import 'fake_api.dart';

/// A fixed "now" so times in screenshots never change.
final testNow = DateTime.utc(2026, 12, 26, 12);

/// Builds the real app on a fake API, signed in (unless [signedIn] is false).
Future<AppServices> makeServices(
  FakeApi api, {
  String language = 'en',
  ThemeMode theme = ThemeMode.dark,
  bool signedIn = true,
  LiveConnector? liveConnector,
  PhotoPicker? pickPhotos,
  DraftStore? drafts,
  PushPlatform? pushPlatform,
  ExportFiles? exportFiles,
}) async {
  final store = MemoryStore();
  final tokens = TokenStore(store);
  if (signedIn) await tokens.write(AppTokens.fromJson(tokensJson('a1', 'r1-long-enough-refresh-token')));
  final settings = SettingsController(store, deviceLanguage: language);
  await settings.setThemeMode(theme);
  await settings.setLanguage(language);
  final client = ApiClient(
    baseUrl: 'https://revo.test',
    tokens: tokens,
    device: const DeviceIdentity(id: 'device-test-123', name: 'Test phone'),
    adapter: api,
    language: () => settings.language,
  );
  await client.load();
  return AppServices(
    client: client,
    settings: settings,
    now: () => testNow,
    // No network in tests: the live connection never opens unless a test gives a fake one.
    liveConnector: liveConnector ?? (_, __) => Completer<LiveSocket>().future,
    pickPhotos: pickPhotos ?? (_) async => const [],
    drafts: drafts ?? MemoryDraftStore(),
    pushPlatform: pushPlatform,
    // A temporary folder instead of the phone's private documents folder.
    // A folder that isn't there (no real files) unless a test gives its own.
    exportFiles: exportFiles ?? ExportFiles(folder: () async => Directory('${Directory.systemTemp.path}/revo-no-exports')),
  );
}

Future<void> pumpApp(WidgetTester tester, AppServices services, {Widget? home}) async {
  await tester.pumpWidget(RevoApp(services: services, home: home));
  await settle(tester);
}

/// Lets fake API answers arrive without waiting for endless animations (spinners).
Future<void> settle(WidgetTester tester) async {
  for (var i = 0; i < 6; i++) {
    await tester.pump(const Duration(milliseconds: 50));
  }
}
