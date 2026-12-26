import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../../../app_scope.dart';
import '../../../shared/widgets.dart';
import '../../chats/ui/inbox_screen.dart';
import '../../feed/ui/home_screen.dart';
import '../../market/ui/market_screen.dart';
import '../../profile/ui/me_screen.dart';
import 'placeholder_screen.dart';

/// The bottom tabs, like the website's phone bar: Home, Market, Alerts, Inbox, Me.
class TabShell extends StatefulWidget {
  const TabShell({super.key, this.initialTab = 0});

  final int initialTab;

  @override
  State<TabShell> createState() => _TabShellState();
}

class _TabShellState extends State<TabShell> {
  late int _tab = widget.initialTab;

  @override
  Widget build(BuildContext context) {
    final inbox = AppScope.of(context).inbox;
    return ListenableBuilder(
      listenable: inbox,
      builder: (context, _) => _scaffold(context, inbox.unreadCount),
    );
  }

  Widget _scaffold(BuildContext context, int unread) {
    final l = context.l;
    return Scaffold(
      body: IndexedStack(
        index: _tab,
        children: [
          const HomeScreen(),
          const MarketScreen(),
          PlaceholderScreen(title: l.tabsAlerts, icon: Icons.notifications_none),
          const InboxScreen(),
          const MeScreen(),
        ],
      ),
      bottomNavigationBar: DecoratedBox(
        decoration: BoxDecoration(border: Border(top: BorderSide(color: Theme.of(context).dividerColor))),
        child: NavigationBar(
          selectedIndex: _tab,
          onDestinationSelected: (index) {
            HapticFeedback.selectionClick();
            setState(() => _tab = index);
          },
          destinations: [
            NavigationDestination(icon: const Icon(Icons.home_outlined), selectedIcon: const Icon(Icons.home), label: l.tabsHome),
            NavigationDestination(
                icon: const Icon(Icons.storefront_outlined), selectedIcon: const Icon(Icons.storefront), label: l.tabsMarket),
            NavigationDestination(
                icon: const Icon(Icons.notifications_none), selectedIcon: const Icon(Icons.notifications), label: l.tabsAlerts),
            NavigationDestination(
              icon: Badge(isLabelVisible: unread > 0, label: Text('$unread'), child: const Icon(Icons.chat_bubble_outline)),
              selectedIcon: Badge(isLabelVisible: unread > 0, label: Text('$unread'), child: const Icon(Icons.chat_bubble)),
              label: l.tabsInbox,
            ),
            NavigationDestination(icon: const Icon(Icons.person_outline), selectedIcon: const Icon(Icons.person), label: l.tabsMe),
          ],
        ),
      ),
    );
  }
}
