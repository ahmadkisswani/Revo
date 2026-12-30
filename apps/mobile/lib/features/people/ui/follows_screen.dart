import 'package:material_ui/material_ui.dart';

import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import 'open_person.dart';

/// Who follows a person, or whom they follow (FollowsPage.tsx): their name, then the people
/// (picture, name, @username), "More" for the next page. Tapping one opens their profile.
class FollowsScreen extends StatefulWidget {
  const FollowsScreen({super.key, required this.personId, required this.direction});

  final String personId;

  /// 'followers' or 'following'.
  final String direction;

  @override
  State<FollowsScreen> createState() => _FollowsScreenState();
}

class _FollowsScreenState extends State<FollowsScreen> {
  String? _name;
  List<PersonSummary>? _people;
  String? _cursor;
  Object? _error;
  bool _loading = false;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    AppScope.of(context).people.profile(widget.personId).then((p) {
      if (mounted) setState(() => _name = p.displayName);
    }, onError: (Object _) {});
    _load();
  }

  Future<void> _load({bool more = false}) async {
    if (_loading) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await AppScope.of(context)
          .people
          .follows(widget.personId, widget.direction, cursor: more ? _cursor : null);
      if (!mounted) return;
      setState(() {
        _people = more ? [...?_people, ...page.items] : page.items;
        _cursor = page.nextCursor;
      });
    } on Object catch (error) {
      if (mounted) setState(() => _error = error);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final people = _people;
    final error = _error;
    final name = _name;
    Widget body;
    if (people == null && error != null) {
      body = ErrorView(message: errorText(l, error), onRetry: _load);
    } else if (people == null) {
      body = const Center(child: CircularProgressIndicator());
    } else {
      body = RefreshIndicator.adaptive(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(RevoSpace.s4),
          children: [
            if (name != null) UserText(name, style: theme.textTheme.bodyMedium?.copyWith(color: c.muted)),
            if (people.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: RevoSpace.s4),
                child: Text(l.profileNobody, style: theme.textTheme.bodyMedium?.copyWith(color: c.muted)),
              ),
            for (final person in people)
              ListTile(
                key: Key('person.${person.id}'),
                contentPadding: EdgeInsets.zero,
                leading: Avatar(name: person.displayName, url: person.avatarUrl ?? '/api/v1/avatars/${person.id}'),
                title: UserText(person.displayName, maxLines: 1, overflow: TextOverflow.ellipsis),
                subtitle: Text('@${person.username}', textDirection: TextDirection.ltr),
                onTap: () => openPerson(context, person.id),
              ),
            if (_cursor != null)
              OutlinedButton(onPressed: _loading ? null : () => _load(more: true), child: Text(l.marketMore)),
          ],
        ),
      );
    }
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.direction == 'followers' ? l.profileFollowers : l.profileFollowing),
        centerTitle: true,
      ),
      body: body,
    );
  }
}
