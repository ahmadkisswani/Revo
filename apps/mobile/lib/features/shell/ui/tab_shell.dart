import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../../../app_scope.dart';
import '../../../shared/widgets.dart';
import '../../alerts/ui/alerts_screen.dart';
import '../../chats/ui/inbox_screen.dart';
import '../../feed/ui/home_screen.dart';
import '../../market/ui/market_screen.dart';
import '../../profile/ui/me_screen.dart';
import '../../settings/ui/standing_screen.dart';

/// The Alerts tab's place in the bar.
const alertsTab = 2;

/// The number on a tab: at most 99, like the website's tab bar.
String badgeText(int count) => '${count > 99 ? 99 : count}';

/// The bottom tabs, like the website's phone bar: Home, Market, Alerts, Inbox, Me.
class TabShell extends StatefulWidget {
  const TabShell({super.key, this.initialTab = 0});

  final int initialTab;

  @override
  State<TabShell> createState() => _TabShellState();
}

class _TabShellState extends State<TabShell> {
  late int _tab = widget.initialTab;
  StreamSubscription<void>? _pushOpened;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    final services = AppScope.of(context);
    // A tapped push opens Alerts.
    _pushOpened = services.push.opened.listen((_) => _select(alertsTab));
    if (_tab == alertsTab) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) services.alerts.opened();
      });
    }
  }

  @override
  void dispose() {
    unawaited(_pushOpened?.cancel());
    super.dispose();
  }

  void _select(int index) {
    setState(() => _tab = index);
    // Opening Alerts loads them and marks them read (like opening the website's Alerts page).
    if (index == alertsTab) unawaited(AppScope.of(context).alerts.opened());
  }

  @override
  Widget build(BuildContext context) {
    final services = AppScope.of(context);
    return ListenableBuilder(
      listenable: Listenable.merge([services.inbox, services.alerts]),
      builder: (context, _) => _scaffold(context, services.inbox.unreadCount, services.alerts.unreadCount),
    );
  }

  Widget _scaffold(BuildContext context, int unread, int alerts) {
    final l = context.l;
    Widget badged(IconData icon, int count, String key) => Badge(
          key: Key(key),
          isLabelVisible: count > 0,
          label: Text(badgeText(count)),
          child: Icon(icon),
        );
    return Scaffold(
      // While suspended: the website's banner, with "Ask for a review", above every tab.
      body: Column(
        children: [
          const SuspendedBanner(),
          Expanded(
            child: IndexedStack(
              index: _tab,
              children: const [
                HomeScreen(),
                MarketScreen(),
                AlertsScreen(),
                InboxScreen(),
                MeScreen(),
              ],
            ),
          ),
        ],
      ),
      bottomNavigationBar: DecoratedBox(
        decoration: BoxDecoration(border: Border(top: BorderSide(color: Theme.of(context).dividerColor))),
        child: NavigationBar(
          selectedIndex: _tab,
          onDestinationSelected: (index) {
            HapticFeedback.selectionClick();
            _select(index);
          },
          destinations: [
            NavigationDestination(icon: const Icon(Icons.home_outlined), selectedIcon: const Icon(Icons.home), label: l.tabsHome),
            NavigationDestination(
                icon: const Icon(Icons.storefront_outlined), selectedIcon: const Icon(Icons.storefront), label: l.tabsMarket),
            NavigationDestination(
              icon: badged(Icons.notifications_none, alerts, 'tab.alerts.badge'),
              selectedIcon: badged(Icons.notifications, alerts, 'tab.alerts.badge.selected'),
              label: l.tabsAlerts,
            ),
            NavigationDestination(
              icon: badged(Icons.chat_bubble_outline, unread, 'tab.inbox.badge'),
              selectedIcon: badged(Icons.chat_bubble, unread, 'tab.inbox.badge.selected'),
              label: l.tabsInbox,
            ),
            NavigationDestination(icon: const Icon(Icons.person_outline), selectedIcon: const Icon(Icons.person), label: l.tabsMe),
          ],
        ),
      ),
    );
  }
}
