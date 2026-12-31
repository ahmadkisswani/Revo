import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../../alerts/ui/notifications_screen.dart';
import '../../groups/ui/groups_screen.dart';
import '../../saved/ui/saved_screen.dart';
import 'edit_profile_screen.dart';

/// Settings and activity (the menu on Me, like the website's Settings): Your profile, Saved,
/// Groups, Notifications, appearance, language and sign out.
class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    return Scaffold(
      appBar: AppBar(title: Text(l.settingsTitle), centerTitle: true),
      body: ListView(
        padding: const EdgeInsets.all(RevoSpace.s4),
        children: const [
          _Links(),
          SizedBox(height: RevoSpace.s4),
          _Settings(),
        ],
      ),
    );
  }
}

/// Your profile, Saved, Groups and Notifications (the website's Settings parts).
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
            key: const Key('me.profile'),
            leading: const Icon(Icons.person_outline),
            title: Text(l.meEditProfile),
            subtitle: Text(l.meProfileSummary),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => open(const EditProfileScreen()),
          ),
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
            key: const Key('settings.signOut'),
            onPressed: () => _askSignOut(context),
            style: OutlinedButton.styleFrom(foregroundColor: context.revo.danger),
            child: Text(l.meSignOut),
          ),
          const SizedBox(height: RevoSpace.s2),
          Text(
            '${l.meSignedInAs} ${bdi(services.session.user?.email ?? '')}',
            key: const Key('settings.email'),
            style: theme.textTheme.bodySmall,
          ),
        ],
      ),
    );
  }
}

/// "Are you sure you want to sign out?" first, like the website's sheet.
Future<void> _askSignOut(BuildContext context) async {
  final l = context.l;
  final session = AppScope.of(context).session;
  final sure = await showModalBottomSheet<bool>(
    context: context,
    showDragHandle: true,
    builder: (sheet) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(RevoSpace.s4, 0, RevoSpace.s4, RevoSpace.s4),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(l.meSignOut, style: Theme.of(sheet).textTheme.titleLarge),
            const SizedBox(height: RevoSpace.s3),
            Text(l.settingsSignOutAsk),
            const SizedBox(height: RevoSpace.s4),
            FilledButton(
              key: const Key('settings.signOutYes'),
              onPressed: () => Navigator.of(sheet).pop(true),
              child: Text(l.settingsSignOutYes),
            ),
            const SizedBox(height: RevoSpace.s2),
            OutlinedButton(onPressed: () => Navigator.of(sheet).pop(false), child: Text(l.appCancel)),
          ],
        ),
      ),
    ),
  );
  if (sure == true) await session.signOut();
}
