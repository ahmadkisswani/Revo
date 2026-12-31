import 'package:material_ui/material_ui.dart';

import '../../people/ui/follows_screen.dart';
import '../../people/ui/profile_screen.dart';
import '../../../app_scope.dart';
import '../../../l10n/gen/app_localizations.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../../groups/ui/group_page_screen.dart';
import '../../post/ui/post_screen.dart';
import '../data/alert_models.dart';

/// "liked your post", "invited you to join {group}", ... (the website's TEXT map).
String alertText(AppLocalizations l, AlertGroup group) {
  final name = bdi(group.groupName ?? '');
  return switch (group.kind) {
    'like' => l.alertsLiked,
    'comment' => l.alertsCommented,
    'follow' => l.alertsFollowed,
    'reply' => l.alertsReplied,
    'mention' => l.alertsMentioned,
    'group_invite' => l.alertsGroupInvite(name),
    'group_request' => l.alertsGroupRequest(name),
    _ => '',
  };
}

/// "Rami", "Rami and Dana", "Rami, Dana and 1 other", "Rami, Dana and 4 others".
void alertNames(AppLocalizations l, AlertGroup group, void Function(String name) name, void Function(String text) text) {
  final names = group.actors.map((a) => a.name).toList();
  if (names.isEmpty) return;
  if (group.count == 1 || names.length == 1) {
    name(names[0]);
  } else if (group.count == 2) {
    name(names[0]);
    text(' ${l.alertsAnd} ');
    name(names[1]);
  } else {
    name(names[0]);
    text('${l.alertsComma} ');
    name(names[1]);
    text(' ${group.count == 3 ? l.alertsOtherOne : l.alertsOthers('${group.count - 2}')}');
  }
}

IconData alertIcon(String kind) => switch (kind) {
      'like' => Icons.favorite,
      'comment' || 'reply' => Icons.chat_bubble_outline,
      'follow' => Icons.person_outline,
      'mention' => Icons.alternate_email,
      _ => Icons.groups_outlined,
    };

/// The start of a comment in quotes that fit its own language (the website's `quoted`).
String quotedSnippet(String text) =>
    autoDirection(text) == TextDirection.rtl ? '«$text»' : '“$text”';

/// Alerts: the server sends sections (New, Today, This week, Earlier) and folded rows (ADR 0055).
/// The tab bar calls `AlertsController.opened` when this tab is shown.
class AlertsScreen extends StatelessWidget {
  const AlertsScreen({super.key});

  Future<void> _open(BuildContext context, AlertGroup group) async {
    final l = context.l;
    final screen = switch (group.targetType) {
      'post' => PostScreen(postId: group.targetId),
      'group' => GroupPageScreen(groupId: group.targetId),
      'person' => ProfileScreen(personId: group.targetId),
      'followers' => FollowsScreen(personId: group.targetId, direction: 'followers'),
      _ => null,
    };
    if (screen == null) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(l.mobileSoon)));
      return;
    }
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => screen));
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final alerts = AppScope.of(context).alerts;
    return Scaffold(
      appBar: AppBar(title: Text(l.tabsAlerts)),
      body: ListenableBuilder(
        listenable: alerts,
        builder: (context, _) {
          final sections = alerts.sections;
          final error = alerts.error;
          if (sections == null && error != null) {
            return ErrorView(message: errorText(l, error), onRetry: alerts.load);
          }
          if (sections == null) return const Center(child: CircularProgressIndicator());
          final children = <Widget>[];
          if (sections.isEmpty) {
            children.add(EmptyView(title: l.alertsEmpty, text: l.alertsText, icon: Icons.notifications_none));
          }
          for (final section in sections) {
            children.add(_SectionTitle(section.key));
            for (final group in section.groups) {
              children.add(AlertRow(group: group, onTap: () => _open(context, group)));
            }
          }
          if (alerts.nextCursor != null) {
            children.add(const Padding(
              padding: EdgeInsets.all(RevoSpace.s4),
              child: Center(child: CircularProgressIndicator()),
            ));
          }
          return NotificationListener<ScrollNotification>(
            onNotification: (n) {
              if (n.metrics.extentAfter < 400) alerts.loadMore();
              return false;
            },
            child: RefreshIndicator.adaptive(
              onRefresh: alerts.load,
              child: ListView(
                key: const Key('alerts.list'),
                physics: const AlwaysScrollableScrollPhysics(),
                children: children,
              ),
            ),
          );
        },
      ),
    );
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle(this.section);

  final String section;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final title = switch (section) {
      'new' => l.alertsSectionNew,
      'today' => l.alertsSectionToday,
      'week' => l.alertsSectionWeek,
      _ => l.alertsSectionEarlier,
    };
    return Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(RevoSpace.s4, RevoSpace.s3, RevoSpace.s4, RevoSpace.s1),
      child: Semantics(
        header: true,
        child: Text(title,
            style: Theme.of(context).textTheme.bodySmall?.copyWith(color: context.revo.muted, fontWeight: FontWeight.w700)),
      ),
    );
  }
}

/// One row: faces with the kind's small badge, who and what, the time, the comment's start, and
/// a dot while it is new.
class AlertRow extends StatelessWidget {
  const AlertRow({super.key, required this.group, required this.onTap});

  final AlertGroup group;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final base = theme.textTheme.bodyMedium?.copyWith(color: c.ink);
    final spans = <InlineSpan>[];
    alertNames(
      l,
      group,
      (name) => spans.add(TextSpan(text: bdi(name), style: const TextStyle(fontWeight: FontWeight.w700))),
      (text) => spans.add(TextSpan(text: text)),
    );
    spans
      ..add(TextSpan(text: ' ${alertText(l, group)} '))
      ..add(TextSpan(
        text: timeAgo(l, group.latestAt, AppScope.of(context).now()),
        style: TextStyle(color: c.muted, fontSize: RevoText.s),
      ));
    final snippet = group.snippet;
    final faces = group.actors.take(2).toList();
    return InkWell(
      key: Key('alert.${group.key}'),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s4, vertical: RevoSpace.s3),
        child: Row(
          children: [
            _Faces(faces: faces, kind: group.kind),
            const SizedBox(width: RevoSpace.s3),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text.rich(TextSpan(style: base, children: spans), key: const Key('alert.text')),
                  if (snippet != null && snippet.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: RevoSpace.s1 / 2),
                      child: UserText(quotedSnippet(snippet),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.bodyMedium?.copyWith(
                            color: group.unread ? c.ink : c.muted,
                            fontWeight: group.unread ? FontWeight.w700 : FontWeight.w400,
                          )),
                    ),
                ],
              ),
            ),
            if (group.unread)
              Padding(
                padding: const EdgeInsetsDirectional.only(start: RevoSpace.s2),
                child: Semantics(
                  label: l.alertsNew,
                  child: Container(
                    key: const Key('alert.dot'),
                    width: 10,
                    height: 10,
                    decoration: BoxDecoration(color: c.unread, shape: BoxShape.circle),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _Faces extends StatelessWidget {
  const _Faces({required this.faces, required this.kind});

  final List<AlertActor> faces;
  final String kind;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    final like = kind == 'like';
    return SizedBox(
      width: 48,
      height: 48,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          if (faces.length > 1) ...[
            PositionedDirectional(start: 0, top: 4, child: Avatar(name: faces[0].name, url: faces[0].avatarUrl, size: 32)),
            PositionedDirectional(
              start: 18,
              top: 4,
              child: Container(
                decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: c.paper, width: 2)),
                child: Avatar(name: faces[1].name, url: faces[1].avatarUrl, size: 32),
              ),
            ),
          ] else if (faces.isNotEmpty)
            Avatar(name: faces[0].name, url: faces[0].avatarUrl, size: 48),
          PositionedDirectional(
            end: -6,
            bottom: -4,
            child: Container(
              width: 22,
              height: 22,
              decoration: BoxDecoration(
                color: like ? c.signal : c.paperRaised,
                shape: BoxShape.circle,
                border: Border.all(color: c.paper, width: 2),
              ),
              child: Icon(alertIcon(kind), size: 12, color: like ? c.onSignal : c.ink),
            ),
          ),
        ],
      ),
    );
  }
}
