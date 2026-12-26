import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../l10n/gen/app_localizations.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../data/chat_models.dart';
import 'thread_screen.dart';

/// The name to show for someone: theirs, or "Deleted account". The avatar uses the same one.
String personName(AppLocalizations l, ChatPerson person) => person.deleted ? l.chatDeletedAccount : person.name;

/// A chat's last message: the text, or a word for a photo, voice note, share or GIF.
String chatPreview(AppLocalizations l, String preview) => switch (preview) {
      '[voice]' => l.chatVoice,
      '[photo]' => l.chatPhoto,
      '[post]' => l.shareAPost,
      '[listing]' => l.shareAListing,
      '[gif]' => 'GIF',
      '[removed]' => l.chatRemoved,
      _ => bdi(preview),
    };

IconData? _previewIcon(String preview) => switch (preview) {
      '[voice]' => Icons.mic_none,
      '[photo]' => Icons.photo_camera_outlined,
      '[post]' || '[listing]' => Icons.send_outlined,
      '[gif]' => Icons.gif_box_outlined,
      _ => null,
    };

/// Inbox: the server sends chats and Market conversations as one list, newest first, with the
/// unread count and the waiting requests (ADR 0054). The screen only draws it.
class InboxScreen extends StatefulWidget {
  const InboxScreen({super.key});

  @override
  State<InboxScreen> createState() => _InboxScreenState();
}

class _InboxScreenState extends State<InboxScreen> {
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    final inbox = AppScope.of(context).inbox;
    // After this frame: loading tells the tab bar, which is being built right now.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && inbox.data == null && !inbox.loading) inbox.load();
    });
  }

  Future<void> _open(InboxItem item) async {
    final services = AppScope.of(context);
    final chat = item.chat;
    final market = item.market;
    await Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => chat != null
          ? ThreadScreen.chat(chatId: chat.id, initialOther: chat.other)
          : ThreadScreen.market(
              conversationId: market!.id, initialOther: market.other, listingTitle: market.listingTitle),
    ));
    await services.inbox.load();
  }

  Future<void> _openRequests() async {
    final services = AppScope.of(context);
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const RequestsScreen()));
    await services.inbox.load();
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final inbox = AppScope.of(context).inbox;
    return ListenableBuilder(
      listenable: inbox,
      builder: (context, _) {
        final data = inbox.data;
        final error = inbox.error;
        Widget body;
        if (data == null && error != null) {
          body = ErrorView(message: errorText(l, error), onRetry: inbox.load);
        } else if (data == null) {
          body = const Center(child: CircularProgressIndicator());
        } else {
          body = RefreshIndicator.adaptive(
            onRefresh: inbox.load,
            child: ListView(
              key: const Key('inbox.list'),
              physics: const AlwaysScrollableScrollPhysics(),
              children: [
                if (data.requestCount > 0) _RequestsRow(data: data, onTap: _openRequests),
                if (data.items.isEmpty)
                  EmptyView(title: l.inboxEmpty, text: l.inboxEmptyText, icon: Icons.chat_bubble_outline)
                else
                  for (final item in data.items) InboxRow(item: item, onTap: () => _open(item)),
              ],
            ),
          );
        }
        final unread = data?.unreadCount ?? 0;
        return Scaffold(
          appBar: AppBar(
            title: Text(l.inboxTitle),
            actions: [
              if (unread > 0)
                Padding(
                  padding: const EdgeInsetsDirectional.only(end: RevoSpace.s4),
                  child: _CountChip(text: l.mobileUnreadCount('$unread')),
                ),
            ],
          ),
          body: body,
        );
      },
    );
  }
}

class _CountChip extends StatelessWidget {
  const _CountChip({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    return Center(
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s2, vertical: RevoSpace.s1 / 2),
        decoration: BoxDecoration(color: c.unread, borderRadius: BorderRadius.circular(RevoRadius.pill)),
        child: Text(text,
            style: Theme.of(context).textTheme.labelMedium?.copyWith(color: c.onSignal, fontWeight: FontWeight.w700)),
      ),
    );
  }
}

class _RequestsRow extends StatelessWidget {
  const _RequestsRow({required this.data, required this.onTap});

  final InboxData data;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final theme = Theme.of(context);
    final faces = data.requests.take(3).toList();
    return ListTile(
      key: const Key('inbox.requests'),
      onTap: onTap,
      leading: SizedBox(
        width: 56,
        child: Stack(
          children: [
            for (var i = 0; i < faces.length; i++)
              PositionedDirectional(
                start: i * 8.0,
                top: 0,
                child: Avatar(name: personName(l, faces[i].other), url: faces[i].other.deleted ? null : faces[i].other.avatarUrl, size: 36),
              ),
            if (faces.isEmpty) const Icon(Icons.mark_chat_unread_outlined),
          ],
        ),
      ),
      title: Text(l.chatRequests, style: theme.textTheme.titleMedium),
      subtitle: Text(data.requestCount == 1 ? l.inboxRequestsOne : l.inboxRequestsMany('${data.requestCount}')),
      trailing: const Icon(Icons.chevron_right),
    );
  }
}

/// One conversation in the list.
class InboxRow extends StatelessWidget {
  const InboxRow({super.key, required this.item, required this.onTap});

  final InboxItem item;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final other = item.other;
    final name = personName(l, other);
    final unread = item.unread;
    final chat = item.chat;
    final market = item.market;
    final lastFromMe = chat?.lastFromMe ?? market!.lastFromMe;
    final previewText = chat != null ? chatPreview(l, chat.preview) : bdi(market!.lastBody);
    final icon = chat != null ? _previewIcon(chat.preview) : null;
    final lineStyle = theme.textTheme.bodyMedium?.copyWith(
      color: unread ? c.ink : c.muted,
      fontWeight: unread ? FontWeight.w600 : FontWeight.w400,
    );

    return InkWell(
      key: Key('inbox.${item.key}'),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s4, vertical: RevoSpace.s3),
        child: Row(
          children: [
            Avatar(name: name, url: other.deleted ? null : other.avatarUrl, size: 48),
            const SizedBox(width: RevoSpace.s3),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: UserText(name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: theme.textTheme.titleMedium?.copyWith(fontWeight: unread ? FontWeight.w800 : FontWeight.w600)),
                      ),
                      const SizedBox(width: RevoSpace.s2),
                      Text(timeAgo(l, item.lastAt, AppScope.of(context).now()),
                          style: theme.textTheme.bodySmall?.copyWith(color: unread ? c.unread : c.muted)),
                    ],
                  ),
                  if (market != null)
                    Padding(
                      padding: const EdgeInsets.only(top: RevoSpace.s1 / 2),
                      child: Row(
                        children: [
                          Icon(Icons.storefront_outlined, size: RevoText.s, color: c.signal),
                          const SizedBox(width: RevoSpace.s1),
                          Expanded(
                            child: Text(
                              '${market.myRole == 'buyer' ? l.inboxBuying : l.inboxSelling} · ${bdi(market.listingTitle)}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.bodySmall?.copyWith(color: c.inkSoft),
                            ),
                          ),
                        ],
                      ),
                    ),
                  const SizedBox(height: RevoSpace.s1 / 2),
                  Row(
                    children: [
                      if (icon != null) ...[
                        Icon(icon, size: RevoText.m, color: lineStyle?.color),
                        const SizedBox(width: RevoSpace.s1),
                      ],
                      Expanded(
                        child: Text(
                          lastFromMe ? '${l.inboxYou} $previewText' : previewText,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: lineStyle,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            if (unread) ...[
              const SizedBox(width: RevoSpace.s2),
              Semantics(
                label: l.inboxUnread,
                child: Container(
                  width: RevoSpace.s2 + 2,
                  height: RevoSpace.s2 + 2,
                  decoration: BoxDecoration(color: c.unread, shape: BoxShape.circle),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Message requests: people you don't follow who wrote first.
class RequestsScreen extends StatefulWidget {
  const RequestsScreen({super.key});

  @override
  State<RequestsScreen> createState() => _RequestsScreenState();
}

class _RequestsScreenState extends State<RequestsScreen> {
  List<ChatSummary>? _items;
  Object? _error;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _load();
  }

  Future<void> _load() async {
    try {
      final items = await AppScope.of(context).chats.requests();
      if (!mounted) return;
      setState(() {
        _items = items;
        _error = null;
      });
    } on Object catch (error) {
      if (mounted) setState(() => _error = error);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final items = _items;
    final error = _error;
    Widget body;
    if (items == null && error != null) {
      body = ErrorView(message: errorText(l, error), onRetry: _load);
    } else if (items == null) {
      body = const Center(child: CircularProgressIndicator());
    } else {
      body = RefreshIndicator.adaptive(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            Padding(
              padding: const EdgeInsets.all(RevoSpace.s4),
              child: Text(l.inboxRequestsHint, style: Theme.of(context).textTheme.bodySmall),
            ),
            if (items.isEmpty) EmptyView(title: l.chatRequestsEmpty, icon: Icons.mark_chat_unread_outlined),
            for (final chat in items)
              InboxRow(
                item: InboxItem.chat(chat),
                onTap: () async {
                  await Navigator.of(context).push(MaterialPageRoute<void>(
                    builder: (_) => ThreadScreen.chat(chatId: chat.id, initialOther: chat.other),
                  ));
                  await _load();
                },
              ),
          ],
        ),
      );
    }
    return Scaffold(appBar: AppBar(title: Text(l.chatRequests)), body: body);
  }
}
