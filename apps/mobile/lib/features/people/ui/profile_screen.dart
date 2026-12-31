import 'package:material_ui/material_ui.dart';

import '../../../api/api_error.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../../chats/data/chat_models.dart';
import '../../chats/ui/thread_screen.dart';
import '../../feed/data/post_list_controller.dart';
import '../../feed/ui/report_sheet.dart';
import '../../profile/ui/me_screen.dart';
import '../data/person_controller.dart';
import 'profile_parts.dart';

/// Someone's page (ProfilePage.tsx): who they are, Follow / Following and Message, their posts,
/// garage and listings. The ⋯ menu: Block or Unblock, Report. Blocked by me: a notice and
/// Unblock, nothing else. Someone who blocked me (or a gone account) is "not here" (the API's 404).
class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key, required this.personId});

  final String personId;

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  PersonController? _person;
  PostListController? _posts;
  bool _opening = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_person != null) return;
    final services = AppScope.of(context);
    _person = PersonController(services.people, widget.personId, onBlocked: services.feed.purgePerson)..load();
    _posts = PostListController((cursor) => services.profile.postsBy(widget.personId, cursor: cursor), services.feed)
      ..refresh();
  }

  @override
  void dispose() {
    _person?.dispose();
    _posts?.dispose();
    super.dispose();
  }

  void _say(Object error) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorText(context.l, error))));
  }

  Future<void> _follow() async {
    try {
      await _person!.toggleFollow();
    } on Object catch (error) {
      _say(error);
    }
  }

  Future<void> _unblock() async {
    try {
      await _person!.setBlocked(false);
      await _posts!.refresh();
    } on Object catch (error) {
      _say(error);
    }
  }

  /// "Block {name}?" with what it does, like the website's sheet.
  Future<void> _confirmBlock(String name) async {
    final l = context.l;
    final c = context.revo;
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
              Text(l.blockTitle(bdi(name)), style: Theme.of(sheet).textTheme.titleLarge),
              const SizedBox(height: RevoSpace.s3),
              Text(l.blockExplain),
              const SizedBox(height: RevoSpace.s4),
              FilledButton(
                key: const Key('block.yes'),
                style: FilledButton.styleFrom(backgroundColor: c.danger, foregroundColor: c.onDanger),
                onPressed: () => Navigator.of(sheet).pop(true),
                child: Text(l.blockYes),
              ),
              const SizedBox(height: RevoSpace.s2),
              OutlinedButton(onPressed: () => Navigator.of(sheet).pop(false), child: Text(l.appCancel)),
            ],
          ),
        ),
      ),
    );
    if (sure != true || !mounted) return;
    try {
      await _person!.setBlocked(true);
    } on Object catch (error) {
      _say(error);
    }
  }

  Future<void> _message() async {
    final profile = _person!.profile;
    if (profile == null) return;
    setState(() => _opening = true);
    try {
      final chatId = await AppScope.of(context).people.openChat(profile.id);
      if (!mounted) return;
      await Navigator.of(context).push<void>(MaterialPageRoute(
        builder: (_) => ThreadScreen.chat(
          chatId: chatId,
          initialOther: ChatPerson(id: profile.id, name: profile.displayName, avatarUrl: profile.avatarUrl),
        ),
      ));
    } on Object catch (error) {
      _say(error);
    } finally {
      if (mounted) setState(() => _opening = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final person = _person!;
    return ListenableBuilder(
      listenable: person,
      builder: (context, _) {
        final l = context.l;
        final c = context.revo;
        final p = person.profile;
        final error = person.error;
        final List<Widget> actions = [];
        if (p != null && !p.isMe) {
          actions.add(PopupMenuButton<String>(
            key: const Key('profile.menu'),
            tooltip: l.profileMore,
            onSelected: (choice) => switch (choice) {
              'unblock' => _unblock(),
              'block' => _confirmBlock(p.displayName),
              _ => showReportSheet(context, kind: 'person', targetId: p.id),
            },
            itemBuilder: (_) => [
              if (p.blockedByMe)
                PopupMenuItem(value: 'unblock', key: const Key('menu.unblock'), child: Text(l.blockUnblock))
              else
                PopupMenuItem(
                  value: 'block',
                  key: const Key('menu.block'),
                  child: Text(l.blockBlock, style: TextStyle(color: c.danger)),
                ),
              PopupMenuItem(
                value: 'report',
                key: const Key('menu.reportPerson'),
                child: Text(l.reportReport, style: TextStyle(color: c.danger)),
              ),
            ],
          ));
        }

        Widget body;
        if (p == null && error != null) {
          final gone = error is ApiException && error.status == 404;
          body = gone
              ? EmptyView(key: const Key('profile.notFound'), title: l.profileNotFound, icon: Icons.person_off_outlined)
              : ErrorView(message: errorText(l, error), onRetry: person.load);
        } else if (p == null) {
          body = const Center(child: CircularProgressIndicator());
        } else {
          final head = RevoCard(
            padding: const EdgeInsets.all(RevoSpace.s4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                ProfileHead(profile: p),
                const SizedBox(height: RevoSpace.s4),
                if (p.isMe)
                  OutlinedButton(
                    key: const Key('profile.edit'),
                    // Like the website (Edit → /me): my own Me page.
                    onPressed: () => Navigator.of(context)
                        .push<void>(MaterialPageRoute(builder: (_) => const MeScreen()))
                        .then((_) => person.load()),
                    child: Text(l.meEditShort),
                  )
                else if (!p.blockedByMe)
                  Row(
                    children: [
                      Expanded(
                        child: p.followedByMe
                            ? OutlinedButton(
                                key: const Key('profile.follow'),
                                onPressed: person.following ? null : _follow,
                                child: Text(l.profileFollowingButton),
                              )
                            : FilledButton(
                                key: const Key('profile.follow'),
                                onPressed: person.following ? null : _follow,
                                child: Text(l.profileFollow),
                              ),
                      ),
                      const SizedBox(width: RevoSpace.s3),
                      Expanded(
                        child: OutlinedButton(
                          key: const Key('profile.message'),
                          onPressed: _opening ? null : _message,
                          child: Text(l.chatMessage),
                        ),
                      ),
                    ],
                  ),
              ],
            ),
          );
          if (!p.isMe && p.blockedByMe) {
            body = ListView(
              padding: const EdgeInsets.all(RevoSpace.s4),
              children: [
                head,
                const SizedBox(height: RevoSpace.s4),
                Text(l.blockBlocked(bdi(p.displayName)), key: const Key('profile.blockedNotice')),
                const SizedBox(height: RevoSpace.s3),
                Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: OutlinedButton(
                    key: const Key('profile.unblock'),
                    onPressed: person.blocking ? null : _unblock,
                    child: Text(l.blockUnblock),
                  ),
                ),
              ],
            );
          } else {
            body = ProfileSections(
              accountId: p.id,
              posts: _posts!,
              header: [head],
              onRefresh: person.load,
            );
          }
        }
        return Scaffold(
          appBar: AppBar(
            title: Text(p == null ? '' : '@${p.username}', textDirection: TextDirection.ltr),
            centerTitle: true,
            actions: actions,
          ),
          body: body,
        );
      },
    );
  }
}
