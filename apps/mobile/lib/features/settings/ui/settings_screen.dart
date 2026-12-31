import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../../alerts/ui/notifications_screen.dart';
import '../../garage/ui/garage_screen.dart';
import '../../legal/ui/legal_screen.dart';
import '../../profile/ui/edit_profile_screen.dart';
import '../../saved/ui/saved_screen.dart';
import 'about_you_screen.dart';
import 'account_parts.dart';
import 'delete_account_screen.dart';
import 'devices_screen.dart';
import 'public_links.dart';
import 'settings_parts.dart';
import 'standing_screen.dart';

/// One row of Settings: icon, name, current value, ›. Like the website's PARTS and links.
class _Row {
  const _Row(this.id, this.icon, this.label, this.open, {this.value = ''});

  final String id;
  final IconData icon;
  final String label;
  final Widget Function() open;
  final String value;
}

/// Settings, like the website's: a search box, rows grouped (your account, how you use Revo,
/// who can see your content, your data), Sign out, and who is signed in. One part per screen.
class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  final _search = TextEditingController();
  String? _city;
  bool _detailsLoaded = false;
  int? _blocked;
  bool? _links;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    unawaited(_loadValues());
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  /// The values on the right of the rows (city, how many blocked, links on/off).
  Future<void> _loadValues() async {
    final account = AppScope.of(context).account;
    Future<void> run(Future<void> Function() f) async {
      try {
        await f();
      } on Object {
        // A value that can't be loaded is just left out, like on the website.
      }
    }

    await Future.wait([
      run(() async {
        final d = await account.details();
        if (!mounted) return;
        setState(() {
          _city = d.city;
          _detailsLoaded = true;
        });
      }),
      run(() async {
        final b = await account.blocked();
        if (mounted) setState(() => _blocked = b.length);
      }),
      run(() async {
        final p = await account.publicLinks();
        if (mounted) setState(() => _links = p.allowed);
      }),
    ]);
  }

  Future<void> _open(Widget Function() screen) async {
    await Navigator.of(context).push<void>(MaterialPageRoute(builder: (_) => screen()));
    if (mounted) unawaited(_loadValues());
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final services = AppScope.of(context);
    final settings = services.settings;
    final language = settings.language;
    final themeLabel = switch (settings.themeMode) {
      ThemeMode.light => l.themeLight,
      ThemeMode.system => l.themeDevice,
      ThemeMode.dark => l.themeDark,
    };
    final groups = <(String, List<_Row>)>[
      (l.settingsGroupAccount, [
        _Row('profile', Icons.person_outline, l.meEditProfile, () => const EditProfileScreen()),
        _Row('about', Icons.people_outline, l.detailsTitle, () => const AboutYouScreen(),
            value: _city ?? (_detailsLoaded ? l.detailsNotSay : '')),
        _Row('devices', Icons.devices_outlined, l.mobileDevicesTitle, () => const DevicesScreen()),
      ]),
      (l.settingsGroupUse, [
        _Row('notifications', Icons.notifications_none, l.pushTitle, () => const NotificationsScreen()),
        _Row('language', Icons.language, l.meLanguage, () => const SettingsLanguageScreen(),
            value: language == 'ar' ? l.mobileLangAr : l.mobileLangEn),
        _Row('appearance', Icons.contrast, l.themeTitle, () => const SettingsThemeScreen(), value: themeLabel),
        _Row('interests', Icons.favorite_border, l.interestsTitle, () => const InterestsScreen()),
        _Row('garage', Icons.garage_outlined, l.garageTitle, () => const GarageScreen()),
        _Row('saved', Icons.bookmark_border, l.savedTitle, () => const SavedScreen()),
      ]),
      (l.settingsGroupVisibility, [
        _Row('blocked', Icons.block, l.blockedTitle, () => const BlockedScreen(), value: _blocked?.toString() ?? ''),
        _Row('standing', Icons.shield_outlined, l.standingTitle, () => const StandingScreen()),
        _Row('links', Icons.public, l.linksTitle, () => const PublicLinksScreen(),
            value: _links == null ? '' : (_links! ? l.linksOn : l.linksOff)),
      ]),
      (l.settingsGroupData, [
        _Row('data', Icons.download_outlined, l.dataTitle, () => const DownloadDataScreen()),
        _Row('delete', Icons.delete_outline, l.deleteAccountTitle, () => const DeleteAccountScreen()),
      ]),
      // Help, Privacy and Terms: the website's public pages, the same texts.
      (l.settingsGroupAbout, [
        _Row('help', Icons.help_outline, l.legalHelp, () => const LegalScreen(kind: LegalKind.help)),
        _Row('privacy', Icons.privacy_tip_outlined, l.legalPrivacy, () => const LegalScreen(kind: LegalKind.privacy)),
        _Row('terms', Icons.description_outlined, l.legalTerms, () => const LegalScreen(kind: LegalKind.terms)),
      ]),
    ];
    // Search: by the row's name, in the current language.
    final q = _search.text.trim().toLowerCase();
    bool matches(String label) => q.isEmpty || label.toLowerCase().contains(q);
    final shown = [
      for (final (title, rows) in groups)
        if (rows.any((r) => matches(r.label))) (title, rows.where((r) => matches(r.label)).toList()),
    ];
    final showSignOut = matches(l.meSignOut);
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(l.settingsTitle), centerTitle: true),
      body: ListView(
        padding: partPadding,
        children: [
          TextField(
            key: const Key('settings.search'),
            controller: _search,
            onChanged: (_) => setState(() {}),
            textInputAction: TextInputAction.search,
            decoration: InputDecoration(
              hintText: l.settingsSearch,
              prefixIcon: const Icon(Icons.search),
              suffixIcon: _search.text.isEmpty
                  ? null
                  : IconButton(
                      tooltip: l.mobileSearchClear,
                      icon: const Icon(Icons.close),
                      onPressed: () => setState(_search.clear),
                    ),
            ),
          ),
          for (final (title, rows) in shown) ...[
            Padding(
              padding: const EdgeInsetsDirectional.fromSTEB(RevoSpace.s2, RevoSpace.s5, RevoSpace.s2, RevoSpace.s2),
              child: Text(title, style: theme.textTheme.titleSmall?.copyWith(color: context.revo.muted)),
            ),
            RevoCard(
              child: Column(
                children: [
                  for (final row in rows)
                    ListTile(
                      key: Key('settings.${row.id}'),
                      leading: Icon(row.icon),
                      title: Text(row.label),
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          if (row.value.isNotEmpty)
                            Text(row.value, style: TextStyle(color: context.revo.muted)),
                          const Icon(Icons.chevron_right),
                        ],
                      ),
                      onTap: () => _open(row.open),
                    ),
                ],
              ),
            ),
          ],
          if (showSignOut) ...[
            const SizedBox(height: RevoSpace.s5),
            RevoCard(
              child: ListTile(
                key: const Key('settings.signOut'),
                leading: Icon(Icons.logout, color: context.revo.danger),
                title: Text(l.meSignOut, style: TextStyle(color: context.revo.danger)),
                onTap: () => _askSignOut(context),
              ),
            ),
          ],
          if (shown.isEmpty && !showSignOut) ...[
            const SizedBox(height: RevoSpace.s4),
            Hint(l.settingsNoMatch),
          ],
          const SizedBox(height: RevoSpace.s3),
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

/// A radio list, like the website's language and look pickers.
class _Choices<T> extends StatelessWidget {
  const _Choices({required this.options, required this.selected, required this.onPick});

  final List<(T, String)> options;
  final T selected;
  final ValueChanged<T> onPick;

  @override
  Widget build(BuildContext context) => ListView(
        padding: partPadding,
        children: [
          RevoCard(
            child: Column(
              children: [
                for (final (value, label) in options)
                  ListTile(
                    key: Key('choice.$value'),
                    title: Text(label),
                    trailing: Icon(
                      value == selected ? Icons.radio_button_checked : Icons.radio_button_unchecked,
                      color: value == selected ? context.revo.signal : context.revo.muted,
                    ),
                    selected: value == selected,
                    onTap: () => onPick(value),
                  ),
              ],
            ),
          ),
        ],
      );
}

/// Each language written in itself.
class SettingsLanguageScreen extends StatelessWidget {
  const SettingsLanguageScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final settings = AppScope.of(context).settings;
    return ListenableBuilder(
      listenable: settings,
      builder: (context, _) => SettingsPartScreen(
        title: context.l.meLanguage,
        child: _Choices<String>(
          options: [('en', context.l.mobileLangEn), ('ar', context.l.mobileLangAr)],
          selected: settings.language,
          onPick: settings.setLanguage,
        ),
      ),
    );
  }
}

/// Dark (Revo's own look), light, or the phone's choice (ADR 0072). Kept on this phone.
class SettingsThemeScreen extends StatelessWidget {
  const SettingsThemeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final settings = AppScope.of(context).settings;
    return ListenableBuilder(
      listenable: settings,
      builder: (context, _) => SettingsPartScreen(
        title: context.l.themeTitle,
        child: _Choices<ThemeMode>(
          options: [
            (ThemeMode.dark, context.l.themeDark),
            (ThemeMode.light, context.l.themeLight),
            (ThemeMode.system, context.l.themeDevice),
          ],
          selected: settings.themeMode,
          onPick: settings.setThemeMode,
        ),
      ),
    );
  }
}

/// "Are you sure you want to sign out?" first, like the website's sheet.
Future<void> _askSignOut(BuildContext context) async {
  final l = context.l;
  final session = AppScope.of(context).session;
  final sure = await askSure(context,
      title: l.meSignOut, text: l.settingsSignOutAsk, yes: l.settingsSignOutYes, yesKey: const Key('settings.signOutYes'));
  if (sure) await session.signOut();
}
