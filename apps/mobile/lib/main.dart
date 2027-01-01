import 'dart:async';
import 'dart:ui' show PlatformDispatcher;

import 'package:material_ui/material_ui.dart';

import 'api/api_client.dart';
import 'api/device.dart';
import 'api/storage.dart';
import 'app.dart';
import 'app_scope.dart';
import 'config.dart';
import 'features/alerts/data/push_platform.dart';
import 'features/chats/data/voice_files.dart';
import 'features/settings/data/settings_controller.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final store = SecureStore();
  final settings = SettingsController(store, deviceLanguage: PlatformDispatcher.instance.locale.languageCode);
  await settings.load();
  final device = await loadDevice(store);
  final client = ApiClient(
    baseUrl: revoApiBase,
    tokens: TokenStore(store),
    device: device,
    language: () => settings.language,
  );
  final services = AppServices(client: client, settings: settings, pushPlatform: FirebasePushPlatform.pick());
  runApp(RevoApp(services: services));
  // Voice note files left over if the app was closed halfway (ADR 0087).
  unawaited(deleteVoiceFiles());
  // The company name, contact email and public address (ADR 0084); stand-ins until it answers.
  unawaited(services.site.load());
  unawaited(services.session.start());
}
