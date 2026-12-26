import 'package:flutter/widgets.dart';

import 'api/api_client.dart';
import 'features/auth/data/auth_repository.dart';
import 'features/auth/data/session_controller.dart';
import 'features/feed/data/feed_repository.dart';
import 'features/market/data/market_controller.dart';
import 'features/market/data/market_repository.dart';
import 'features/post/data/post_repository.dart';
import 'features/profile/data/profile_repository.dart';
import 'features/settings/data/settings_controller.dart';

/// Everything screens need, made once in main() (or by a test with a fake API).
class AppServices {
  AppServices({required this.client, required this.settings, DateTime Function()? now})
      : now = now ?? DateTime.now,
        auth = AuthRepository(client),
        feed = FeedRepository(client),
        posts = PostRepository(client),
        market = MarketRepository(client),
        profile = ProfileRepository(client) {
    session = SessionController(client, auth);
    saved = SavedListings(market);
  }

  final ApiClient client;
  final SettingsController settings;
  final DateTime Function() now;
  final AuthRepository auth;
  final FeedRepository feed;
  final PostRepository posts;
  final ProfileRepository profile;
  final MarketRepository market;

  /// Which listings I saved (one list for the feed and the listing page).
  late final SavedListings saved;
  late final SessionController session;
}

class AppScope extends InheritedWidget {
  const AppScope({super.key, required this.services, required super.child});

  final AppServices services;

  static AppServices of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<AppScope>()!.services;

  @override
  bool updateShouldNotify(AppScope oldWidget) => services != oldWidget.services;
}
