import 'dart:async';

import 'package:flutter/widgets.dart';

import 'api/api_client.dart';
import 'api/live.dart';
import 'features/alerts/data/alerts_controller.dart';
import 'features/alerts/data/alerts_repository.dart';
import 'features/alerts/data/push_controller.dart';
import 'features/alerts/data/push_platform.dart';
import 'features/auth/data/auth_repository.dart';
import 'features/auth/data/session_controller.dart';
import 'features/chats/data/chats_repository.dart';
import 'features/chats/data/inbox_controller.dart';
import 'features/chats/data/photo_picker.dart';
import 'features/chats/data/voice_files.dart';
import 'features/compose/data/compose_repository.dart';
import 'features/compose/data/draft_store.dart';
import 'features/explore/data/explore_repository.dart';
import 'features/feed/data/feed_repository.dart';
import 'features/garage/data/garage_repository.dart';
import 'features/groups/data/groups_repository.dart';
import 'features/legal/data/site_controller.dart';
import 'features/market/data/market_controller.dart';
import 'features/market/data/market_repository.dart';
import 'features/people/data/people_repository.dart';
import 'features/post/data/post_repository.dart';
import 'features/profile/data/profile_repository.dart';
import 'features/saved/data/saved_repository.dart';
import 'features/settings/data/export_files.dart';
import 'features/settings/data/settings_controller.dart';
import 'features/settings/data/settings_repository.dart';

/// Everything screens need, made once in main() (or by a test with a fake API).
class AppServices {
  AppServices({
    required this.client,
    required this.settings,
    DateTime Function()? now,
    LiveConnector? liveConnector,
    LiveScheduler? liveSchedule,
    PhotoPicker? pickPhotos,
    DraftStore? drafts,
    PushPlatform? pushPlatform,
    ExportFiles? exportFiles,
  })  : now = now ?? DateTime.now,
        pickPhotos = pickPhotos ?? pickChatPhotos,
        drafts = drafts ?? FileDraftStore(),
        exportFiles = exportFiles ?? ExportFiles(),
        compose = ComposeRepository(client),
        auth = AuthRepository(client),
        feed = FeedRepository(client),
        posts = PostRepository(client),
        market = MarketRepository(client),
        chats = ChatsRepository(client),
        profile = ProfileRepository(client),
        garage = GarageRepository(client),
        people = PeopleRepository(client),
        groups = GroupsRepository(client),
        explore = ExploreRepository(client),
        savedItems = SavedRepository(client),
        account = SettingsRepository(client),
        site = SiteController(client),
        alertsRepo = AlertsRepository(client),
        live = LiveConnection(client: client, connector: liveConnector, schedule: liveSchedule) {
    // On sign-out: the data download and any voice note files (ADR 0087).
    session = SessionController(client, auth,
        forgetFiles: () => Future.wait([this.exportFiles.deleteAll(), deleteVoiceFiles()]).then((_) {}));
    saved = SavedListings(market);
    inbox = InboxController(chats, live.signals);
    alerts = AlertsController(alertsRepo, live.signals);
    push = PushController(alertsRepo, pushPlatform ?? const NoPushPlatform(), now: this.now);
    // A push while the app is open: the Alerts number reloads.
    push.received.listen((_) => unawaited(alerts.refreshUnread()));
    session.addListener(_sessionChanged);
  }

  /// Signed in: the live connection opens and the Inbox loads. Signed out: both stop.
  void _sessionChanged() {
    if (session.status == SessionStatus.signedIn) {
      live.start();
      unawaited(inbox.load());
      unawaited(alerts.refreshUnread());
      unawaited(push.start());
    } else if (session.status == SessionStatus.signedOut) {
      unawaited(live.stop());
      inbox.clear();
      alerts.clear();
      push.clear();
      // A post not sent yet is this account's: it never stays for the next person.
      unawaited(drafts.clear().catchError((_) {}));
    }
  }

  final ApiClient client;
  final SettingsController settings;
  final DateTime Function() now;
  final AuthRepository auth;
  final FeedRepository feed;
  final PostRepository posts;
  final ProfileRepository profile;

  /// My cars and other people's (the garage).
  final GarageRepository garage;

  /// Profiles, follow, block, my picture and words.
  final PeopleRepository people;
  final MarketRepository market;
  final ChatsRepository chats;
  final GroupsRepository groups;
  final ExploreRepository explore;

  /// Saved posts and listings (the Saved page).
  final SavedRepository savedItems;

  /// Settings and safety: standing, appeals, shared links, devices, interests, data, delete.
  final SettingsRepository account;

  /// Company name, contact email and public address (GET /config, ADR 0084).
  final SiteController site;

  /// "Download my data" files: private folder, deleted on sign-out.
  final ExportFiles exportFiles;

  /// The live connection (GET /api/v1/live) while signed in.
  final LiveConnection live;

  /// New posts, edits and deletes.
  final ComposeRepository compose;

  /// The unsent post kept on this phone (cleared on sign-out).
  final DraftStore drafts;

  /// The photo picker for chats and posts.
  final PhotoPicker pickPhotos;

  final AlertsRepository alertsRepo;

  /// The Alerts list and the number on its tab.
  late final AlertsController alerts;

  /// Settings → Notifications and this phone's push (ADR 0080).
  late final PushController push;

  /// The Inbox list and the number on its tab.
  late final InboxController inbox;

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
