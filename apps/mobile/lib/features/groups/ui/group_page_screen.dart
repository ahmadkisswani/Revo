import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../people/ui/open_person.dart';
import '../../../api/api_error.dart';
import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/gen/app_localizations.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../../compose/ui/compose_screen.dart';
import '../../feed/data/post_list_controller.dart';
import '../../feed/ui/post_list.dart';
import '../../feed/ui/report_sheet.dart';
import '../data/group_controller.dart';
import '../data/group_models.dart';
import 'group_row.dart';

/// Menu words for what the server says I may do to a member (ADR 0054), like the website.
String memberActionText(AppLocalizations l, String action) => switch (action) {
      'approve' => l.groupApprove,
      'reject' => l.groupReject,
      'unban' => l.groupUnban,
      'mute' => l.groupMute,
      'unmute' => l.groupUnmute,
      'remove' => l.groupRemove,
      'ban' => l.groupBan,
      'member' => l.groupMakeMember,
      'moderator' => l.groupMakeModerator,
      'owner' => l.groupMakeOwner,
      _ => action,
    };

/// "Are you sure?" with Cancel / OK.
Future<bool> confirmSure(BuildContext context) async =>
    await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        content: Text(dialog.l.groupSure),
        actions: [
          TextButton(onPressed: () => Navigator.of(dialog).pop(false), child: Text(dialog.l.appCancel)),
          FilledButton(
            key: const Key('sure.yes'),
            onPressed: () => Navigator.of(dialog).pop(true),
            child: Text(dialog.l.mobileYes),
          ),
        ],
      ),
    ) ??
    false;

/// A group: join or leave, its posts, about and rules, and members (with moderator tools).
class GroupPageScreen extends StatefulWidget {
  const GroupPageScreen({super.key, required this.groupId});

  final String groupId;

  @override
  State<GroupPageScreen> createState() => _GroupPageScreenState();
}

enum _Tab { posts, about, members }

class _GroupPageScreenState extends State<GroupPageScreen> {
  GroupController? _group;
  PostListController? _posts;
  late AppServices _services;
  _Tab _tab = _Tab.posts;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _services = AppScope.of(context);
    if (_group != null) return;
    final services = _services;
    _group = GroupController(services.groups, widget.groupId)..addListener(_changed);
    _group!.load();
  }

  /// Posts load once the server says I can read them (and again after joining).
  void _changed() {
    final g = _group!.group;
    final canRead = g?.canRead == true;
    if (canRead && _posts == null) {
      final services = _services;
      _posts = PostListController((cursor) => services.groups.posts(widget.groupId, cursor: cursor), services.feed)
        ..refresh();
    } else if (!canRead && _posts != null) {
      final old = _posts!;
      _posts = null;
      // After the list that shows it is gone.
      WidgetsBinding.instance.addPostFrameCallback((_) => old.dispose());
    }
  }

  @override
  void dispose() {
    _group?.removeListener(_changed);
    _group?.dispose();
    _posts?.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() action) async {
    try {
      await action();
    } on Object catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorText(context.l, error))));
    }
  }

  Future<void> _write() async {
    final posted = await Navigator.of(context).push<Object?>(
      MaterialPageRoute(builder: (_) => ComposeScreen(groupId: widget.groupId)),
    );
    if (posted is Post && mounted) await _posts?.refresh();
  }

  void _choose(_Tab tab) {
    if (tab == _tab) return;
    HapticFeedback.selectionClick();
    setState(() => _tab = tab);
    if (tab == _Tab.members) _run(_group!.loadMembers);
  }

  Future<void> _refresh() async {
    await _group!.load();
    if (_tab == _Tab.members) await _run(_group!.loadMembers);
  }

  @override
  Widget build(BuildContext context) {
    final controller = _group!;
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final l = context.l;
        final g = controller.group;
        final error = controller.error;
        final Widget body;
        if (g == null && error != null) {
          // Gone, or a block between us: "doesn't exist", like the website.
          body = error is ApiException && error.status == 404
              ? EmptyView(key: const Key('group.notFound'), title: l.groupNotFound, icon: Icons.groups_outlined)
              : ErrorView(message: errorText(l, error), onRetry: controller.load);
        } else if (g == null) {
          body = const Center(child: CircularProgressIndicator());
        } else {
          body = _body(context, g);
        }
        return Scaffold(
          appBar: AppBar(
            title: g == null ? null : UserText(g.name, maxLines: 1, overflow: TextOverflow.ellipsis),
            actions: [
              if (g != null && !g.canModerate)
                PopupMenuButton<String>(
                  key: const Key('group.more'),
                  tooltip: l.profileMore,
                  onSelected: (_) => showReportSheet(context, kind: 'group', targetId: g.id),
                  itemBuilder: (_) => [
                    PopupMenuItem(
                      key: const Key('group.report'),
                      value: 'report',
                      child: Text(l.reportReport, style: TextStyle(color: context.revo.danger)),
                    ),
                  ],
                ),
            ],
          ),
          body: body,
        );
      },
    );
  }

  Widget _body(BuildContext context, Group g) {
    final l = context.l;
    final header = <Widget>[
      _Head(group: g),
      const SizedBox(height: RevoSpace.s3),
      _Actions(
        group: g,
        busy: _group!.acting,
        onJoin: () => _run(_group!.join),
        onLeave: () => _run(_group!.leave),
        onLeaveSure: () async {
          if (await confirmSure(context)) await _run(_group!.leave);
        },
        onWrite: _write,
      ),
      if (g.me?.muted == true)
        Padding(
          padding: const EdgeInsets.only(top: RevoSpace.s2),
          child: Text(l.groupYouMuted, style: Theme.of(context).textTheme.bodySmall),
        ),
      const SizedBox(height: RevoSpace.s3),
      SegmentedButton<_Tab>(
        key: const Key('group.tabs'),
        showSelectedIcon: false,
        segments: [
          ButtonSegment(value: _Tab.posts, label: Text(l.groupTabPosts)),
          ButtonSegment(value: _Tab.about, label: Text(l.groupTabAbout)),
          ButtonSegment(value: _Tab.members, label: Text(l.groupTabMembers)),
        ],
        selected: {_tab},
        onSelectionChanged: (value) => _choose(value.first),
      ),
      const SizedBox(height: RevoSpace.s4),
    ];
    final posts = _posts;
    if (_tab == _Tab.posts && g.canRead && posts != null) {
      return PostList(
        controller: posts,
        header: header,
        empty: Padding(
          padding: const EdgeInsets.symmetric(vertical: RevoSpace.s4),
          child: Text(l.groupNoPosts, style: Theme.of(context).textTheme.bodyMedium),
        ),
      );
    }
    final List<Widget> content;
    if (_tab == _Tab.about) {
      content = _about(context, g);
    } else if (!g.canRead) {
      content = [
        EmptyView(key: const Key('group.locked'), title: l.groupPrivateLocked, icon: Icons.key_outlined),
      ];
    } else {
      content = _members(context, g);
    }
    return RefreshIndicator.adaptive(
      onRefresh: _refresh,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(RevoSpace.s4, RevoSpace.s4, RevoSpace.s4, RevoSpace.s6),
        children: [...header, ...content],
      ),
    );
  }

  List<Widget> _about(BuildContext context, Group g) {
    final l = context.l;
    final theme = Theme.of(context);
    return [
      UserText(g.about.isEmpty ? l.groupNoAbout : g.about, style: theme.textTheme.bodyLarge),
      if (g.rules.isNotEmpty) ...[
        const SizedBox(height: RevoSpace.s4),
        Text(l.groupRules, style: theme.textTheme.titleMedium),
        const SizedBox(height: RevoSpace.s2),
        UserText(g.rules, style: theme.textTheme.bodyLarge),
      ],
    ];
  }

  List<Widget> _members(BuildContext context, Group g) {
    final l = context.l;
    final theme = Theme.of(context);
    final c = _group!;
    if (!c.membersLoaded) {
      return const [Padding(padding: EdgeInsets.all(RevoSpace.s6), child: Center(child: CircularProgressIndicator()))];
    }
    Widget row(GroupMember m) => _MemberRow(
          member: m,
          busy: c.acting,
          onAction: (action) async {
            if (['ban', 'owner', 'remove'].contains(action) && !await confirmSure(context)) return;
            await _run(() => c.moderate(m.id, action));
          },
        );
    return [
      if (g.canModerate && c.requests.isNotEmpty) ...[
        Text(l.groupRequests, style: theme.textTheme.titleMedium),
        for (final m in c.requests) row(m),
        const SizedBox(height: RevoSpace.s4),
      ],
      for (final m in c.members) row(m),
      if (g.canModerate && c.banned.isNotEmpty) ...[
        const SizedBox(height: RevoSpace.s4),
        Text(l.groupBanned, style: theme.textTheme.titleMedium),
        for (final m in c.banned) row(m),
      ],
    ];
  }
}

/// Photo beside the name and facts, like the website's group-head.
class _Head extends StatelessWidget {
  const _Head({required this.group});

  final Group group;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Row(
      children: [
        GroupPicture(url: group.photoUrl, size: 72),
        const SizedBox(width: RevoSpace.s4),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              UserText(group.name, style: theme.textTheme.headlineSmall),
              const SizedBox(height: RevoSpace.s1),
              Text(
                groupFacts(context, group, withStatus: false, withCar: true),
                key: const Key('group.facts'),
                style: theme.textTheme.bodyMedium,
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Join / Ask to join / Accept invite / Cancel request / Post + Leave: what the server's `me` says.
class _Actions extends StatelessWidget {
  const _Actions({
    required this.group,
    required this.busy,
    required this.onJoin,
    required this.onLeave,
    required this.onLeaveSure,
    required this.onWrite,
  });

  final Group group;
  final bool busy;
  final VoidCallback onJoin;
  final VoidCallback onLeave;
  final VoidCallback onLeaveSure;
  final VoidCallback onWrite;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final me = group.me;
    final status = me?.status;
    return Wrap(
      spacing: RevoSpace.s2,
      runSpacing: RevoSpace.s2,
      children: [
        if (me == null)
          FilledButton(
            key: const Key('group.join'),
            onPressed: busy ? null : onJoin,
            child: Text(group.isPublic ? l.groupJoin : l.groupAsk),
          ),
        if (status == 'invited')
          FilledButton(key: const Key('group.accept'), onPressed: busy ? null : onJoin, child: Text(l.groupAcceptInvite)),
        if (status == 'pending')
          OutlinedButton(
              key: const Key('group.cancel'), onPressed: busy ? null : onLeave, child: Text(l.groupCancelRequest)),
        if (status == 'active') ...[
          FilledButton.icon(
            key: const Key('group.write'),
            onPressed: onWrite,
            icon: const Icon(Icons.add),
            label: Text(l.groupWrite),
          ),
          if (me?.role != 'owner')
            OutlinedButton(key: const Key('group.leave'), onPressed: busy ? null : onLeaveSure, child: Text(l.groupLeave)),
        ],
      ],
    );
  }
}

class _MemberRow extends StatelessWidget {
  const _MemberRow({required this.member, required this.busy, required this.onAction});

  final GroupMember member;
  final bool busy;
  final void Function(String action) onAction;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    return ListTile(
      key: Key('member.${member.id}'),
      contentPadding: EdgeInsets.zero,
      leading: Avatar(name: member.name, url: member.avatarUrl),
      // Like the website's member row: the person opens their profile.
      onTap: () => openPerson(context, member.id),
      title: Row(
        children: [
          Flexible(child: UserText(member.name, maxLines: 1, overflow: TextOverflow.ellipsis)),
          if (member.role != 'member') ...[
            const SizedBox(width: RevoSpace.s2),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s2, vertical: RevoSpace.s1),
              decoration: BoxDecoration(color: c.tint, borderRadius: BorderRadius.circular(RevoRadius.pill)),
              child: Text(member.role == 'owner' ? l.groupOwner : l.groupModerator, style: theme.textTheme.labelSmall),
            ),
          ],
        ],
      ),
      trailing: member.actions.isEmpty
          ? null
          : PopupMenuButton<String>(
              key: Key('manage.${member.id}'),
              enabled: !busy,
              tooltip: l.groupManage,
              onSelected: onAction,
              itemBuilder: (_) => [
                for (final action in member.actions)
                  PopupMenuItem(key: Key('action.$action'), value: action, child: Text(memberActionText(l, action))),
              ],
              child: Padding(
                padding: const EdgeInsets.all(RevoSpace.s2),
                child: Text(l.groupManage, style: theme.textTheme.labelLarge?.copyWith(color: c.signal)),
              ),
            ),
    );
  }
}
