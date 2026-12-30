import 'package:material_ui/material_ui.dart';

import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../../feed/data/post_list_controller.dart';
import '../../feed/ui/post_list.dart';
import '../../alerts/ui/notifications_screen.dart';
import '../../groups/ui/groups_screen.dart';
import '../../saved/ui/saved_screen.dart';

/// Me: my profile and posts, appearance, language and sign out.
class MeScreen extends StatefulWidget {
  const MeScreen({super.key});

  @override
  State<MeScreen> createState() => _MeScreenState();
}

class _MeScreenState extends State<MeScreen> {
  Profile? _profile;
  Object? _error;
  PostListController? _posts;
  late AppServices _services;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _services = AppScope.of(context);
    if (_posts == null) {
      _posts = PostListController(_loadPage, _services.feed);
      _posts!.refresh();
    }
  }

  /// The profile first (it has my id), then my posts.
  Future<ResultPage<Post>> _loadPage(String? cursor) async {
    final services = _services;
    try {
      final profile = cursor == null ? await services.profile.me() : _profile!;
      if (mounted) {
        setState(() {
          _profile = profile;
          _error = null;
        });
      }
      return await services.profile.postsBy(profile.id, cursor: cursor);
    } on Object catch (error) {
      if (mounted) setState(() => _error = error);
      rethrow;
    }
  }

  @override
  void dispose() {
    _posts?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final profile = _profile;
    final error = _error;
    return Scaffold(
      appBar: AppBar(title: Text(l.meTitle)),
      body: profile == null && error != null
          ? ErrorView(message: errorText(l, error), onRetry: _posts!.refresh)
          : PostList(
              controller: _posts!,
              header: [
                if (profile != null) _ProfileHeader(profile: profile),
                const SizedBox(height: RevoSpace.s4),
                const _Links(),
                const SizedBox(height: RevoSpace.s4),
                const _Settings(),
                const SizedBox(height: RevoSpace.s5),
                Text(l.profilePosts, style: Theme.of(context).textTheme.titleLarge),
                const SizedBox(height: RevoSpace.s3),
              ],
              empty: EmptyView(title: l.profileNoPosts),
            ),
    );
  }
}

class _ProfileHeader extends StatelessWidget {
  const _ProfileHeader({required this.profile});

  final Profile profile;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final theme = Theme.of(context);
    final bio = profile.bio;
    Widget stat(int value, String label) => Expanded(
          child: Column(
            children: [
              Text('$value', style: theme.textTheme.titleMedium),
              Text(label, style: theme.textTheme.bodySmall),
            ],
          ),
        );
    return RevoCard(
      padding: const EdgeInsets.all(RevoSpace.s4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Avatar(name: profile.displayName, url: profile.avatarUrl, size: 72),
              const SizedBox(width: RevoSpace.s4),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    UserText(profile.displayName, style: theme.textTheme.headlineMedium),
                    Text('@${profile.username}', textDirection: TextDirection.ltr, style: theme.textTheme.bodyMedium),
                  ],
                ),
              ),
            ],
          ),
          if (bio != null && bio.isNotEmpty) ...[
            const SizedBox(height: RevoSpace.s3),
            UserText(bio, style: theme.textTheme.bodyLarge),
          ],
          const SizedBox(height: RevoSpace.s4),
          Row(
            children: [
              stat(profile.postsCount, l.profilePosts),
              stat(profile.followersCount, l.profileFollowers),
              stat(profile.followingCount, l.profileFollowing),
            ],
          ),
        ],
      ),
    );
  }
}

/// Saved (the website's Settings → Saved), Groups and Notifications (Settings → Notifications).
class _Links extends StatelessWidget {
  const _Links();

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    void open(Widget screen) => Navigator.of(context).push<void>(MaterialPageRoute(builder: (_) => screen));
    return RevoCard(
      child: Column(
        children: [
          ListTile(
            key: const Key('me.saved'),
            leading: const Icon(Icons.bookmark_border),
            title: Text(l.savedTitle),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => open(const SavedScreen()),
          ),
          ListTile(
            key: const Key('me.groups'),
            leading: const Icon(Icons.groups_outlined),
            title: Text(l.groupTitle),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => open(const GroupsScreen()),
          ),
          ListTile(
            key: const Key('me.notifications'),
            leading: const Icon(Icons.notifications_none),
            title: Text(l.pushTitle),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => open(const NotificationsScreen()),
          ),
        ],
      ),
    );
  }
}

class _Settings extends StatelessWidget {
  const _Settings();

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final services = AppScope.of(context);
    final settings = services.settings;
    final theme = Theme.of(context);
    return RevoCard(
      padding: const EdgeInsets.all(RevoSpace.s4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l.themeTitle, style: theme.textTheme.titleSmall),
          const SizedBox(height: RevoSpace.s2),
          SegmentedButton<ThemeMode>(
            showSelectedIcon: false,
            segments: [
              ButtonSegment(value: ThemeMode.dark, label: Text(l.themeDark)),
              ButtonSegment(value: ThemeMode.light, label: Text(l.themeLight)),
              ButtonSegment(value: ThemeMode.system, label: Text(l.themeDevice)),
            ],
            selected: {settings.themeMode},
            onSelectionChanged: (value) => settings.setThemeMode(value.first),
          ),
          const SizedBox(height: RevoSpace.s4),
          Text(l.meLanguage, style: theme.textTheme.titleSmall),
          const SizedBox(height: RevoSpace.s2),
          SegmentedButton<String>(
            showSelectedIcon: false,
            segments: [
              ButtonSegment(value: 'en', label: Text(l.mobileLangEn)),
              ButtonSegment(value: 'ar', label: Text(l.mobileLangAr)),
            ],
            selected: {settings.language},
            onSelectionChanged: (value) => settings.setLanguage(value.first),
          ),
          const SizedBox(height: RevoSpace.s4),
          OutlinedButton(
            onPressed: services.session.signOut,
            style: OutlinedButton.styleFrom(foregroundColor: context.revo.danger),
            child: Text(l.meSignOut),
          ),
        ],
      ),
    );
  }
}
