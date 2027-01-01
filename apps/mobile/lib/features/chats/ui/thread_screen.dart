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
import '../data/reactions.dart';
import '../data/thread_source.dart';
import '../data/voice_peaks.dart';
import '../data/voice_recorder.dart';
import 'gif_picker.dart';
import 'message_actions.dart';
import 'inbox_screen.dart';
import 'message_bubble.dart';

/// A conversation: a chat (text, photos, voice notes, shared listings) or a Market conversation
/// about one listing. Same screen for both, like the website's Inbox.
class ThreadScreen extends StatefulWidget {
  const ThreadScreen.chat({super.key, required String this.chatId, this.initialOther, this.recorder})
      : conversationId = null,
        listingTitle = null;

  const ThreadScreen.market({super.key, required String this.conversationId, this.initialOther, this.listingTitle})
      : chatId = null,
        recorder = null;

  /// The microphone (tests give a fake one). Default: the phone's.
  final VoiceRecorderFactory? recorder;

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
  final _scroll = ScrollController();

  // Older pages (scrolling up): the cursor of the oldest page loaded.
  String? _cursor;
  bool _pagedOlder = false;
  bool _loadingOlder = false;

  // Voice notes.
  VoiceRecorder? _recorder;
  bool _recording = false;
  bool _micDenied = false;
  int _recordSeconds = 0;
  Timer? _tick;
  Timer? _autoStop;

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
    _scroll.addListener(_maybeOlder);
    _text.addListener(_onText);
    _load();
  }

  @override
  void dispose() {
    unawaited(_live?.cancel());
    _stopTimers();
    final recorder = _recorder;
    if (recorder != null) unawaited((_recording ? recorder.cancel() : Future<void>.value()).whenComplete(recorder.dispose));
    _text.dispose();
    _scroll.dispose();
    super.dispose();
  }

  bool _hadText = false;

  void _onText() {
    final has = _text.text.trim().isNotEmpty;
    if (has != _hadText) setState(() => _hadText = has);
  }

  /// Near the top (the list is reversed): load the page before.
  void _maybeOlder() {
    if (!_scroll.hasClients || _cursor == null || _loadingOlder) return;
    final position = _scroll.position;
    if (position.pixels >= position.maxScrollExtent - 300) unawaited(_loadOlder());
  }

  Future<void> _loadOlder() async {
    final cursor = _cursor;
    if (cursor == null || _loadingOlder) return;
    setState(() => _loadingOlder = true);
    try {
      final page = await _source.older(cursor);
      if (!mounted) return;
      // Added at the top of a reversed list: what is on screen does not move.
      setState(() {
        _pagedOlder = true;
        _cursor = page.nextCursor;
        _messages = mergeMessages(_messages, page.messages);
      });
    } on Object {
      // Scrolling up again tries again.
    } finally {
      if (mounted) setState(() => _loadingOlder = false);
    }
    _checkFilled();
  }

  /// A short first page may not fill the screen: then there is nothing to scroll, so load on.
  void _checkFilled() => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _maybeOlder();
      });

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
      // Older pages were loaded: load them again too, so an unsend or a reaction on an older
      // message shows (the live signal only says "this chat changed").
      var fetched = thread.messages;
      var cursor = thread.nextCursor;
      if (_pagedOlder) {
        final oldestLoaded = _oldest(_messages.where((m) => !m.pending));
        var pages = 0;
        while (cursor != null && oldestLoaded != null && pages < 20) {
          final oldestFetched = _oldest(fetched);
          if (oldestFetched != null && !oldestFetched.isAfter(oldestLoaded)) break;
          final older = await _source.older(cursor);
          fetched = [...older.messages, ...fetched];
          cursor = older.nextCursor;
          pages++;
        }
      }
      if (!mounted) return;
      setState(() {
        _thread = thread;
        _messages = applyNewestPage(_messages, fetched, reachedStart: cursor == null);
        _cursor = cursor;
      });
      _checkFilled();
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

  static DateTime? _oldest(Iterable<ThreadMessage> messages) =>
      messages.fold<DateTime?>(null, (a, m) => a == null || m.createdAt.isBefore(a) ? m.createdAt : a);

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
    await _sendWith(text: text, call: () => _source.send(text, photos), onSent: () {
      _text.clear();
      _photos = const [];
    });
  }

  /// Shows [media] at once as "on its way", sends with [call], then puts the server's copy in.
  Future<void> _sendWith({
    String text = '',
    List<ChatMedia> media = const [],
    required Future<ThreadMessage> Function() call,
    VoidCallback? onSent,
  }) async {
    if (_sending) return;
    final pending = ThreadMessage(
      id: 'pending-${_pendingIds++}',
      mine: true,
      body: text,
      media: media,
      createdAt: AppScope.of(context).now().toUtc(),
      pending: true,
    );
    setState(() {
      _sending = true;
      _sendError = null;
      _messages = mergeMessages(_messages, [pending]);
    });
    try {
      final message = await call();
      if (!mounted) return;
      setState(() {
        onSent?.call();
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

  ChatThreadSource? get _chat => _source is ChatThreadSource ? _source as ChatThreadSource : null;

  Future<void> _pickGif() async {
    final chat = _chat;
    if (chat == null) return;
    final gif = await showGifPicker(context);
    if (gif == null || !mounted) return;
    await _sendWith(
      media: [ChatMedia(kind: 'gif', url: gif.url, width: gif.width, height: gif.height)],
      call: () => chat.sendGif(gif.id),
    );
  }

  void _stopTimers() {
    _tick?.cancel();
    _autoStop?.cancel();
  }

  /// Tap the microphone: the permission is asked only now (the first time).
  Future<void> _startRecording() async {
    if (_chat == null || _recording || _sending) return;
    final recorder = _recorder ??= (widget.recorder ?? MicVoiceRecorder.new)();
    setState(() {
      _micDenied = false;
      _sendError = null;
    });
    var allowed = false;
    try {
      allowed = await recorder.askPermission();
      if (allowed) await recorder.start();
    } on Object {
      allowed = false;
    }
    if (!mounted) return;
    if (!allowed) {
      setState(() => _micDenied = true);
      return;
    }
    setState(() {
      _recording = true;
      _recordSeconds = 0;
    });
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() => _recordSeconds++);
    });
    // Up to 2 minutes, then it stops and sends by itself (like the website).
    _autoStop = Timer(const Duration(milliseconds: maxVoiceMs), () => unawaited(_stopRecording()));
  }

  /// Stop: the note is sent.
  Future<void> _stopRecording() async {
    final chat = _chat;
    final recorder = _recorder;
    if (!_recording || chat == null || recorder == null) return;
    _stopTimers();
    setState(() => _recording = false);
    RecordedVoice? voice;
    try {
      voice = await recorder.stop();
    } on Object {
      voice = null;
    }
    // Shorter than half a second: a slip of the finger, nothing is sent.
    if (voice == null || voice.ms <= 500 || !mounted) return;
    final out = OutgoingVoice(voice.bytes, voice.ms.clamp(1, maxVoiceMs), voicePeaks(voice.levels));
    await _sendWith(
      media: [ChatMedia(kind: 'voice', url: '', ms: out.ms, peaks: out.peaks)],
      call: () => chat.sendVoice(out),
    );
  }

  /// Cancel: the recording is thrown away.
  Future<void> _cancelRecording() async {
    _stopTimers();
    setState(() => _recording = false);
    try {
      await _recorder?.cancel();
    } on Object {
      // Nothing to keep anyway.
    }
  }

  /// Long-press a message: react, copy, unsend (chats only, like the website).
  Future<void> _onActions(ThreadMessage message) async {
    final action = await showMessageActions(context, message);
    if (!mounted) return;
    switch (action) {
      case ReactAction(:final emoji):
        await _react(message, emoji);
      case UnsendAction():
        await _unsend(message);
      case null:
        break;
    }
  }

  Future<void> _react(ThreadMessage message, String? emoji) async {
    final chat = _chat;
    final other = _thread?.other;
    if (chat == null || other == null) return;
    setState(() => _messages = [
          for (final m in _messages) m.id == message.id ? applyMyReaction(m, other.id, emoji) : m,
        ]);
    try {
      await chat.react(message.id, emoji);
    } on Object catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorText(context.l, error))));
    }
    // The server's copy wins (as the website's onSettled).
    if (mounted) await _load();
  }

  Future<void> _unsend(ThreadMessage message) async {
    final chat = _chat;
    if (chat == null) return;
    final before = _messages;
    setState(() => _messages = _messages.where((m) => m.id != message.id).toList());
    try {
      await chat.unsend(message.id);
    } on Object catch (error) {
      // Any failure (refused, offline, timeout): the message comes back.
      if (!mounted) return;
      setState(() => _messages = before);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorText(context.l, error))));
    }
    if (!mounted) return;
    unawaited(AppScope.of(context).inbox.load());
    await _load();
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
      final olderRow = _loadingOlder ? 1 : 0;
      final canAct = _chat != null && !_unavailable;
      body = RefreshIndicator.adaptive(
        onRefresh: _load,
        child: ListView.builder(
          key: const Key('thread.list'),
          controller: _scroll,
          reverse: true,
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(RevoSpace.s4),
          itemCount: entries.length + olderRow + (listingId != null ? 1 : 0),
          itemBuilder: (context, index) {
            if (olderRow == 1 && index == entries.length) {
              return const Padding(
                key: Key('thread.older'),
                padding: EdgeInsets.all(RevoSpace.s3),
                child: Center(child: SizedBox.square(dimension: RevoSpace.s6, child: CircularProgressIndicator(strokeWidth: 2))),
              );
            }
            if (index >= entries.length) {
              // At the top (the list is reversed): the listing this conversation is about.
              return Padding(
                padding: const EdgeInsets.only(bottom: RevoSpace.s3),
                child: SharedListingCard(listingId: listingId!, fallbackTitle: listingTitle),
              );
            }
            final entry = entries[index];
            return switch (entry) {
              DayEntry(:final day) => DaySeparator(day: day),
              MessageEntry(:final message) => MessageBubble(
                  message: message,
                  seen: message.id == seenId,
                  onActions: canAct && !message.pending ? () => _onActions(message) : null,
                ),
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
              if (_micDenied)
                Padding(
                  key: const Key('thread.micDenied'),
                  padding: const EdgeInsets.symmetric(vertical: RevoSpace.s1),
                  child: Text(l.chatMicDenied, style: Theme.of(context).textTheme.bodySmall?.copyWith(color: c.inkSoft)),
                ),
              if (_recording)
                _RecordingBar(
                  seconds: _recordSeconds,
                  onCancel: _cancelRecording,
                  onStop: _stopRecording,
                )
              else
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
                  if (_chat != null)
                    IconButton(
                      key: const Key('thread.gif'),
                      tooltip: l.xsGifs,
                      onPressed: _sending ? null : _pickGif,
                      icon: Icon(Icons.gif_box_outlined, color: c.inkSoft),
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
                  // Nothing typed in a chat: the microphone (like the website's message bar).
                  if (_chat != null && !_hadText && _photos.isEmpty)
                    IconButton(
                      key: const Key('thread.record'),
                      tooltip: l.chatRecord,
                      onPressed: _sending ? null : _startRecording,
                      icon: Icon(Icons.mic_none_rounded, color: c.signal),
                    )
                  else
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

/// While recording: cancel (throw it away), the time, and stop (send).
class _RecordingBar extends StatelessWidget {
  const _RecordingBar({required this.seconds, required this.onCancel, required this.onStop});

  final int seconds;
  final VoidCallback onCancel;
  final VoidCallback onStop;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final clock = '${seconds ~/ 60}:${(seconds % 60).toString().padLeft(2, '0')}';
    return Row(
      key: const Key('thread.recording'),
      children: [
        IconButton(
          key: const Key('thread.cancelRecording'),
          tooltip: l.mobileCancelRecording,
          onPressed: onCancel,
          icon: Icon(Icons.delete_outline_rounded, color: c.danger),
        ),
        Icon(Icons.fiber_manual_record, size: RevoSpace.s4, color: c.danger),
        const SizedBox(width: RevoSpace.s2),
        Text(clock, textDirection: TextDirection.ltr, style: theme.textTheme.titleSmall),
        const SizedBox(width: RevoSpace.s3),
        Expanded(
          child: Text(l.chatRecording,
              maxLines: 1, overflow: TextOverflow.ellipsis, style: theme.textTheme.bodyMedium?.copyWith(color: c.inkSoft)),
        ),
        IconButton.filled(
          key: const Key('thread.stop'),
          tooltip: l.chatStop,
          onPressed: onStop,
          icon: const Icon(Icons.stop_rounded),
        ),
      ],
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
