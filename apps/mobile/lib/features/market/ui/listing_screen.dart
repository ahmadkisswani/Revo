import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../people/ui/open_person.dart';
import '../../../api/api_error.dart';
import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import 'listing_card.dart';
import 'listing_format.dart';
import '../../chats/ui/thread_screen.dart';

/// One listing: swipeable photos, price, details, the seller, save, and "Message seller".
/// Gone, or hidden by a block: the server answers 404 and the app says "not here any more".
class ListingScreen extends StatefulWidget {
  const ListingScreen({super.key, required this.listingId, this.initial});

  final String listingId;
  final Listing? initial;

  @override
  State<ListingScreen> createState() => _ListingScreenState();
}

class _ListingScreenState extends State<ListingScreen> {
  late Listing? _listing = widget.initial;
  Object? _error;
  bool _loading = false;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _load();
  }

  Future<void> _load() async {
    final market = AppScope.of(context).market;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final listing = await market.listing(widget.listingId);
      if (mounted) setState(() => _listing = listing);
    } on Object catch (error) {
      if (mounted) setState(() => _error = error);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  bool get _notFound {
    final error = _error;
    return error is ApiException && (error.status == 404 || error.code == 'not_found');
  }

  void _say(Object error) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorText(context.l, error))));
  }

  Future<void> _toggleSave(Listing listing) async {
    unawaited(HapticFeedback.selectionClick());
    try {
      await AppScope.of(context).saved.toggle(listing.id);
    } on Object catch (error) {
      _say(error);
    }
  }

  Future<void> _message(Listing listing) async {
    final conversation = await showModalBottomSheet<Conversation>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _MessageSheet(listing: listing),
    );
    if (conversation == null || !mounted) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => ThreadScreen.market(conversationId: conversation.id, initialOther: conversation.other, listingTitle: conversation.listingTitle)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final listing = _notFound ? null : _listing;
    final saved = AppScope.of(context).saved;

    Widget body;
    if (_notFound) {
      body = EmptyView(title: l.marketNotFound, icon: Icons.storefront_outlined);
    } else if (listing == null && _loading) {
      body = const Center(child: CircularProgressIndicator());
    } else if (listing == null) {
      body = ErrorView(message: errorText(l, _error ?? const ApiException(status: 0, code: 'internal')), onRetry: _load);
    } else {
      body = RefreshIndicator.adaptive(onRefresh: _load, child: _ListingBody(listing: listing));
    }

    return Scaffold(
      appBar: AppBar(
        actions: [
          if (listing != null && !listing.mine)
            ListenableBuilder(
              listenable: saved,
              builder: (context, _) {
                final on = saved.isSaved(listing.id);
                return IconButton(
                  key: const Key('listing.save'),
                  tooltip: on ? l.savedUnsave : l.savedSave,
                  isSelected: on,
                  onPressed: saved.busy.contains(listing.id) ? null : () => _toggleSave(listing),
                  icon: const Icon(Icons.bookmark_border),
                  selectedIcon: Icon(Icons.bookmark, color: context.revo.signal),
                );
              },
            ),
        ],
      ),
      body: body,
      bottomNavigationBar: listing == null || listing.mine || listing.closed
          ? null
          : _BottomBar(
              child: FilledButton.icon(
                key: const Key('listing.message'),
                onPressed: () => _message(listing),
                icon: const Icon(Icons.chat_bubble_outline),
                label: Text(l.marketMessage),
              ),
            ),
    );
  }
}

class _ListingBody extends StatelessWidget {
  const _ListingBody({required this.listing});

  final Listing listing;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final part = listing.part;
    final description = listing.description;
    final details = <(String, String)>[
      (l.marketCity, listing.city),
      if (part != null) (l.marketType, partTypeText(l, part.type)),
      if (part != null) (l.marketCondition, conditionText(l, part.condition)),
      if (part != null && (part.fitsMake != null || part.fitsModel != null))
        (l.marketFits, [part.fitsMake, part.fitsModel].whereType<String>().join(' ')),
    ];
    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.only(bottom: RevoSpace.s6),
      children: [
        _Gallery(listing: listing),
        Padding(
          padding: const EdgeInsets.fromLTRB(RevoSpace.s4, RevoSpace.s4, RevoSpace.s4, 0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Align(alignment: AlignmentDirectional.centerStart, child: ListingBadge(listing: listing)),
              const SizedBox(height: RevoSpace.s3),
              Text(
                priceText(l, listing),
                style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800, fontSize: RevoText.xl2),
              ),
              const SizedBox(height: RevoSpace.s1),
              UserText(listing.title, style: theme.textTheme.titleLarge),
              if (listing.closed) ...[
                const SizedBox(height: RevoSpace.s4),
                FormMessage(l.errorListingClosed),
              ],
              if (listing.mine) ...[
                const SizedBox(height: RevoSpace.s4),
                Text(l.marketYours, style: theme.textTheme.bodyMedium?.copyWith(color: c.muted)),
              ],
              const SizedBox(height: RevoSpace.s4),
              RevoCard(
                padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s4, vertical: RevoSpace.s2),
                child: Column(
                  children: [
                    for (final (i, (label, value)) in details.indexed) ...[
                      if (i > 0) Divider(height: 1, color: c.line),
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: RevoSpace.s3),
                        child: Row(
                          children: [
                            Expanded(child: Text(label, style: theme.textTheme.bodyMedium?.copyWith(color: c.muted))),
                            const SizedBox(width: RevoSpace.s3),
                            Flexible(
                              child: Align(
                                alignment: AlignmentDirectional.centerEnd,
                                child: UserText(value, style: theme.textTheme.bodyLarge?.copyWith(fontWeight: FontWeight.w600)),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              if (description != null && description.trim().isNotEmpty) ...[
                const SizedBox(height: RevoSpace.s4),
                UserText(description, style: theme.textTheme.bodyLarge),
              ],
              const SizedBox(height: RevoSpace.s5),
              _SellerCard(seller: listing.seller),
              const SizedBox(height: RevoSpace.s4),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(Icons.shield_outlined, size: RevoText.l, color: c.muted),
                  const SizedBox(width: RevoSpace.s2),
                  Expanded(child: Text(l.marketSafety, style: theme.textTheme.bodySmall?.copyWith(color: c.muted))),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Swipe through the photos (in Arabic, swiping goes the right-to-left way).
class _Gallery extends StatefulWidget {
  const _Gallery({required this.listing});

  final Listing listing;

  @override
  State<_Gallery> createState() => _GalleryState();
}

class _GalleryState extends State<_Gallery> {
  final _pages = PageController();
  int _page = 0;

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final photos = widget.listing.gallery;
    final icon = widget.listing.category == 'part' ? Icons.settings_outlined : Icons.directions_car_outlined;
    return AspectRatio(
      aspectRatio: 4 / 3,
      child: photos.isEmpty
          ? ListingPhoto(url: null, icon: icon)
          : ColoredBox(
              color: c.photoBg,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  PageView.builder(
                    key: const Key('listing.gallery'),
                    controller: _pages,
                    itemCount: photos.length,
                    onPageChanged: (page) => setState(() => _page = page),
                    itemBuilder: (context, index) => Semantics(
                      image: true,
                      label: '${l.marketPhotoOf} ${index + 1}',
                      child: ListingPhoto(url: photos[index], icon: icon, fit: BoxFit.contain),
                    ),
                  ),
                  if (photos.length > 1) ...[
                    PositionedDirectional(
                      top: RevoSpace.s3,
                      end: RevoSpace.s3,
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s2, vertical: RevoSpace.s1 / 2),
                        decoration: BoxDecoration(color: c.photoChip, borderRadius: BorderRadius.circular(RevoRadius.pill)),
                        child: Text(
                          l.mobilePhotoCount('${_page + 1}', '${photos.length}'),
                          style: TextStyle(color: c.onPhoto, fontSize: RevoText.xs, fontWeight: FontWeight.w700),
                        ),
                      ),
                    ),
                    Positioned(
                      left: 0,
                      right: 0,
                      bottom: RevoSpace.s3,
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          for (var i = 0; i < photos.length; i++)
                            AnimatedContainer(
                              duration: const Duration(milliseconds: 200),
                              margin: const EdgeInsets.symmetric(horizontal: RevoSpace.s1 / 2),
                              width: i == _page ? RevoSpace.s4 : RevoSpace.s2,
                              height: RevoSpace.s2,
                              decoration: BoxDecoration(
                                color: i == _page ? c.onPhoto : c.onPhotoSoft,
                                borderRadius: BorderRadius.circular(RevoRadius.pill),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
    );
  }
}

class _SellerCard extends StatelessWidget {
  const _SellerCard({required this.seller});

  final Author seller;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final theme = Theme.of(context);
    return RevoCard(
      child: InkWell(
        key: const Key('listing.seller'),
        onTap: () => openPerson(context, seller.id),
        child: Padding(
      padding: const EdgeInsets.all(RevoSpace.s4),
      child: Row(
        children: [
          Avatar(name: seller.name, url: seller.avatarUrl, size: 48),
          const SizedBox(width: RevoSpace.s3),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(l.marketSeller, style: theme.textTheme.bodySmall),
                UserText(seller.name, style: theme.textTheme.titleMedium, overflow: TextOverflow.ellipsis),
              ],
            ),
          ),
        ],
      ),
        ),
      ),
    );
  }
}

class _BottomBar extends StatelessWidget {
  const _BottomBar({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    return DecoratedBox(
      decoration: BoxDecoration(color: c.bar, border: Border(top: BorderSide(color: c.line))),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s4, vertical: RevoSpace.s3),
          child: SizedBox(height: revoTap, child: child),
        ),
      ),
    );
  }
}

/// The first message to the seller. The server checks it and opens (or reuses) the conversation.
class _MessageSheet extends StatefulWidget {
  const _MessageSheet({required this.listing});

  final Listing listing;

  @override
  State<_MessageSheet> createState() => _MessageSheetState();
}

class _MessageSheetState extends State<_MessageSheet> {
  TextEditingController? _text;
  bool _sending = false;
  String? _error;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _text ??= TextEditingController(text: context.l.marketMessagePlaceholder);
  }

  @override
  void dispose() {
    _text?.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    setState(() {
      _sending = true;
      _error = null;
    });
    try {
      final conversation = await AppScope.of(context).market.messageSeller(widget.listing.id, _text!.text);
      if (mounted) Navigator.of(context).pop(conversation);
    } on ApiException catch (error) {
      final errors = formErrorsFrom(error);
      if (mounted) setState(() => _error = errors.form ?? errors.fields.values.firstOrNull ?? 'generic');
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final theme = Theme.of(context);
    final error = _error;
    return Padding(
      padding: EdgeInsets.fromLTRB(
          RevoSpace.s4, 0, RevoSpace.s4, RevoSpace.s4 + MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        top: false,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(l.marketMessage, style: theme.textTheme.titleLarge),
            const SizedBox(height: RevoSpace.s1),
            UserText(widget.listing.title, style: theme.textTheme.bodyMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
            const SizedBox(height: RevoSpace.s4),
            TextField(
              key: const Key('listing.messageText'),
              controller: _text,
              autofocus: true,
              minLines: 2,
              maxLines: 5,
              decoration: InputDecoration(errorText: error == null ? null : messageFor(l, error)),
            ),
            const SizedBox(height: RevoSpace.s4),
            SizedBox(
              height: revoTap,
              child: FilledButton(
                key: const Key('listing.send'),
                onPressed: _sending ? null : _send,
                child: Text(_sending ? l.marketSending : l.marketSend),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
