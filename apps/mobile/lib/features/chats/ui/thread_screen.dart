import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../people/ui/open_person.dart';
import '../../../api/api_error.dart';
import '../../../api/live.dart';
import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../data/chat_models.dart';
import '../data/chats_repository.dart';
import '../data/message_order.dart';
import '../data/thread_source.dart';
import 'inbox_screen.dart';
import 'message_bubble.dart';

/// A conversation: a chat (text, photos, voice notes, shared listings) or a Market conversation
/// about one listing. Same screen for both, like the website's Inbox.
class ThreadScreen extends StatefulWidget {
  const ThreadScreen.chat({super.key, required String this.chatId, this.initialOther})
      : conversationId = null,
        listingTitle = null;

  const ThreadScreen.market({super.key, required String this.conversationId, this.initialOther, this.listingTitle})
      : chatId = null;

  final String? chatId;
  final String? conversationId;

  /// Shown in the bar until the thread loads.
  final Object? initialOther;
  final String? listingTitle;

  @override
  State<ThreadScreen> createState() => _ThreadScreenState();
}

class _ThreadScreenState extends State<ThreadScreen> {
  late ThreadSource _source;
  ThreadSnapshot? _thread;
  List<ThreadMessage> _messages = const [];
  Object? _error;
  bool _loading = false;
  bool _started = false;
  bool _sending = false;
  bool _answering = false;
  bool _unavailable = false;
  String? _sendError;
  List<OutgoingPhoto> _photos = const [];
  int _pendingIds = 0;
  StreamSubscription<LiveSignal>? _live;
  final _text = TextEditingController();

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    final services = AppScope.of(context);
    _source = widget.chatId != null
        ? ChatThreadSource(services.chats, widget.chatId!)
        : MarketThreadSource(services.market, widget.conversationId!);
    _live = services.live.signals.listen(_onSignal);
    _load();
  }

  @override
  void dispose() {
    unawaited(_live?.cancel());
    _text.dispose();
    super.dispose();
  }

  void _onSignal(LiveSignal signal) {
    final other = _thread?.other;
    if (signal.type == 'blocked' && other != null && signal.accountId == other.id) {
      setState(() => _unavailable = true);
      return;
    }
    if (_source.isAbout(signal)) unawaited(_load());
  }

  ChatPerson? get _initialOther {
    final value = widget.initialOther;
    if (value is ChatPerson) return value;
    if (value is Author) return ChatPerson(id: value.id, name: value.name, avatarUrl: value.avatarUrl);
    return null;
  }

  Future<void> _load() async {
    final inbox = AppScope.of(context).inbox;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final thread = await _source.load();
      if (!mounted) return;
      setState(() {
        _thread = thread;
        _messages = applyNewestPage(_messages, thread.messages);
      });
      if (thread.unread && !thread.needsAnswer) {
        unawaited(_source.markRead().then((_) => inbox.load(), onError: (Object _) {}));
      }
    } on Object catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error;
        if (_isBlocked(error)) _unavailable = true;
      });
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  static bool _isBlocked(Object error) =>
      error is ApiException && error.fields.values.contains('person.blocked');

  Future<void> _pickPhotos() async {
    final services = AppScope.of(context);
    final room = maxChatPhotos - _photos.length;
    if (room <= 0) return;
    final picked = await services.pickPhotos(room);
    if (!mounted || picked.isEmpty) return;
    final fits = picked.where((p) => p.bytes.length <= maxPhotoBytes).toList();
    setState(() {
      _photos = [..._photos, ...fits].take(maxChatPhotos).toList();
      _sendError = fits.length < picked.length ? 'photo.tooBig' : null;
    });
  }

  Future<void> _send() async {
    final text = _text.text.trim();
    final photos = _photos;
    if ((text.isEmpty && photos.isEmpty) || _sending) return;
    final pending = ThreadMessage(
      id: 'pending-${_pendingIds++}',
      mine: true,
      body: text,
      createdAt: AppScope.of(context).now().toUtc(),
      pending: true,
    );
    setState(() {
      _sending = true;
      _sendError = null;
      _messages = mergeMessages(_messages, [pending]);
    });
    try {
      final message = await _source.send(text, photos);
      if (!mounted) return;
      _text.clear();
      setState(() {
        _photos = const [];
        _messages = mergeMessages(_messages.where((m) => m.id != pending.id).toList(), [message]);
      });
      unawaited(AppScope.of(context).inbox.load());
    } on ApiException catch (error) {
      if (!mounted) return;
      final errors = formErrorsFrom(error);
      setState(() {
        _messages = _messages.where((m) => m.id != pending.id).toList();
        if (_isBlocked(error)) {
          _unavailable = true;
        } else {
          _sendError = errors.form ?? errors.fields.values.firstOrNull ?? 'generic';
        }
      });
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _answer({required bool accept}) async {
    setState(() => _answering = true);
    try {
      await _source.answer(accept: accept);
      if (!mounted) return;
      unawaited(AppScope.of(context).inbox.load());
      if (accept) {
        await _load();
      } else {
        Navigator.of(context).pop();
      }
    } on ApiException catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorText(context.l, error))));
    } finally {
      if (mounted) setState(() => _answering = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final thread = _thread;
    final error = _error;
    final other = thread?.other ?? _initialOther;
    final name = other == null ? l.inboxTitle : personName(l, other);
    final listingTitle = thread?.listingTitle ?? widget.listingTitle;
    final notFound = error is ApiException && error.status == 404;

    Widget body;
    if (notFound) {
      body = EmptyView(title: l.inboxNotFound, icon: Icons.chat_bubble_outline);
    } else if (thread == null && _loading) {
      body = const Center(child: CircularProgressIndicator());
    } else if (thread == null && error != null && !_unavailable) {
      body = ErrorView(message: errorText(l, error), onRetry: _load);
    } else {
      final entries = threadEntries(_messages).reversed.toList();
      final readAt = thread?.otherReadAt;
      final lastMine = _messages.lastWhere((m) => m.mine && !m.pending, orElse: () => _noMessage);
      final seenId = readAt != null && lastMine != _noMessage && !lastMine.createdAt.isAfter(readAt) ? lastMine.id : null;
      final listingId = thread?.listingId;
      body = RefreshIndicator.adaptive(
        onRefresh: _load,
        child: ListView.builder(
          key: const Key('thread.list'),
          reverse: true,
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(RevoSpace.s4),
          itemCount: entries.length + (listingId != null ? 1 : 0),
          itemBuilder: (context, index) {
            if (index == entries.length) {
              // At the top (the list is reversed): the listing this conversation is about.
              return Padding(
                padding: const EdgeInsets.only(bottom: RevoSpace.s3),
                child: SharedListingCard(listingId: listingId!, fallbackTitle: listingTitle),
              );
            }
            final entry = entries[index];
            return switch (entry) {
              DayEntry(:final day) => DaySeparator(day: day),
              MessageEntry(:final message) => MessageBubble(message: message, seen: message.id == seenId),
            };
          },
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(
        titleSpacing: 0,
        // The person at the top opens their profile (the website's chat header link).
        title: GestureDetector(
          key: const Key('thread.person'),
          onTap: other == null || other.deleted ? null : () => openPerson(context, other.id),
          child: Row(
          children: [
            if (other != null) ...[
              Avatar(name: name, url: other.deleted ? null : other.avatarUrl, size: 36),
              const SizedBox(width: RevoSpace.s3),
            ],
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  UserText(name, style: theme.textTheme.titleMedium, overflow: TextOverflow.ellipsis, maxLines: 1),
                  if (listingTitle != null)
                    UserText(listingTitle,
                        style: theme.textTheme.bodySmall?.copyWith(color: c.muted), overflow: TextOverflow.ellipsis, maxLines: 1),
                ],
              ),
            ),
          ],
        ),
        ),
      ),
      body: Column(
        children: [
          Expanded(child: body),
          if (!notFound) _footer(context, thread),
        ],
      ),
    );
  }

  static final _noMessage = ThreadMessage(id: '', mine: false, body: '', createdAt: DateTime.utc(1970));

  Widget _footer(BuildContext context, ThreadSnapshot? thread) {
    final l = context.l;
    if (_unavailable) return _Notice(key: const Key('thread.unavailable'), text: l.mobileChatUnavailable);
    if (thread == null) return const SizedBox.shrink();
    if (thread.status == 'declined') return _Notice(key: const Key('thread.closed'), text: l.chatClosed);
    if (thread.needsAnswer) {
      final name = personName(l, thread.other);
      return _Notice(
        key: const Key('thread.request'),
        title: l.chatRequestTitle,
        text: l.chatRequestText(name),
        actions: [
          OutlinedButton(
            key: const Key('thread.decline'),
            onPressed: _answering ? null : () => _answer(accept: false),
            child: Text(l.chatDecline),
          ),
          FilledButton(
            key: const Key('thread.accept'),
            onPressed: _answering ? null : () => _answer(accept: true),
            child: Text(l.chatAccept),
          ),
        ],
      );
    }
    return _composer(context);
  }

  Widget _composer(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final sendError = _sendError;
    return Container(
      decoration: BoxDecoration(color: c.bar, border: Border(top: BorderSide(color: c.line))),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(RevoSpace.s2, RevoSpace.s2, RevoSpace.s2, RevoSpace.s2),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (_photos.isNotEmpty)
                SizedBox(
                  height: 72,
                  child: ListView(
                    scrollDirection: Axis.horizontal,
                    children: [
                      for (var i = 0; i < _photos.length; i++)
                        Padding(
                          padding: const EdgeInsetsDirectional.only(end: RevoSpace.s2),
                          child: Stack(
                            children: [
                              ClipRRect(
                                borderRadius: BorderRadius.circular(RevoRadius.m),
                                child: Image.memory(
                                  _photos[i].bytes,
                                  width: 72,
                                  height: 72,
                                  fit: BoxFit.cover,
                                  errorBuilder: (_, __, ___) => SizedBox.square(
                                    dimension: 72,
                                    child: ColoredBox(color: c.paperHigh, child: Icon(Icons.photo_outlined, color: c.muted)),
                                  ),
                                ),
                              ),
                              PositionedDirectional(
                                top: 0,
                                end: 0,
                                child: IconButton(
                                  visualDensity: VisualDensity.compact,
                                  tooltip: l.mobileRemovePhoto,
                                  onPressed: () => setState(() => _photos = [..._photos]..removeAt(i)),
                                  icon: Icon(Icons.cancel, color: c.onPhoto),
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                ),
              if (_photos.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: RevoSpace.s1),
                  child: Text(l.chatPhotosReady('${_photos.length}'), style: Theme.of(context).textTheme.bodySmall),
                ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  if (_source.canSendPhotos)
                    IconButton(
                      key: const Key('thread.photos'),
                      tooltip: l.chatAddPhotos,
                      onPressed: _sending || _photos.length >= maxChatPhotos ? null : _pickPhotos,
                      icon: Icon(Icons.photo_library_outlined, color: c.inkSoft),
                    ),
                  Expanded(
                    child: TextField(
                      key: const Key('thread.text'),
                      controller: _text,
                      minLines: 1,
                      maxLines: 5,
                      textCapitalization: TextCapitalization.sentences,
                      decoration: InputDecoration(
                        hintText: l.inboxWrite,
                        errorText: sendError == null ? null : messageFor(l, sendError),
                        errorMaxLines: 3,
                      ),
                    ),
                  ),
                  IconButton(
                    key: const Key('thread.send'),
                    tooltip: l.marketSend,
                    onPressed: _sending ? null : _send,
                    icon: Icon(Icons.send_rounded, color: c.signal),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A line under the messages instead of the reply box: not available, closed, or a request.
class _Notice extends StatelessWidget {
  const _Notice({super.key, required this.text, this.title, this.actions = const []});

  final String text;
  final String? title;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    final theme = Theme.of(context);
    return Container(
      width: double.infinity,
      decoration: BoxDecoration(color: c.bar, border: Border(top: BorderSide(color: c.line))),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.all(RevoSpace.s4),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (title != null) Text(title!, style: theme.textTheme.titleMedium),
              if (title != null) const SizedBox(height: RevoSpace.s1),
              Text(text, textAlign: TextAlign.center, style: theme.textTheme.bodyMedium?.copyWith(color: c.inkSoft)),
              if (actions.isNotEmpty) ...[
                const SizedBox(height: RevoSpace.s3),
                Row(
                  children: [
                    for (var i = 0; i < actions.length; i++) ...[
                      if (i > 0) const SizedBox(width: RevoSpace.s3),
                      Expanded(child: actions[i]),
                    ],
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
