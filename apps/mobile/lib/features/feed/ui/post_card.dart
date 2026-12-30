import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import 'post_menu.dart';
import '../../people/ui/open_person.dart';

import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';

/// One post, like PostCard on the website: author, words, car, photos, like and comments.
class PostCard extends StatelessWidget {
  const PostCard({
    super.key,
    required this.post,
    required this.onLike,
    this.onOpen,
    this.liking = false,
    this.onSave,
    this.saving = false,
    this.onDelete,
    this.onEdited,
  });

  final Post post;
  final VoidCallback onLike;
  final VoidCallback? onOpen;
  final bool liking;

  /// The bookmark (feeds pass it; the list keeps the saved state).
  final VoidCallback? onSave;
  final bool saving;

  /// Delete from the long-press menu (only shown when the server says canDelete).
  final Future<void> Function()? onDelete;

  /// After "Edit post" in the long-press menu saved new words.
  final ValueChanged<Post>? onEdited;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final services = AppScope.of(context);
    final car = post.car;
    final body = post.body;
    final carPhoto = car?.photoUrl;
    // Like the website: no photos of its own, then the car's garage photo.
    final photos = post.photoUrls.isNotEmpty ? post.photoUrls : [if (carPhoto != null) carPhoto];
    return RevoCard(
      child: InkWell(
        key: Key('post.${post.id}'),
        onTap: onOpen,
        onLongPress: () => showPostMenu(context, post, onDelete: onDelete, onEdited: onEdited),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(RevoSpace.s4, RevoSpace.s4, RevoSpace.s4, 0),
              child: Row(
                children: [
                  // The author's picture and name open their profile (like the website's links).
                  InkWell(
                    key: Key('author.${post.id}'),
                    onTap: () => openPerson(context, post.author.id),
                    customBorder: const CircleBorder(),
                    child: Avatar(name: post.author.name, url: post.author.avatarUrl),
                  ),
                  const SizedBox(width: RevoSpace.s3),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        GestureDetector(
                          onTap: () => openPerson(context, post.author.id),
                          child: UserText(post.author.name,
                              style: theme.textTheme.titleSmall, overflow: TextOverflow.ellipsis),
                        ),
                        Text(
                          [
                            timeAgo(l, post.createdAt, services.now()),
                            if (post.editedAt != null) l.postsEdited,
                          ].join(' · '),
                          style: theme.textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                  if (post.question) _QuestionBadge(post: post),
                ],
              ),
            ),
            if (post.kind == 'car_added')
              Padding(
                padding: const EdgeInsets.fromLTRB(RevoSpace.s4, RevoSpace.s3, RevoSpace.s4, 0),
                child: Text(l.postsCarAdded, style: theme.textTheme.bodyMedium),
              ),
            if (body != null && body.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(RevoSpace.s4, RevoSpace.s3, RevoSpace.s4, 0),
                child: UserText(body, style: theme.textTheme.bodyLarge),
              ),
            if (car != null)
              Padding(
                padding: const EdgeInsets.fromLTRB(RevoSpace.s4, RevoSpace.s3, RevoSpace.s4, 0),
                child: Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s3, vertical: RevoSpace.s2),
                    decoration: BoxDecoration(
                      color: c.paper,
                      border: Border.all(color: c.line),
                      borderRadius: BorderRadius.circular(RevoRadius.pill),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.directions_car_outlined, size: RevoText.l, color: c.ink),
                        const SizedBox(width: RevoSpace.s2),
                        Flexible(child: UserText(car.title, style: theme.textTheme.labelMedium)),
                      ],
                    ),
                  ),
                ),
              ),
            if (photos.isNotEmpty) ...[
              const SizedBox(height: RevoSpace.s3),
              _Photos(urls: photos.map(services.client.resolve).toList()),
            ] else
              const SizedBox(height: RevoSpace.s2),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s2),
              child: Row(
                children: [
                  IconButton(
                    key: Key('like.${post.id}'),
                    tooltip: post.likedByMe ? l.postsUnlike : l.postsLike,
                    onPressed: liking
                        ? null
                        : () {
                            HapticFeedback.lightImpact();
                            onLike();
                          },
                    icon: Icon(
                      post.likedByMe ? Icons.favorite : Icons.favorite_border,
                      color: post.likedByMe ? c.signal : c.ink,
                    ),
                  ),
                  Text('${post.likeCount}', style: theme.textTheme.labelMedium),
                  const SizedBox(width: RevoSpace.s3),
                  IconButton(
                    tooltip: l.postsComments,
                    onPressed: onOpen,
                    icon: const Icon(Icons.chat_bubble_outline),
                  ),
                  Text('${post.commentCount}', style: theme.textTheme.labelMedium),
                  IconButton(
                    key: Key('share.${post.id}'),
                    tooltip: l.shareTitle,
                    onPressed: () => showShareSheet(context, post),
                    icon: const Icon(Icons.send_outlined),
                  ),
                  const Spacer(),
                  if (onSave != null)
                    IconButton(
                      key: Key('save.${post.id}'),
                      tooltip: post.savedByMe ? l.savedUnsave : l.savedSave,
                      isSelected: post.savedByMe,
                      onPressed: saving
                          ? null
                          : () {
                              HapticFeedback.selectionClick();
                              onSave!();
                            },
                      icon: Icon(post.savedByMe ? Icons.bookmark : Icons.bookmark_border,
                          color: post.savedByMe ? c.signal : c.ink),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// "Question · topic" or "Answered · topic", like the website's badge.
class _QuestionBadge extends StatelessWidget {
  const _QuestionBadge({required this.post});

  final Post post;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final topic = post.topic;
    final text = [post.answered ? l.askAnswered : l.askQuestion, if (topic != null && topic.isNotEmpty) topic].join(' · ');
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s2, vertical: RevoSpace.s1),
      decoration: BoxDecoration(
        color: post.answered ? c.success : c.tint,
        borderRadius: BorderRadius.circular(RevoRadius.pill),
      ),
      child: Text(
        text,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(color: post.answered ? c.onSuccess : c.ink),
      ),
    );
  }
}

class _Photos extends StatefulWidget {
  const _Photos({required this.urls});

  final List<String> urls;

  @override
  State<_Photos> createState() => _PhotosState();
}

class _PhotosState extends State<_Photos> {
  int _index = 0;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    return AspectRatio(
      aspectRatio: 4 / 3,
      child: ColoredBox(
        color: c.photoBg,
        child: Stack(
          children: [
            PageView.builder(
              itemCount: widget.urls.length,
              onPageChanged: (index) => setState(() => _index = index),
              itemBuilder: (context, index) => Image.network(
                widget.urls[index],
                fit: BoxFit.cover,
                errorBuilder: (_, __, ___) => Icon(Icons.broken_image_outlined, color: c.onPhoto),
              ),
            ),
            if (widget.urls.length > 1)
              PositionedDirectional(
                top: RevoSpace.s3,
                end: RevoSpace.s3,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s2, vertical: RevoSpace.s1),
                  decoration: BoxDecoration(
                    color: c.photoChip,
                    borderRadius: BorderRadius.circular(RevoRadius.pill),
                  ),
                  child: Text(
                    '${_index + 1} / ${widget.urls.length}',
                    textDirection: TextDirection.ltr,
                    style: TextStyle(color: c.onPhoto, fontWeight: FontWeight.w700, fontSize: RevoText.s),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
