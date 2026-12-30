import 'package:material_ui/material_ui.dart';

import 'follows_screen.dart';
import 'profile_screen.dart';

/// Tapping a person anywhere (feed, comments, groups, alerts, chats, the seller) opens their
/// profile, like `/people/:id` links on the website. An empty id (a deleted account) does nothing.
Future<void> openPerson(BuildContext context, String id) async {
  if (id.isEmpty) return;
  await Navigator.of(context).push<void>(MaterialPageRoute(builder: (_) => ProfileScreen(personId: id)));
}

/// Who follows a person ('followers') or whom they follow ('following').
Future<void> openFollows(BuildContext context, String id, String direction) async {
  if (id.isEmpty) return;
  await Navigator.of(context)
      .push<void>(MaterialPageRoute(builder: (_) => FollowsScreen(personId: id, direction: direction)));
}
