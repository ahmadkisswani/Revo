import 'package:material_ui/material_ui.dart';

import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/plural.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../../feed/data/post_list_controller.dart';
import '../../feed/ui/post_list.dart';
import '../../garage/data/garage_repository.dart';
import '../../garage/ui/car_card.dart';
import '../../market/ui/listing_card.dart';
import '../../market/ui/listing_screen.dart';
import 'open_person.dart';

/// The top of a profile (the website's `.ig-head`): picture, name, posts / followers /
/// following (the last two open the lists), and the bio.
class ProfileHead extends StatelessWidget {
  const ProfileHead({super.key, required this.profile, this.avatar});

  final Profile profile;

  /// Me: the picture with its edit badge. Others: the plain picture.
  final Widget? avatar;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final theme = Theme.of(context);
    final bio = profile.bio;
    Widget stat(String key, int value, String label, VoidCallback? onTap) => Expanded(
          child: InkWell(
            key: Key(key),
            onTap: onTap,
            borderRadius: BorderRadius.circular(RevoRadius.m),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: RevoSpace.s2),
              child: Column(
                children: [
                  Text('$value', style: theme.textTheme.titleMedium),
                  Text(label, style: theme.textTheme.bodySmall, textAlign: TextAlign.center),
                ],
              ),
            ),
          ),
        );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            avatar ?? Avatar(name: profile.displayName, url: profile.avatarUrl, size: 80),
            const SizedBox(width: RevoSpace.s4),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  UserText(profile.displayName, style: theme.textTheme.headlineSmall, maxLines: 2),
                  const SizedBox(height: RevoSpace.s2),
                  Row(
                    children: [
                      stat('stat.posts', profile.postsCount, postsWord(l, profile.postsCount), null),
                      stat('stat.followers', profile.followersCount, followersWord(l, profile.followersCount),
                          () => openFollows(context, profile.id, 'followers')),
                      stat('stat.following', profile.followingCount, l.profileFollowingLabel,
                          () => openFollows(context, profile.id, 'following')),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
        if (bio != null && bio.isNotEmpty) ...[
          const SizedBox(height: RevoSpace.s3),
          UserText(bio, key: const Key('profile.bio'), style: theme.textTheme.bodyLarge),
        ],
      ],
    );
  }
}

/// Posts, Garage, For sale (the website's `.ig-tabs` and PersonPosts / PersonGarage /
/// PersonListings). The posts tab is the paged post list; [header] is drawn above the tabs.
class ProfileSections extends StatefulWidget {
  const ProfileSections({
    super.key,
    required this.accountId,
    required this.posts,
    required this.header,
    this.garageTop,
    this.onRefresh,
  });

  final String accountId;
  final PostListController posts;
  final List<Widget> header;

  /// Me: "My garage" above my cars.
  final Widget? garageTop;

  /// Pull to refresh also reloads the profile.
  final Future<void> Function()? onRefresh;

  @override
  State<ProfileSections> createState() => _ProfileSectionsState();
}

class _ProfileSectionsState extends State<ProfileSections> {
  String _tab = 'posts';
  Future<List<Car>>? _cars;
  Future<List<Listing>>? _listings;

  void _select(String tab) => setState(() {
        _tab = tab;
        final services = AppScope.of(context);
        if (tab == 'garage') _cars ??= services.garage.personCars(widget.accountId);
        if (tab == 'market') _listings ??= services.people.listings(widget.accountId);
      });

  Future<void> _refresh() async {
    final services = AppScope.of(context);
    setState(() {
      if (_tab == 'garage') _cars = services.garage.personCars(widget.accountId);
      if (_tab == 'market') _listings = services.people.listings(widget.accountId);
    });
    await widget.onRefresh?.call();
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    Widget hint(String text) => Padding(
          padding: const EdgeInsets.symmetric(vertical: RevoSpace.s4),
          child: Text(text, style: theme.textTheme.bodyMedium?.copyWith(color: c.muted)),
        );
    Widget tab(String id, IconData icon, String label) {
      final selected = _tab == id;
      return Expanded(
        child: Semantics(
          selected: selected,
          child: InkWell(
            key: Key('tab.$id'),
            onTap: () => _select(id),
            child: Tooltip(
              message: label,
              child: Container(
                height: revoTap,
                decoration: BoxDecoration(
                  border: Border(bottom: BorderSide(color: selected ? c.ink : c.line, width: selected ? 2.0 : 1.0)),
                ),
                child: Icon(icon, color: selected ? c.ink : c.muted),
              ),
            ),
          ),
        ),
      );
    }

    final tabs = Padding(
      padding: const EdgeInsets.only(top: RevoSpace.s4, bottom: RevoSpace.s4),
      child: Semantics(
        label: l.meTabs,
        child: Row(
          children: [
            tab('posts', Icons.grid_on, l.profilePosts),
            tab('garage', Icons.garage_outlined, l.profileGarage),
            tab('market', Icons.storefront_outlined, l.profileForSale),
          ],
        ),
      ),
    );
    final header = [...widget.header, tabs];

    if (_tab == 'posts') {
      return PostList(
        controller: widget.posts,
        header: header,
        empty: hint(l.profileNoPosts),
        onRefresh: widget.onRefresh,
      );
    }

    final Widget content;
    if (_tab == 'garage') {
      content = FutureBuilder<List<Car>>(
        future: _cars,
        builder: (context, snapshot) {
          if (snapshot.connectionState != ConnectionState.done) {
            return const Padding(padding: EdgeInsets.all(RevoSpace.s6), child: Center(child: CircularProgressIndicator()));
          }
          final cars = snapshot.data ?? const <Car>[];
          if (cars.isEmpty) return hint(l.profileNoCars);
          return Column(
            children: [
              for (final car in cars)
                Padding(
                  padding: const EdgeInsets.only(bottom: RevoSpace.s4),
                  child: CarCard(car: car, onChanged: _refresh),
                ),
            ],
          );
        },
      );
    } else {
      content = FutureBuilder<List<Listing>>(
        future: _listings,
        builder: (context, snapshot) {
          if (snapshot.connectionState != ConnectionState.done) {
            return const Padding(padding: EdgeInsets.all(RevoSpace.s6), child: Center(child: CircularProgressIndicator()));
          }
          final listings = snapshot.data ?? const <Listing>[];
          if (listings.isEmpty) return hint(l.profileNoListings);
          return Column(
            children: [
              for (final listing in listings)
                Padding(
                  padding: const EdgeInsets.only(bottom: RevoSpace.s4),
                  child: ListingCard(
                    listing: listing,
                    onOpen: () => Navigator.of(context).push<void>(
                      MaterialPageRoute(builder: (_) => ListingScreen(listingId: listing.id, initial: listing)),
                    ),
                  ),
                ),
            ],
          );
        },
      );
    }
    return RefreshIndicator.adaptive(
      onRefresh: _refresh,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(RevoSpace.s4, RevoSpace.s4, RevoSpace.s4, RevoSpace.s6),
        children: [
          ...header,
          if (_tab == 'garage' && widget.garageTop != null) widget.garageTop!,
          content,
        ],
      ),
    );
  }
}
