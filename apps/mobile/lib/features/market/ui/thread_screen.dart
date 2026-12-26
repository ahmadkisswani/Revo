import 'package:material_ui/material_ui.dart';

import '../../../api/api_error.dart';
import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';

/// A simple conversation with a buyer or seller about one listing: the messages and a reply box.
class ThreadScreen extends StatefulWidget {
  const ThreadScreen({super.key, required this.conversationId, this.initial});

  final String conversationId;
  final Conversation? initial;

  @override
  State<ThreadScreen> createState() => _ThreadScreenState();
}

class _ThreadScreenState extends State<ThreadScreen> {
  late Conversation? _conversation = widget.initial;
  List<ChatMessage> _messages = const [];
  Object? _error;
  bool _loading = false;
  bool _started = false;
  bool _sending = false;
  String? _sendError;
  final _text = TextEditingController();

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _load();
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final market = AppScope.of(context).market;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final thread = await market.thread(widget.conversationId);
      if (!mounted) return;
      setState(() {
        _conversation = thread.conversation;
        _messages = thread.messages;
      });
    } on Object catch (error) {
      if (mounted) setState(() => _error = error);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _send() async {
    if (_text.text.trim().isEmpty) return;
    setState(() {
      _sending = true;
      _sendError = null;
    });
    try {
      final message = await AppScope.of(context).market.reply(widget.conversationId, _text.text);
      if (!mounted) return;
      _text.clear();
      setState(() => _messages = [..._messages, message]);
    } on ApiException catch (error) {
      final errors = formErrorsFrom(error);
      if (mounted) setState(() => _sendError = errors.form ?? errors.fields.values.first);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final conversation = _conversation;
    final error = _error;
    final notFound = error is ApiException && error.status == 404;

    Widget body;
    if (notFound) {
      body = EmptyView(title: l.marketNotFound, icon: Icons.chat_bubble_outline);
    } else if (_messages.isEmpty && _loading) {
      body = const Center(child: CircularProgressIndicator());
    } else if (_messages.isEmpty && error != null) {
      body = ErrorView(message: errorText(l, error), onRetry: _load);
    } else {
      body = RefreshIndicator.adaptive(
        onRefresh: _load,
        child: ListView.builder(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(RevoSpace.s4),
          itemCount: _messages.length,
          itemBuilder: (context, index) => _Bubble(message: _messages[index]),
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(
        title: conversation == null
            ? Text(l.inboxTitle)
            : Row(
                children: [
                  Avatar(name: conversation.other.name, url: conversation.other.avatarUrl, size: 36),
                  const SizedBox(width: RevoSpace.s3),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        UserText(conversation.other.name, style: theme.textTheme.titleMedium, overflow: TextOverflow.ellipsis),
                        UserText(conversation.listingTitle,
                            style: theme.textTheme.bodySmall?.copyWith(color: c.muted), overflow: TextOverflow.ellipsis),
                      ],
                    ),
                  ),
                ],
              ),
      ),
      body: Column(
        children: [
          Expanded(child: body),
          if (!notFound) _composer(context),
        ],
      ),
    );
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
          padding: const EdgeInsets.fromLTRB(RevoSpace.s4, RevoSpace.s2, RevoSpace.s2, RevoSpace.s2),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: TextField(
                  key: const Key('thread.text'),
                  controller: _text,
                  minLines: 1,
                  maxLines: 4,
                  decoration: InputDecoration(
                    hintText: l.inboxWrite,
                    errorText: sendError == null ? null : messageFor(l, sendError),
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
        ),
      ),
    );
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble({required this.message});

  final ChatMessage message;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    final theme = Theme.of(context);
    final mine = message.fromMe;
    final time = timeAgo(context.l, message.createdAt, AppScope.of(context).now());
    return Align(
      alignment: mine ? AlignmentDirectional.centerEnd : AlignmentDirectional.centerStart,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.78),
        child: Container(
          margin: const EdgeInsets.only(bottom: RevoSpace.s2),
          padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s3, vertical: RevoSpace.s2),
          decoration: BoxDecoration(
            color: mine ? c.signal : c.paperRaised,
            border: mine ? null : Border.all(color: c.line),
            borderRadius: BorderRadius.circular(RevoRadius.l),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              UserText(message.body, style: theme.textTheme.bodyLarge?.copyWith(color: mine ? c.onSignal : c.ink)),
              const SizedBox(height: RevoSpace.s1 / 2),
              Text(time, style: theme.textTheme.bodySmall?.copyWith(color: mine ? c.onSignal : c.muted)),
            ],
          ),
        ),
      ),
    );
  }
}
