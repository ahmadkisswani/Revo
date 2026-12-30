import 'package:material_ui/material_ui.dart';

import '../../people/ui/open_person.dart';
import '../../../app_scope.dart';
import '../../../l10n/gen/app_localizations.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../data/explore_repository.dart';

String suggestionReason(AppLocalizations l, Suggestion person) {
  final reason = person.reason;
  switch (reason['kind']) {
    case 'friends':
      final via = reason['via'] is String ? reason['via'] as String : '';
      final count = reason['count'] is num ? (reason['count'] as num).toInt() : 1;
      return count > 1 ? l.suggestFriendsMany(via, '${count - 1}') : l.suggestFriends(via);
    case 'car':
      return l.suggestCar(reason['car'] is String ? reason['car'] as String : '');
    case 'taste':
      return l.suggestTaste;
    default:
      return l.suggestPopular;
  }
}

/// "People to follow": cards in a row you swipe, each with why, Follow, and ✕ to never see that
/// person suggested again. Hidden when there are none (like the website).
class PeopleSuggestions extends StatefulWidget {
  const PeopleSuggestions({super.key});

  @override
  State<PeopleSuggestions> createState() => _PeopleSuggestionsState();
}

class _PeopleSuggestionsState extends State<PeopleSuggestions> {
  List<Suggestion> _people = const [];
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    AppScope.of(context).explore.suggestions().then((people) {
      if (mounted) setState(() => _people = people);
    }, onError: (Object _) {});
  }

  /// Gone at once (like the website), whatever the server answers.
  Future<void> _drop(Suggestion person, Future<void> Function(String) call) async {
    setState(() => _people = [for (final p in _people) if (p.id != person.id) p]);
    try {
      await call(person.id);
    } on Object catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorText(context.l, error))));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_people.isEmpty) return const SizedBox.shrink();
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final explore = AppScope.of(context).explore;
    return Padding(
      padding: const EdgeInsets.only(bottom: RevoSpace.s4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l.suggestTitle, style: theme.textTheme.titleMedium),
          const SizedBox(height: RevoSpace.s2),
          SizedBox(
            height: 232,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: _people.length,
              separatorBuilder: (_, __) => const SizedBox(width: RevoSpace.s3),
              itemBuilder: (context, index) {
                final person = _people[index];
                return SizedBox(
                  width: 150,
                  child: RevoCard(
                    child: Stack(
                      children: [
                        Padding(
                          padding: const EdgeInsets.all(RevoSpace.s3),
                          child: Column(
                            children: [
                              InkWell(
                                key: Key('suggest.open.${person.id}'),
                                onTap: () => openPerson(context, person.id),
                                child: Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Avatar(name: person.name, url: person.avatarUrl, size: 56),
                                    const SizedBox(height: RevoSpace.s2),
                                    UserText(person.name,
                                        style: theme.textTheme.titleSmall,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis),
                                  ],
                                ),
                              ),
                              Text(
                                suggestionReason(l, person),
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                textAlign: TextAlign.center,
                                style: theme.textTheme.bodySmall?.copyWith(color: c.muted),
                              ),
                              const Spacer(),
                              FilledButton(
                                key: Key('suggest.follow.${person.id}'),
                                onPressed: () => _drop(person, explore.follow),
                                child: Text(l.suggestFollow),
                              ),
                            ],
                          ),
                        ),
                        PositionedDirectional(
                          top: 0,
                          end: 0,
                          child: IconButton(
                            key: Key('suggest.hide.${person.id}'),
                            tooltip: l.suggestHide(person.name),
                            iconSize: RevoText.l,
                            onPressed: () => _drop(person, explore.hide),
                            icon: const Icon(Icons.close),
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}
