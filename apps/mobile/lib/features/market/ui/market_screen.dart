import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../data/market_controller.dart';
import '../data/market_repository.dart';
import 'listing_card.dart';
import 'listing_screen.dart';

/// Market: search, the same chips as the website (all, cars for sale, cars for rent, parts),
/// and a 2-column grid of listings. The server filters and ranks.
class MarketScreen extends StatefulWidget {
  const MarketScreen({super.key});

  @override
  State<MarketScreen> createState() => _MarketScreenState();
}

class _MarketScreenState extends State<MarketScreen> {
  MarketController? _controller;
  final _search = TextEditingController();
  Timer? _typing;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_controller == null) {
      final services = AppScope.of(context);
      _controller = MarketController(services.market)..refresh();
      services.saved.load(force: true);
    }
  }

  @override
  void dispose() {
    _typing?.cancel();
    _search.dispose();
    _controller?.dispose();
    super.dispose();
  }

  void _typed(String words) {
    _typing?.cancel();
    _typing = Timer(const Duration(milliseconds: 400), () => _controller!.search(words));
    setState(() {});
  }

  void _clear() {
    _typing?.cancel();
    _search.clear();
    _controller!.search('');
    setState(() {});
  }

  void _open(Listing listing) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => ListingScreen(listingId: listing.id, initial: listing)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final controller = _controller!;
    final chips = <(MarketFilter, String)>[
      (MarketFilter.all, l.marketAll),
      (MarketFilter.carsSale, l.marketCarsSale),
      (MarketFilter.carsRent, l.marketCarsRent),
      (MarketFilter.parts, l.marketParts),
    ];
    return Scaffold(
      appBar: AppBar(title: Text(l.marketTitle)),
      body: ListenableBuilder(
        listenable: controller,
        builder: (context, _) {
          final items = controller.items;
          final error = controller.error;
          final header = <Widget>[
            TextField(
              key: const Key('market.search'),
              controller: _search,
              onChanged: _typed,
              onSubmitted: (words) {
                _typing?.cancel();
                controller.search(words);
              },
              textInputAction: TextInputAction.search,
              decoration: InputDecoration(
                hintText: l.marketSearchHint,
                prefixIcon: const Icon(Icons.search),
                suffixIcon: _search.text.isEmpty
                    ? null
                    : IconButton(tooltip: l.mobileSearchClear, onPressed: _clear, icon: const Icon(Icons.close)),
              ),
            ),
            const SizedBox(height: RevoSpace.s3),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final (filter, label) in chips)
                    Padding(
                      padding: const EdgeInsetsDirectional.only(end: RevoSpace.s2),
                      child: _FilterChip(
                        label: label,
                        selected: identical(controller.filter, filter),
                        onTap: () {
                          HapticFeedback.selectionClick();
                          controller.choose(filter);
                        },
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: RevoSpace.s4),
          ];

          final Widget tail;
          if (controller.loading && !controller.loaded && items.isEmpty) {
            tail = const Padding(padding: EdgeInsets.all(RevoSpace.s7), child: Center(child: CircularProgressIndicator()));
          } else if (items.isEmpty && error != null) {
            tail = ErrorView(message: errorText(l, error), onRetry: controller.refresh);
          } else if (items.isEmpty) {
            tail = EmptyView(title: l.marketEmpty, text: l.marketEmptyText, icon: Icons.storefront_outlined);
          } else {
            tail = const SizedBox.shrink();
          }

          final rows = (items.length + 1) ~/ 2;
          return RefreshIndicator.adaptive(
            onRefresh: () async {
              await Future.wait([controller.refresh(), AppScope.of(context).saved.load(force: true)]);
            },
            child: ListView.builder(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(RevoSpace.s4, RevoSpace.s4, RevoSpace.s4, RevoSpace.s6),
              itemCount: header.length + rows + 1 + (controller.hasMore ? 1 : 0),
              itemBuilder: (context, index) {
                if (index < header.length) return header[index];
                index -= header.length;
                if (index < rows) {
                  final first = items[index * 2];
                  final second = index * 2 + 1 < items.length ? items[index * 2 + 1] : null;
                  return Padding(
                    padding: const EdgeInsets.only(bottom: RevoSpace.s4),
                    child: IntrinsicHeight(
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Expanded(child: ListingCard(listing: first, onOpen: () => _open(first))),
                          const SizedBox(width: RevoSpace.s3),
                          Expanded(
                            child: second == null
                                ? const SizedBox.shrink()
                                : ListingCard(listing: second, onOpen: () => _open(second)),
                          ),
                        ],
                      ),
                    ),
                  );
                }
                index -= rows;
                if (index == 0) return tail;
                // The last row loads the next page when it comes into view.
                WidgetsBinding.instance.addPostFrameCallback((_) => controller.more());
                return const Padding(padding: EdgeInsets.all(RevoSpace.s4), child: Center(child: CircularProgressIndicator()));
              },
            ),
          );
        },
      ),
    );
  }
}

class _FilterChip extends StatelessWidget {
  const _FilterChip({required this.label, required this.selected, required this.onTap});

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    return Semantics(
      selected: selected,
      button: true,
      child: Material(
        color: selected ? c.signal : c.paperRaised,
        shape: StadiumBorder(side: BorderSide(color: selected ? c.signal : c.line)),
        child: InkWell(
          customBorder: const StadiumBorder(),
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: revoTap),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s4),
              child: Center(
                widthFactor: 1,
                child: Text(
                  label,
                  style: Theme.of(context).textTheme.labelLarge?.copyWith(color: selected ? c.onSignal : c.ink),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
