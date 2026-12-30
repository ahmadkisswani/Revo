import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/tokens.g.dart';
import '../../feed/data/post_list_controller.dart';
import '../../feed/ui/post_list.dart';
import '../../market/ui/listing_card.dart';
import '../../market/ui/listing_screen.dart';

/// Posts and listings I saved. Private: only I see this page (ADR 0045).
class SavedScreen extends StatefulWidget {
  const SavedScreen({super.key, this.market = false});

  /// Open on the Market tab.
  final bool market;

  @override
  State<SavedScreen> createState() => _SavedScreenState();
}

class _SavedScreenState extends State<SavedScreen> {
  late bool _market = widget.market;
  PostListController? _posts;
  List<Listing>? _listings;
  Object? _listingsError;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_posts != null) return;
    final services = AppScope.of(context);
    _posts = PostListController((cursor) => services.savedItems.posts(cursor: cursor), services.feed, dropUnsaved: true)
      ..refresh();
    if (_market) _loadListings();
  }

  @override
  void dispose() {
    _posts?.dispose();
    super.dispose();
  }

  Future<void> _loadListings() async {
    try {
      final listings = await AppScope.of(context).savedItems.listings();
      if (mounted) {
        setState(() {
          _listings = listings;
          _listingsError = null;
        });
      }
    } on Object catch (error) {
      if (mounted) setState(() => _listingsError = error);
    }
  }

  void _choose(bool market) {
    if (market == _market) return;
    HapticFeedback.selectionClick();
    setState(() => _market = market);
    if (market) _loadListings();
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final header = [
      Text(l.savedPrivate, style: Theme.of(context).textTheme.bodySmall),
      const SizedBox(height: RevoSpace.s3),
      Row(
        children: [
          ChoiceChip(
            key: const Key('saved.posts'),
            label: Text(l.savedPosts),
            selected: !_market,
            onSelected: (_) => _choose(false),
          ),
          const SizedBox(width: RevoSpace.s2),
          ChoiceChip(
            key: const Key('saved.market'),
            label: Text(l.savedMarket),
            selected: _market,
            onSelected: (_) => _choose(true),
          ),
        ],
      ),
      const SizedBox(height: RevoSpace.s4),
    ];
    return Scaffold(
      appBar: AppBar(title: Text(l.savedTitle)),
      body: _market
          ? _listingsView(context, header)
          : PostList(
              controller: _posts!,
              header: header,
              empty: EmptyView(title: l.emptySavedTitle, text: l.savedNonePosts, icon: Icons.bookmark_border),
            ),
    );
  }

  Widget _listingsView(BuildContext context, List<Widget> header) {
    final l = context.l;
    final listings = _listings;
    final error = _listingsError;
    return RefreshIndicator.adaptive(
      onRefresh: _loadListings,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(RevoSpace.s4),
        children: [
          ...header,
          if (listings == null && error != null)
            ErrorView(message: errorText(l, error), onRetry: _loadListings)
          else if (listings == null)
            const Padding(padding: EdgeInsets.all(RevoSpace.s6), child: Center(child: CircularProgressIndicator()))
          else if (listings.isEmpty)
            EmptyView(title: l.emptySavedTitle, text: l.savedNoneMarket, icon: Icons.storefront_outlined)
          else
            for (final listing in listings)
              Padding(
                padding: const EdgeInsets.only(bottom: RevoSpace.s4),
                child: ListingCard(
                  listing: listing,
                  onOpen: () async {
                    await Navigator.of(context)
                        .push<void>(MaterialPageRoute(builder: (_) => ListingScreen(listingId: listing.id)));
                    if (mounted) await _loadListings();
                  },
                ),
              ),
        ],
      ),
    );
  }
}
