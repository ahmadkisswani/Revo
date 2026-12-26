import 'package:material_ui/material_ui.dart';

import '../../../shared/widgets.dart';

/// Market, Alerts and Inbox arrive in later PRs (one feature per PR).
class PlaceholderScreen extends StatelessWidget {
  const PlaceholderScreen({super.key, required this.title, required this.icon});

  final String title;
  final IconData icon;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(title)),
        body: Center(child: EmptyView(title: title, text: context.l.mobileSoon, icon: icon)),
      );
}
