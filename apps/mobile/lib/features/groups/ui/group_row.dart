import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../l10n/plural.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../data/group_models.dart';

/// "Public · 12 members · Request sent": the line under a group's name (website GroupRow).
String groupFacts(BuildContext context, Group group, {bool withStatus = true, bool withCar = false}) {
  final l = context.l;
  final car = group.car;
  return [
    group.isPublic ? l.groupPublic : l.groupPrivate,
    membersCount(l, group.memberCount),
    if (withCar && car != null) bdi(car),
    if (withStatus && group.me?.status == 'pending') l.groupRequested,
    if (withStatus && group.me?.status == 'invited') l.groupInvited,
  ].join(' · ');
}

/// The group's picture, or the people icon.
class GroupPicture extends StatelessWidget {
  const GroupPicture({super.key, required this.url, this.size = 56});

  final String? url;
  final double size;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    final path = url;
    return ClipRRect(
      borderRadius: BorderRadius.circular(RevoRadius.m),
      child: SizedBox.square(
        dimension: size,
        child: ColoredBox(
          color: c.paperHigh,
          child: path == null
              ? Icon(Icons.groups_outlined, color: c.muted, size: size / 2)
              : Image.network(
                  '${AppScope.of(context).client.resolve(path)}?w=320',
                  fit: BoxFit.cover,
                  errorBuilder: (_, __, ___) => Icon(Icons.groups_outlined, color: c.muted, size: size / 2),
                ),
        ),
      ),
    );
  }
}

class GroupRow extends StatelessWidget {
  const GroupRow({super.key, required this.group, required this.onOpen});

  final Group group;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ListTile(
      key: Key('group.${group.id}'),
      contentPadding: EdgeInsets.zero,
      leading: GroupPicture(url: group.photoUrl, size: 48),
      title: UserText(group.name, style: theme.textTheme.titleSmall, maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text(groupFacts(context, group)),
      onTap: onOpen,
    );
  }
}
