import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../../../app_scope.dart';
import '../../../api/models.dart';
import '../../compose/ui/compose_screen.dart';
import '../../explore/ui/explore_screen.dart';
import '../../explore/ui/people_suggestions.dart';
import '../../groups/ui/groups_screen.dart';
import '../../settings/ui/public_links.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../data/post_list_controller.dart';
import 'post_list.dart';

/// Home: "For you" and "Following", like the website. The server ranks and filters.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  String _scope = 'foryou';
  PostListController? _controller;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_controller == null) _makeController();
  }

  void _makeController() {
    final services = AppScope.of(context);
    final scope = _scope;
    _controller?.dispose();
    _controller = PostListController((cursor) => services.feed.feed(scope, cursor: cursor), services.feed)
      ..refresh();
  }

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  Future<void> _newPost() async {
    final posted = await Navigator.of(context).push<Object?>(
      MaterialPageRoute(builder: (_) => const ComposeScreen()),
    );
    if (posted is Post && mounted) await _controller?.refresh();
  }

  void _choose(String scope) {
    if (scope == _scope) return;
    HapticFeedback.selectionClick();
    setState(() {
      _scope = scope;
      _makeController();
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final following = _scope == 'following';
    return Scaffold(
      appBar: AppBar(
        title: const RevoWordmark(),
        actions: [
          IconButton(
            key: const Key('home.search'),
            tooltip: l.searchOpen,
            onPressed: () => Navigator.of(context).push<void>(MaterialPageRoute(builder: (_) => const ExploreScreen())),
            icon: const Icon(Icons.search),
          ),
        ],
      ),
      // The website's "Post" button.
      floatingActionButton: FloatingActionButton.extended(
        key: const Key('home.newPost'),
        onPressed: _newPost,
        icon: const Icon(Icons.edit_outlined),
        label: Text(l.postsNew),
      ),
      body: PostList(
        key: ValueKey(_scope),
        controller: _controller!,
        // People to follow, after the 4th post (or at the end of a short feed), on For you.
        between: following
            ? null
            : (index, count) => index == 3 || (index == count - 1 && index < 3) ? const PeopleSuggestions() : null,
        header: [
          // The one-time "shared links" question (the website's PublicLinksAsk on Home).
          const PublicLinksAsk(),
          Padding(
            padding: const EdgeInsets.only(bottom: RevoSpace.s3),
            child: Semantics(
              label: l.meQuick,
              container: true,
              child: Row(
                children: [
                  ActionChip(
                    key: const Key('home.groups'),
                    avatar: const Icon(Icons.groups_outlined),
                    label: Text(l.groupTitle),
                    onPressed: () =>
                        Navigator.of(context).push<void>(MaterialPageRoute(builder: (_) => const GroupsScreen())),
                  ),
                ],
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: RevoSpace.s4),
            child: Row(
              children: [
                _ScopeChip(label: l.feedForyou, selected: !following, onTap: () => _choose('foryou')),
                const SizedBox(width: RevoSpace.s2),
                _ScopeChip(label: l.feedFollowing, selected: following, onTap: () => _choose('following')),
              ],
            ),
          ),
        ],
        empty: following
            ? EmptyView(title: l.feedFollowingEmpty, text: l.feedFollowingEmptyText, icon: Icons.group_outlined)
            : EmptyView(title: l.postsEmpty, text: l.postsEmptyText, icon: Icons.directions_car_outlined),
      ),
    );
  }
}

class _ScopeChip extends StatelessWidget {
  const _ScopeChip({required this.label, required this.selected, required this.onTap});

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
