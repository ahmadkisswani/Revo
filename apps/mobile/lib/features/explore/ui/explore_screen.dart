import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../l10n/plural.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../../post/ui/post_screen.dart';
import '../data/explore_repository.dart';
import 'people_suggestions.dart';
import 'tag_screen.dart';

/// The website's Search page before typing (ADR 0050, 0059): topic chips and a square grid of
/// popular photo posts from everyone; trending tags after 12 photos, people to follow after 24.
/// Topics, order and what is left out come from the server; this only draws them.
class ExploreScreen extends StatefulWidget {
  const ExploreScreen({super.key});

  @override
  State<ExploreScreen> createState() => _ExploreScreenState();
}

class _ExploreScreenState extends State<ExploreScreen> {
  late ExploreRepository _repo;
  String _topic = 'all';
  List<ExploreTopic> _topics = const [];
  List<ExploreItem> _items = const [];
  String? _cursor;
  bool _loading = false;
  bool _loaded = false;
  Object? _error;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _repo = AppScope.of(context).explore;
    _repo.topics().then((topics) {
      if (mounted) setState(() => _topics = topics);
    }, onError: (Object _) {});
    _refresh();
  }

  Future<void> _refresh() async {
    final topic = _topic;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await _repo.explore(topic);
      if (!mounted || topic != _topic) return;
      setState(() {
        _items = page.items;
        _cursor = page.nextCursor;
        _loaded = true;
      });
    } on Object catch (error) {
      if (mounted && topic == _topic) setState(() => _error = error);
    } finally {
      if (mounted && topic == _topic) setState(() => _loading = false);
    }
  }

  Future<void> _more() async {
    final cursor = _cursor;
    final topic = _topic;
    if (_loading || cursor == null) return;
    setState(() => _loading = true);
    try {
      final page = await _repo.explore(topic, cursor: cursor);
      if (!mounted || topic != _topic) return;
      setState(() {
        _items = [..._items, ...page.items];
        _cursor = page.nextCursor;
      });
    } on Object catch (error) {
      if (mounted) setState(() => _error = error);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _choose(String topic) {
    if (topic == _topic) return;
    HapticFeedback.selectionClick();
    setState(() {
      _topic = topic;
      _items = const [];
      _cursor = null;
      _loaded = false;
    });
    _refresh();
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final language = AppScope.of(context).settings.language;
    final rows = <List<ExploreItem>>[
      for (var i = 0; i < _items.length; i += 3) _items.sublist(i, i + 3 > _items.length ? _items.length : i + 3),
    ];
    // Like the website: tags after 12 photos (4 rows of 3), people after 24; with fewer photos
    // (or none yet) they come after the grid.
    const trending = _Trending();
    const people = PeopleSuggestions();
    final children = <Widget>[
      if (_topics.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(bottom: RevoSpace.s3),
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (final topic in _topics)
                  Padding(
                    padding: const EdgeInsetsDirectional.only(end: RevoSpace.s2),
                    child: ChoiceChip(
                      key: Key('topic.${topic.id}'),
                      label: UserText(topic.label(language)),
                      selected: _topic == topic.id,
                      onSelected: (_) => _choose(topic.id),
                    ),
                  ),
              ],
            ),
          ),
        ),
      if (!_loaded && _loading) const _Skeleton(),
      if (_error != null && _items.isEmpty) ErrorView(message: errorText(l, _error!), onRetry: _refresh),
      if (_loaded && _items.isEmpty && _error == null)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: RevoSpace.s4),
          child: Text(l.exploreEmpty, style: Theme.of(context).textTheme.bodyMedium),
        ),
      for (final (index, row) in rows.indexed) ...[
        if (index == 4) trending,
        if (index == 8) people,
        _Row(items: row),
      ],
      if (_cursor == null || _items.isEmpty) ...[
        if (rows.length <= 4) trending,
        if (rows.length <= 8) people,
      ],
      if (_cursor != null) _LoadMore(onMore: _more),
    ];
    return Scaffold(
      appBar: AppBar(title: Text(l.exploreTitle)),
      body: RefreshIndicator.adaptive(
        onRefresh: _refresh,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(RevoSpace.s4),
          children: children,
        ),
      ),
    );
  }
}

class _Row extends StatelessWidget {
  const _Row({required this.items});

  final List<ExploreItem> items;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final client = AppScope.of(context).client;
    return Padding(
      padding: const EdgeInsets.only(bottom: RevoSpace.s1),
      child: Row(
        children: [
          for (var i = 0; i < 3; i++) ...[
            if (i > 0) const SizedBox(width: RevoSpace.s1),
            Expanded(
              child: AspectRatio(
                aspectRatio: 1,
                child: i >= items.length
                    ? const SizedBox.shrink()
                    : Semantics(
                        button: true,
                        label: exploreOpen(l, items[i].likeCount),
                        child: Material(
                          color: c.photoBg,
                          child: InkWell(
                            key: Key('explore.${items[i].postId}'),
                            onTap: () => Navigator.of(context).push(
                              MaterialPageRoute<void>(builder: (_) => PostScreen(postId: items[i].postId)),
                            ),
                            child: Stack(
                              fit: StackFit.expand,
                              children: [
                                Image.network(
                                  client.resolve(items[i].photoUrl),
                                  fit: BoxFit.cover,
                                  errorBuilder: (_, __, ___) => Icon(Icons.broken_image_outlined, color: c.onPhoto),
                                ),
                                if (items[i].photoCount > 1)
                                  PositionedDirectional(
                                    top: RevoSpace.s2,
                                    end: RevoSpace.s2,
                                    child: Icon(Icons.collections_outlined,
                                        size: RevoText.l, color: c.onPhoto, semanticLabel: l.exploreMorePhotos),
                                  ),
                              ],
                            ),
                          ),
                        ),
                      ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _Skeleton extends StatelessWidget {
  const _Skeleton();

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    return Column(
      children: [
        for (var r = 0; r < 3; r++)
          Padding(
            padding: const EdgeInsets.only(bottom: RevoSpace.s1),
            child: Row(
              children: [
                for (var i = 0; i < 3; i++) ...[
                  if (i > 0) const SizedBox(width: RevoSpace.s1),
                  Expanded(child: AspectRatio(aspectRatio: 1, child: ColoredBox(color: c.paperHigh))),
                ],
              ],
            ),
          ),
      ],
    );
  }
}

class _LoadMore extends StatelessWidget {
  const _LoadMore({required this.onMore});

  final VoidCallback onMore;

  @override
  Widget build(BuildContext context) {
    WidgetsBinding.instance.addPostFrameCallback((_) => onMore());
    return const Padding(
      padding: EdgeInsets.all(RevoSpace.s4),
      child: Center(child: CircularProgressIndicator()),
    );
  }
}

/// "Trending": the hashtags most people use this week (ADR 0038). Hidden when there are none.
class _Trending extends StatefulWidget {
  const _Trending();

  @override
  State<_Trending> createState() => _TrendingState();
}

class _TrendingState extends State<_Trending> {
  List<TrendingTag> _tags = const [];
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    AppScope.of(context).explore.trending().then((tags) {
      if (mounted) setState(() => _tags = tags);
    }, onError: (Object _) {});
  }

  @override
  Widget build(BuildContext context) {
    if (_tags.isEmpty) return const SizedBox.shrink();
    final l = context.l;
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: RevoSpace.s3),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l.tagsTrending, style: theme.textTheme.titleMedium),
          const SizedBox(height: RevoSpace.s2),
          RevoCard(
            child: Column(
              children: [
                for (final tag in _tags)
                  ListTile(
                    key: Key('tag.${tag.tag}'),
                    title: UserText('#${tag.tag}', style: theme.textTheme.titleSmall),
                    subtitle: Text(tagPeople(l, tag.people)),
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute<void>(builder: (_) => TagScreen(tag: tag.tag)),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
