import 'package:material_ui/material_ui.dart';

import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import 'listing_format.dart';

/// One listing in the market grid, like ListingCard on the website: square cover photo with
/// its badge and photo count, then price, a 2-line title and the city.
class ListingCard extends StatelessWidget {
  const ListingCard({super.key, required this.listing, required this.onOpen});

  final Listing listing;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final gallery = listing.gallery;
    return RevoCard(
      child: InkWell(
        onTap: onOpen,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            AspectRatio(
              aspectRatio: 1,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  ListingPhoto(
                    url: gallery.isEmpty ? null : gallery.first,
                    icon: listing.category == 'part' ? Icons.settings_outlined : Icons.directions_car_outlined,
                  ),
                  PositionedDirectional(top: RevoSpace.s2, start: RevoSpace.s2, child: ListingBadge(listing: listing)),
                  if (listing.photoUrls.length > 1)
                    PositionedDirectional(
                      bottom: RevoSpace.s2,
                      end: RevoSpace.s2,
                      child: _Chip(text: '${listing.photoUrls.length}'),
                    ),
                ],
              ),
            ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(RevoSpace.s3, RevoSpace.s3, RevoSpace.s3, RevoSpace.s4),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      priceText(l, listing),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800, fontSize: RevoText.l),
                    ),
                    const SizedBox(height: RevoSpace.s1 / 2),
                    UserText(listing.title, maxLines: 2, overflow: TextOverflow.ellipsis, style: theme.textTheme.bodyMedium?.copyWith(color: c.ink, fontSize: RevoText.m)),
                    const Spacer(),
                    const SizedBox(height: RevoSpace.s1),
                    UserText(listing.city, maxLines: 1, overflow: TextOverflow.ellipsis, style: theme.textTheme.bodySmall?.copyWith(color: c.muted)),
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

/// A listing photo from the API, or an icon on the raised paper when there is none.
class ListingPhoto extends StatelessWidget {
  const ListingPhoto({super.key, required this.url, required this.icon, this.fit = BoxFit.cover});

  final String? url;
  final IconData icon;
  final BoxFit fit;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    final empty = ColoredBox(
      color: c.paperHigh,
      child: Center(child: Icon(icon, size: RevoSpace.s7, color: c.muted)),
    );
    final path = url;
    if (path == null) return empty;
    return Image.network(
      AppScope.of(context).client.resolve(path),
      fit: fit,
      errorBuilder: (_, __, ___) => empty,
    );
  }
}

/// "For sale" (signal colours), "For rent" / "Part" (dark chip with a signal edge), or "Closed".
class ListingBadge extends StatelessWidget {
  const ListingBadge({super.key, required this.listing});

  final Listing listing;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final closed = listing.closed;
    final sale = listing.category == 'car' && listing.kind == 'sale';
    final background = closed ? c.photoChip : (sale ? c.signal : c.photoChip);
    final ink = closed ? c.onPhoto : (sale ? c.onSignal : c.onPhoto);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s2, vertical: RevoSpace.s1 / 2),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(RevoRadius.s),
        border: closed || sale ? null : Border.all(color: c.signal, width: 1.5),
      ),
      child: Text(
        closed ? l.marketClosedBadge : badgeText(l, listing),
        style: TextStyle(color: ink, fontSize: RevoText.xs, fontWeight: FontWeight.w800),
      ),
    );
  }
}

class _Chip extends StatelessWidget {
  const _Chip({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    return Container(
      constraints: const BoxConstraints(minWidth: 26),
      padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s2 - 2, vertical: 2),
      decoration: BoxDecoration(color: c.photoChip, borderRadius: BorderRadius.circular(RevoRadius.pill)),
      child: Text(
        text,
        textAlign: TextAlign.center,
        style: TextStyle(color: c.onPhoto, fontSize: RevoText.xs, fontWeight: FontWeight.w700),
      ),
    );
  }
}
