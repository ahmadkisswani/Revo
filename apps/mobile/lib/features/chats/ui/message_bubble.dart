import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import '../../../api/api_error.dart';
import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../../market/ui/listing_card.dart';
import '../../market/ui/listing_format.dart';
import '../../market/ui/listing_screen.dart';
import '../../post/ui/post_screen.dart';
import '../data/chat_models.dart';
import '../data/message_order.dart';
import '../data/reactions.dart';
import 'voice_player.dart';

/// "Today", "Yesterday", or the date, between the days of a thread.
class DaySeparator extends StatelessWidget {
  const DaySeparator({super.key, required this.day});

  final DateTime day;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final ago = daysAgo(day, AppScope.of(context).now());
    final text = ago == 0
        ? l.mobileToday
        : ago == 1
            ? l.chatYesterday
            : ago < 7
                ? DateFormat.EEEE(l.localeName).format(day)
                : DateFormat.yMMMd(l.localeName).format(day);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: RevoSpace.s3),
      child: Center(
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s3, vertical: RevoSpace.s1),
          decoration: BoxDecoration(color: context.revo.paperHigh, borderRadius: BorderRadius.circular(RevoRadius.pill)),
          child: Text(text, style: Theme.of(context).textTheme.labelSmall?.copyWith(color: context.revo.inkSoft)),
        ),
      ),
    );
  }
}

/// One message: mine at the end side (right in English, left in Arabic), theirs at the start.
class MessageBubble extends StatelessWidget {
  const MessageBubble({super.key, required this.message, this.seen = false, this.onActions});

  final ThreadMessage message;

  /// Long-press (or tap on the reactions): react, copy, unsend. Null: no actions (Market).
  final VoidCallback? onActions;

  /// The other person has read up to here (shown under my newest message).
  final bool seen;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final mine = message.mine;
    final ink = mine ? c.onSignal : c.ink;
    final time = DateFormat.jm(l.localeName).format(message.createdAt.toLocal());
    final media = message.media;
    final cards = media.where((m) => m.kind == 'listing' || m.kind == 'post').toList();
    final pictures = media.where((m) => m.kind == 'photo' || m.kind == 'gif').toList();
    final voices = media.where((m) => m.kind == 'voice').toList();
    final width = MediaQuery.sizeOf(context).width * 0.78;

    final bubble = Container(
      padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s3, vertical: RevoSpace.s2),
      decoration: BoxDecoration(
        color: mine ? c.signal : c.paperRaised,
        border: mine ? null : Border.all(color: c.line),
        borderRadius: BorderRadiusDirectional.only(
          topStart: const Radius.circular(RevoRadius.l),
          topEnd: const Radius.circular(RevoRadius.l),
          bottomStart: Radius.circular(mine ? RevoRadius.l : RevoRadius.s),
          bottomEnd: Radius.circular(mine ? RevoRadius.s : RevoRadius.l),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          for (final voice in voices) VoicePlayer(media: voice, color: ink),
          if (message.removed)
            Text(l.chatRemoved, style: theme.textTheme.bodyMedium?.copyWith(color: ink, fontStyle: FontStyle.italic))
          else if (message.body.isNotEmpty)
            UserText(message.body, style: theme.textTheme.bodyLarge?.copyWith(color: ink)),
          const SizedBox(height: RevoSpace.s1 / 2),
          Align(
            alignment: AlignmentDirectional.centerEnd,
            child: Text(time, style: theme.textTheme.bodySmall?.copyWith(color: mine ? c.onSignal : c.muted)),
          ),
        ],
      ),
    );

    final showBubble = message.body.isNotEmpty || voices.isNotEmpty || (pictures.isEmpty && cards.isEmpty);
    return GestureDetector(
      key: Key('msg.${message.id}'),
      behavior: HitTestBehavior.translucent,
      onLongPress: message.pending ? null : onActions,
      child: Opacity(
      opacity: message.pending ? 0.6 : 1,
      child: Align(
        alignment: mine ? AlignmentDirectional.centerEnd : AlignmentDirectional.centerStart,
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: width),
          child: Padding(
            padding: const EdgeInsets.only(bottom: RevoSpace.s2),
            child: Column(
              crossAxisAlignment: mine ? CrossAxisAlignment.end : CrossAxisAlignment.start,
              children: [
                for (final card in cards)
                  Padding(
                    padding: const EdgeInsets.only(bottom: RevoSpace.s1),
                    child: card.kind == 'listing' && card.id != null
                        ? SharedListingCard(listingId: card.id!)
                        : _SharedPost(postId: card.id),
                  ),
                if (pictures.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: RevoSpace.s1),
                    child: Wrap(
                      spacing: RevoSpace.s1,
                      runSpacing: RevoSpace.s1,
                      children: [
                        for (final p in pictures)
                          ChatPicture(media: p, size: pictures.length == 1 ? width * 0.8 : width * 0.39),
                      ],
                    ),
                  ),
                if (showBubble) bubble,
                if (message.reactions.isNotEmpty) _Reactions(message: message, onTap: onActions),
                if (seen)
                  Padding(
                    padding: const EdgeInsets.only(top: RevoSpace.s1 / 2),
                    child: Text(l.chatSeen, style: theme.textTheme.bodySmall?.copyWith(color: c.muted)),
                  ),
              ],
            ),
          ),
        ),
      ),
      ),
    );
  }
}

/// The reactions under a message: each emoji once, and the number when more than one.
class _Reactions extends StatelessWidget {
  const _Reactions({required this.message, this.onTap});

  final ThreadMessage message;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    final summary = reactionSummary(message.reactions);
    return Transform.translate(
      offset: const Offset(0, -RevoSpace.s2),
      child: Semantics(
        button: onTap != null,
        label: '${context.l.msgReactions}: ${summary.emojis}',
        excludeSemantics: true,
        child: InkWell(
          key: Key('msg.reactions.${message.id}'),
          borderRadius: BorderRadius.circular(RevoRadius.pill),
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s2, vertical: RevoSpace.s1 / 2),
            decoration: BoxDecoration(
              color: c.paperHigh,
              border: Border.all(color: c.paper, width: 2),
              borderRadius: BorderRadius.circular(RevoRadius.pill),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(summary.emojis, style: Theme.of(context).textTheme.bodyMedium),
                if (summary.count > 1) ...[
                  const SizedBox(width: RevoSpace.s1),
                  Text('${summary.count}', style: Theme.of(context).textTheme.bodySmall?.copyWith(color: c.inkSoft)),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// A chat photo (private: loaded with the sign-in) or a GIF. Tap to see it big.
class ChatPicture extends StatelessWidget {
  const ChatPicture({super.key, required this.media, required this.size});

  final ChatMedia media;
  final double size;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    final client = AppScope.of(context).client;
    final private = media.url.startsWith('/api/');
    Widget image({BoxFit fit = BoxFit.cover}) => Image.network(
          client.resolve(media.url),
          headers: private ? client.mediaHeaders() : null,
          fit: fit,
          errorBuilder: (_, __, ___) => ColoredBox(
            color: c.paperHigh,
            child: Center(child: Icon(Icons.broken_image_outlined, color: c.muted)),
          ),
        );
    final ratio = (media.width ?? 0) > 0 && (media.height ?? 0) > 0 ? media.width! / media.height! : 1.0;
    return Semantics(
      button: true,
      label: context.l.chatOpenPhoto,
      child: GestureDetector(
        onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(
          fullscreenDialog: true,
          builder: (_) => Scaffold(
            backgroundColor: c.scrim,
            appBar: AppBar(backgroundColor: c.scrim, foregroundColor: c.onPhoto),
            body: Center(child: InteractiveViewer(child: image(fit: BoxFit.contain))),
          ),
        )),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(RevoRadius.l),
          child: SizedBox(
            width: size,
            height: media.kind == 'gif' ? size / ratio : size,
            child: ColoredBox(color: c.paperHigh, child: image()),
          ),
        ),
      ),
    );
  }
}

class _SharedPost extends StatelessWidget {
  const _SharedPost({required this.postId});

  final String? postId;

  @override
  Widget build(BuildContext context) {
    final id = postId;
    return RevoCard(
      child: ListTile(
        leading: const Icon(Icons.article_outlined),
        title: Text(context.l.shareAPost),
        trailing: const Icon(Icons.chevron_right),
        onTap: id == null
            ? null
            : () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => PostScreen(postId: id))),
      ),
    );
  }
}

/// A Market listing in a chat or at the top of a Market conversation: photo, title, price.
/// Gone, closed to me or from someone blocked: "This listing isn't available".
class SharedListingCard extends StatefulWidget {
  const SharedListingCard({super.key, required this.listingId, this.fallbackTitle});

  final String listingId;
  final String? fallbackTitle;

  @override
  State<SharedListingCard> createState() => _SharedListingCardState();
}

class _SharedListingCardState extends State<SharedListingCard> {
  Listing? _listing;
  bool _gone = false;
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
      final listing = await AppScope.of(context).market.listing(widget.listingId);
      if (mounted) setState(() => _listing = listing);
    } on ApiException catch (error) {
      if (mounted && (error.status == 404 || error.status == 403)) setState(() => _gone = true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final listing = _listing;
    if (_gone) {
      return RevoCard(
        key: const Key('chat.listingGone'),
        padding: const EdgeInsets.all(RevoSpace.s3),
        child: Row(
          children: [
            Icon(Icons.storefront_outlined, color: c.muted),
            const SizedBox(width: RevoSpace.s2),
            Flexible(child: Text(l.shareListingGone, style: theme.textTheme.bodyMedium?.copyWith(color: c.muted))),
          ],
        ),
      );
    }
    final photo = listing == null || listing.gallery.isEmpty ? null : listing.gallery.first;
    return RevoCard(
      key: const Key('chat.listing'),
      child: InkWell(
        onTap: listing == null
            ? null
            : () => Navigator.of(context).push(MaterialPageRoute<void>(
                  builder: (_) => ListingScreen(listingId: listing.id, initial: listing),
                )),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            SizedBox(
              width: 72,
              height: 72,
              child: ListingPhoto(url: photo, icon: Icons.storefront_outlined),
            ),
            Flexible(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s3, vertical: RevoSpace.s2),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    UserText(listing?.title ?? widget.fallbackTitle ?? '',
                        maxLines: 2, overflow: TextOverflow.ellipsis, style: theme.textTheme.titleSmall),
                    if (listing != null) ...[
                      const SizedBox(height: RevoSpace.s1 / 2),
                      Text(priceText(l, listing),
                          style: theme.textTheme.bodyMedium?.copyWith(color: c.signal, fontWeight: FontWeight.w800)),
                      UserText(listing.city, style: theme.textTheme.bodySmall?.copyWith(color: c.muted)),
                    ],
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
