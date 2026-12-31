import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../../api/api_error.dart';
import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../../compose/ui/edit_post_screen.dart';
import '../../feed/ui/post_card.dart';
import '../../people/ui/open_person.dart';

/// [comments] without the ones written by [accountId], replies included.
List<PostComment> dropCommentsBy(List<PostComment> comments, String accountId) => [
      for (final c in comments)
        if (c.author.id != accountId)
          PostComment(
            id: c.id,
            parentId: c.parentId,
            author: c.author,
            body: c.body,
            createdAt: c.createdAt,
            editedAt: c.editedAt,
            replies: dropCommentsBy(c.replies, accountId),
          ),
    ];

/// A post with its comments, and a box to add one.
class PostScreen extends StatefulWidget {
  const PostScreen({super.key, required this.postId, this.initial, this.onChanged, this.onDeleted});

  final String postId;
  final Post? initial;

  /// Tells the list it came from about a new like or comment count.
  final ValueChanged<Post>? onChanged;

  /// Tells the list it came from that the post was deleted.
  final ValueChanged<String>? onDeleted;

  @override
  State<PostScreen> createState() => _PostScreenState();
}

class _PostScreenState extends State<PostScreen> {
  final _text = TextEditingController();
  Post? _post;
  List<PostComment> _comments = const [];
  String? _cursor;
  bool _loading = true;
  Object? _error;
  bool _liking = false;
  bool _saving = false;
  bool _sending = false;
  String? _sendError;
  bool _started = false;
  StreamSubscription<String>? _purge;

  @override
  void initState() {
    super.initState();
    _post = widget.initial;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_started) {
      _started = true;
      // Someone I just blocked: their comments (and replies) leave this thread at once.
      _purge = AppScope.of(context).feed.purged.listen((id) {
        if (mounted) setState(() => _comments = dropCommentsBy(_comments, id));
      });
      _load();
    }
  }

  @override
  void dispose() {
    unawaited(_purge?.cancel());
    _text.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final repo = AppScope.of(context).posts;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([repo.post(widget.postId), repo.comments(widget.postId)]);
      final page = results[1] as ResultPage<PostComment>;
      if (!mounted) return;
      setState(() {
        _post = results[0] as Post;
        _comments = page.items;
        _cursor = page.nextCursor;
      });
    } on Object catch (error) {
      if (mounted) setState(() => _error = error);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _more() async {
    final cursor = _cursor;
    if (cursor == null || _loading) return;
    setState(() => _loading = true);
    try {
      final page = await AppScope.of(context).posts.comments(widget.postId, cursor: cursor);
      if (!mounted) return;
      setState(() {
        _comments = [..._comments, ...page.items];
        _cursor = page.nextCursor;
      });
    } on Object catch (error) {
      if (mounted) setState(() => _error = error);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _update(Post post) {
    setState(() => _post = post);
    widget.onChanged?.call(post);
  }

  Future<void> _like() async {
    final post = _post;
    if (post == null) return;
    setState(() => _liking = true);
    try {
      final state = await AppScope.of(context).feed.setLike(post.id, liked: !post.likedByMe);
      _update(post.withLike(state));
    } on Object catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorText(context.l, error))));
      }
    } finally {
      if (mounted) setState(() => _liking = false);
    }
  }

  /// The bookmark, like on the feed: shows what the server says.
  Future<void> _save() async {
    final post = _post;
    if (post == null) return;
    setState(() => _saving = true);
    try {
      final saved = await AppScope.of(context).feed.setSaved(post.id, saved: !post.savedByMe);
      _update(post.withSaved(saved));
    } on Object catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorText(context.l, error))));
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  /// Delete from the long-press menu (the menu asked "tap again" first).
  Future<void> _deleteNow(Post post) async {
    await AppScope.of(context).compose.delete(post.id);
    if (!mounted) return;
    widget.onDeleted?.call(post.id);
    await Navigator.of(context).maybePop();
  }

  Future<void> _edit(Post post) async {
    final edited = await Navigator.of(context).push<Post>(
      MaterialPageRoute(builder: (_) => EditPostScreen(post: post)),
    );
    if (edited != null && mounted) _update(edited);
  }

  /// Asks first, like the website ("Delete this post? This can't be undone.").
  Future<void> _delete(Post post) async {
    final l = context.l;
    final sure = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        content: Text(l.postsDeleteSure),
        actions: [
          TextButton(onPressed: () => Navigator.of(context).pop(false), child: Text(l.appCancel)),
          TextButton(
            key: const Key('post.deleteConfirm'),
            onPressed: () => Navigator.of(context).pop(true),
            style: TextButton.styleFrom(foregroundColor: context.revo.danger),
            child: Text(l.postsDelete),
          ),
        ],
      ),
    );
    if (sure != true || !mounted) return;
    try {
      await AppScope.of(context).compose.delete(post.id);
      if (!mounted) return;
      widget.onDeleted?.call(post.id);
      await Navigator.of(context).maybePop();
    } on Object catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorText(context.l, error))));
      }
    }
  }

  Future<void> _send() async {
    setState(() {
      _sending = true;
      _sendError = null;
    });
    try {
      final comment = await AppScope.of(context).posts.addComment(widget.postId, _text.text);
      if (!mounted) return;
      _text.clear();
      setState(() => _comments = [..._comments, comment]);
      final post = _post;
      if (post != null) _update(post.withCommentCount(post.commentCount + 1));
    } on ApiException catch (error) {
      final errors = formErrorsFrom(error);
      if (mounted) setState(() => _sendError = errors.form ?? errors.fields.values.firstOrNull ?? 'generic');
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final theme = Theme.of(context);
    final post = _post;
    final error = _error;
    final notFound = error is ApiException && error.code == 'not_found';

    Widget body;
    if (post == null && _loading) {
      body = const Center(child: CircularProgressIndicator());
    } else if (post == null || notFound) {
      body = notFound
          ? EmptyView(title: l.postsNotFound)
          : ErrorView(message: errorText(l, error ?? const ApiException(status: 0, code: 'internal')), onRetry: _load);
    } else {
      final rows = <Widget>[
        PostCard(
          post: post,
          onLike: _like,
          liking: _liking,
          onSave: _save,
          saving: _saving,
          onDelete: () => _deleteNow(post),
          onEdited: _update,
        ),
        const SizedBox(height: RevoSpace.s5),
        Text(l.postsComments, style: theme.textTheme.titleLarge),
        const SizedBox(height: RevoSpace.s3),
        if (_comments.isEmpty && !_loading)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: RevoSpace.s4),
            child: Text(l.postsNoComments, style: theme.textTheme.bodyMedium),
          ),
        for (final comment in _comments) _CommentTile(comment: comment),
        if (_cursor != null)
          TextButton(onPressed: _loading ? null : _more, child: Text(l.appLoading)),
      ];
      body = RefreshIndicator.adaptive(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(RevoSpace.s4),
          children: rows,
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(
        title: Text(l.mobilePost),
        centerTitle: true,
        actions: [
          // The server says what I may do (canEdit, canDelete).
          if (post != null && (post.canEdit || post.canDelete))
            PopupMenuButton<String>(
              key: const Key('post.more'),
              tooltip: l.profileMore,
              onSelected: (choice) => choice == 'edit' ? _edit(post) : _delete(post),
              itemBuilder: (context) => [
                if (post.canEdit) PopupMenuItem(value: 'edit', child: Text(l.mobileEditPost)),
                if (post.canDelete)
                  PopupMenuItem(
                    value: 'delete',
                    child: Text(l.postsDelete, style: TextStyle(color: context.revo.danger)),
                  ),
              ],
            ),
        ],
      ),
      body: Column(
        children: [
          Expanded(child: body),
          if (post != null && !notFound) _composer(context),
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
                  key: const Key('comment.text'),
                  controller: _text,
                  minLines: 1,
                  maxLines: 4,
                  textInputAction: TextInputAction.newline,
                  decoration: InputDecoration(
                    hintText: l.postsWriteComment,
                    errorText: sendError == null ? null : messageFor(l, sendError),
                  ),
                ),
              ),
              IconButton(
                key: const Key('comment.send'),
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

class _CommentTile extends StatelessWidget {
  const _CommentTile({required this.comment, this.reply = false});

  final PostComment comment;
  final bool reply;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final now = AppScope.of(context).now();
    return Padding(
      padding: EdgeInsetsDirectional.only(start: reply ? RevoSpace.s7 : 0, bottom: RevoSpace.s3),
      child: Column(
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              InkWell(
                key: Key('commentAuthor.${comment.id}'),
                customBorder: const CircleBorder(),
                onTap: () => openPerson(context, comment.author.id),
                child: Avatar(name: comment.author.name, url: comment.author.avatarUrl, size: reply ? 28 : 36),
              ),
              const SizedBox(width: RevoSpace.s3),
              Expanded(
                child: Container(
                  padding: const EdgeInsets.all(RevoSpace.s3),
                  decoration: BoxDecoration(
                    color: c.paperRaised,
                    border: Border.all(color: c.line),
                    borderRadius: BorderRadius.circular(RevoRadius.l),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: GestureDetector(
                              onTap: () => openPerson(context, comment.author.id),
                              child: UserText(comment.author.name,
                                  style: theme.textTheme.titleSmall, overflow: TextOverflow.ellipsis),
                            ),
                          ),
                          Text(timeAgo(l, comment.createdAt, now), style: theme.textTheme.bodySmall),
                        ],
                      ),
                      const SizedBox(height: RevoSpace.s1),
                      UserText(comment.body, style: theme.textTheme.bodyLarge),
                    ],
                  ),
                ),
              ),
            ],
          ),
          if (comment.replies.isNotEmpty) const SizedBox(height: RevoSpace.s3),
          for (final r in comment.replies) _CommentTile(comment: r, reply: true),
        ],
      ),
    );
  }
}
