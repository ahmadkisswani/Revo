import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/tokens.g.dart';
import '../data/group_models.dart';
import 'group_page_screen.dart';
import 'group_row.dart';

/// Groups (ADR 0030): yours, search, and suggestions for the cars in your garage. Suggestions come
/// without the groups you're in (the server leaves them out, ADR 0054).
class GroupsScreen extends StatefulWidget {
  const GroupsScreen({super.key});

  @override
  State<GroupsScreen> createState() => _GroupsScreenState();
}

class _GroupsScreenState extends State<GroupsScreen> {
  final _search = TextEditingController();
  Timer? _debounce;
  String _q = '';
  List<Group> _mine = const [];
  List<Group>? _found;
  Object? _error;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _load();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final repo = AppScope.of(context).groups;
    final q = _q;
    try {
      final results = await Future.wait([if (q.isEmpty) repo.mine(), repo.find(q)]);
      if (!mounted || q != _q) return;
      setState(() {
        if (q.isEmpty) _mine = results.first;
        _found = results.last;
        _error = null;
      });
    } on Object catch (error) {
      if (mounted && q == _q) setState(() => _error = error);
    }
  }

  void _typed(String text) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 250), () {
      final q = text.trim();
      if (q == _q) return;
      setState(() {
        _q = q;
        _found = null;
      });
      _load();
    });
  }

  Future<void> _open(Group group) async {
    await Navigator.of(context).push<void>(MaterialPageRoute(builder: (_) => GroupPageScreen(groupId: group.id)));
    if (mounted) await _load();
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final theme = Theme.of(context);
    final found = _found;
    final error = _error;
    return Scaffold(
      appBar: AppBar(title: Text(l.groupTitle)),
      body: RefreshIndicator.adaptive(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(RevoSpace.s4),
          children: [
            TextField(
              key: const Key('groups.search'),
              controller: _search,
              onChanged: _typed,
              textInputAction: TextInputAction.search,
              decoration: InputDecoration(prefixIcon: const Icon(Icons.search), hintText: l.groupSearch),
            ),
            const SizedBox(height: RevoSpace.s4),
            if (_q.isEmpty && _mine.isNotEmpty) ...[
              Text(l.groupYours, style: theme.textTheme.titleMedium),
              for (final g in _mine) GroupRow(group: g, onOpen: () => _open(g)),
              const SizedBox(height: RevoSpace.s4),
            ],
            Text(_q.isEmpty ? l.groupSuggested : l.groupResults, style: theme.textTheme.titleMedium),
            if (found == null && error != null)
              ErrorView(message: errorText(l, error), onRetry: _load)
            else if (found == null)
              const Padding(padding: EdgeInsets.all(RevoSpace.s6), child: Center(child: CircularProgressIndicator()))
            else if (found.isEmpty)
              EmptyView(title: l.groupNone, icon: Icons.groups_outlined)
            else
              for (final g in found) GroupRow(group: g, onOpen: () => _open(g)),
          ],
        ),
      ),
    );
  }
}
