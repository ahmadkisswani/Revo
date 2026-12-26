import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';

/// One post, like PostCard on the website: author, words, car, photos, like and comments.
class PostCard extends StatelessWidget {
  const PostCard({super.key, required this.post, required this.onLike, this.onOpen, this.liking = false});

  final Post post;
  final VoidCallback onLike;
  final VoidCallback? onOpen;
  final bool liking;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final services = AppScope.of(context);
    final car = post.car;
    final body = post.body;
    return RevoCard(
      child: InkWell(
        onTap: onOpen,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(RevoSpace.s4, RevoSpace.s4, RevoSpace.s4, 0),
              child: Row(
                children: [
                  Avatar(name: post.author.name, url: post.author.avatarUrl),
                  const SizedBox(width: RevoSpace.s3),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        UserText(post.author.name, style: theme.textTheme.titleSmall, overflow: TextOverflow.ellipsis),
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
            if (post.photoUrls.isNotEmpty) ...[
              const SizedBox(height: RevoSpace.s3),
              _Photos(urls: post.photoUrls.map(services.client.resolve).toList()),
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
                ],
              ),
            ),
          ],
        ),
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
