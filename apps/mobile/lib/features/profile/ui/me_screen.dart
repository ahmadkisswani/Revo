import 'package:material_ui/material_ui.dart';

import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/tokens.g.dart';
import '../../explore/ui/explore_screen.dart';
import '../../explore/ui/people_suggestions.dart';
import '../../feed/data/post_list_controller.dart';
import '../../feed/ui/post_menu.dart' show copyAndSay;
import '../../garage/ui/garage_screen.dart';
import '../../people/ui/profile_parts.dart';
import 'edit_profile_screen.dart';
import '../../settings/ui/settings_screen.dart';

/// Me (Me.tsx): my profile the way others see it, with the tools to change it. Find people on
/// one side of the bar, Settings (the menu) on the other. Posts, Garage (with My garage) and For
/// sale below.
class MeScreen extends StatefulWidget {
  const MeScreen({super.key});

  @override
  State<MeScreen> createState() => _MeScreenState();
}

class _MeScreenState extends State<MeScreen> {
  Profile? _profile;
  Object? _error;
  PostListController? _posts;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _load();
  }

  Future<void> _load() async {
    final services = AppScope.of(context);
    try {
      final profile = await services.profile.me();
      if (!mounted) return;
      setState(() {
        _profile = profile;
        _error = null;
        _posts ??= PostListController((cursor) => services.profile.postsBy(profile.id, cursor: cursor), services.feed)
          ..refresh();
      });
    } on Object catch (error) {
      if (mounted) setState(() => _error = error);
    }
  }

  @override
  void dispose() {
    _posts?.dispose();
    super.dispose();
  }

  void _open(Widget screen) =>
      Navigator.of(context).push<void>(MaterialPageRoute(builder: (_) => screen)).then((_) => _load());

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final profile = _profile;
    final error = _error;
    final posts = _posts;
    Widget body;
    if (profile == null && error != null) {
      body = ErrorView(message: errorText(l, error), onRetry: _load);
    } else if (profile == null || posts == null) {
      body = const Center(child: CircularProgressIndicator());
    } else {
      body = ProfileSections(
        accountId: profile.id,
        posts: posts,
        onRefresh: _load,
        header: [
          RevoCard(
            padding: const EdgeInsets.all(RevoSpace.s4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                ProfileHead(
                  profile: profile,
                  avatar: AvatarEditor(profile: profile, onChanged: (p) => setState(() => _profile = p)),
                ),
                const SizedBox(height: RevoSpace.s4),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        key: const Key('me.edit'),
                        onPressed: () => _open(const EditProfileScreen()),
                        child: Text(l.meEditShort),
                      ),
                    ),
                    const SizedBox(width: RevoSpace.s3),
                    Expanded(
                      child: OutlinedButton(
                        key: const Key('me.share'),
                        onPressed: () => showShareProfile(context, profile),
                        child: Text(l.meShareShort),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: RevoSpace.s4),
          GooglePhotoOffer(profile: profile, onChanged: (p) => setState(() => _profile = p)),
          const PeopleSuggestions(),
        ],
        garageTop: Padding(
          padding: const EdgeInsets.only(bottom: RevoSpace.s4),
          child: OutlinedButton.icon(
            key: const Key('me.garage'),
            onPressed: () => _open(const GarageScreen()),
            icon: const Icon(Icons.garage_outlined),
            label: Text(l.garageTitle),
          ),
        ),
      );
    }
    final pushed = ModalRoute.of(context)?.canPop ?? false;
    final findPeople = IconButton(
      key: const Key('me.findPeople'),
      tooltip: l.meFindPeople,
      icon: const Icon(Icons.search),
      onPressed: () => _open(const ExploreScreen()),
    );
    return Scaffold(
      appBar: AppBar(
        // Opened from my own profile page: Back first, Find people moves next to the menu.
        leading: pushed ? const BackButton() : findPeople,
        title: Text(profile == null ? l.meTitle : '@${profile.username}', textDirection: TextDirection.ltr),
        centerTitle: true,
        actions: [
          if (pushed) findPeople,
          IconButton(
            key: const Key('me.settings'),
            tooltip: l.settingsTitle,
            icon: const Icon(Icons.menu),
            onPressed: () => _open(const SettingsScreen()),
          ),
        ],
      ),
      body: body,
    );
  }
}

/// Share profile (ProfileQr.tsx without the QR picture): my picture, name, @username and the
/// link to copy.
Future<void> showShareProfile(BuildContext context, Profile profile) => showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (sheet) {
        final l = sheet.l;
        final theme = Theme.of(sheet);
        final link = AppScope.of(context).client.resolve('/people/${profile.id}');
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(RevoSpace.s4, 0, RevoSpace.s4, RevoSpace.s4),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(l.qrTitle, style: theme.textTheme.titleLarge),
                const SizedBox(height: RevoSpace.s4),
                Avatar(name: profile.displayName, url: profile.avatarUrl, size: 72),
                const SizedBox(height: RevoSpace.s2),
                UserText(profile.displayName, style: theme.textTheme.titleMedium),
                Text('@${profile.username}', textDirection: TextDirection.ltr, style: theme.textTheme.bodyMedium),
                const SizedBox(height: RevoSpace.s4),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    key: const Key('share.copyProfile'),
                    icon: const Icon(Icons.link),
                    label: Text(l.shareCopy),
                    onPressed: () {
                      Navigator.of(sheet).pop();
                      copyAndSay(context, link, l.shareCopied);
                    },
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
