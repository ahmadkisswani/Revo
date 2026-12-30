import '../../../api/models.dart';

String _string(Object? value) => value is String ? value : '';
List<Json> _list(Object? value) => value is List ? value.whereType<Map<String, dynamic>>().toList() : const [];

/// One person in an alert row (`AlertGroup.actors` in packages/contracts).
class AlertActor {
  const AlertActor({required this.id, required this.name, this.avatarUrl});

  factory AlertActor.fromJson(Json json) => AlertActor(
        id: _string(json['id']),
        name: _string(json['name']),
        avatarUrl: json['avatarUrl'] is String ? json['avatarUrl'] as String : null,
      );

  final String id;
  final String name;
  final String? avatarUrl;
}

/// One row of the Alerts list: one alert, or many likes / follows folded together by the server
/// (ADR 0055). The app only draws it.
class AlertGroup {
  const AlertGroup({
    required this.key,
    required this.kind,
    required this.actors,
    required this.count,
    required this.latestAt,
    required this.unread,
    required this.targetType,
    required this.targetId,
    this.postId,
    this.groupName,
    this.snippet,
  });

  factory AlertGroup.fromJson(Json json) {
    final target = json['target'] is Map<String, dynamic> ? json['target'] as Json : const <String, dynamic>{};
    final group = json['group'] is Map<String, dynamic> ? json['group'] as Json : null;
    return AlertGroup(
      key: _string(json['key']),
      kind: _string(json['kind']),
      actors: _list(json['actors']).map(AlertActor.fromJson).toList(),
      count: json['count'] is num ? (json['count'] as num).toInt() : 1,
      postId: json['postId'] is String ? json['postId'] as String : null,
      groupName: group == null ? null : _string(group['name']),
      snippet: json['snippet'] is String ? json['snippet'] as String : null,
      latestAt: DateTime.tryParse(_string(json['latestAt'])) ?? DateTime.fromMillisecondsSinceEpoch(0),
      unread: json['unread'] == true,
      targetType: _string(target['type']),
      targetId: _string(target['id']),
    );
  }

  final String key;

  /// like, comment, follow, reply, mention, group_invite, group_request.
  final String kind;
  final List<AlertActor> actors;
  final int count;
  final String? postId;
  final String? groupName;
  final String? snippet;
  final DateTime latestAt;
  final bool unread;

  /// post, group, person or followers (my followers; id = my id).
  final String targetType;
  final String targetId;
}

/// new, today, week, earlier.
class AlertSection {
  AlertSection({required this.key, required this.groups});

  factory AlertSection.fromJson(Json json) => AlertSection(
        key: _string(json['key']),
        groups: _list(json['groups']).map(AlertGroup.fromJson).toList(),
      );

  final String key;
  final List<AlertGroup> groups;
}

/// GET /alerts/sections.
class AlertSectionPage {
  const AlertSectionPage({required this.sections, this.nextCursor, required this.hasUnread});

  factory AlertSectionPage.fromJson(Json json) => AlertSectionPage(
        sections: _list(json['sections']).map(AlertSection.fromJson).toList(),
        nextCursor: json['nextCursor'] is String ? json['nextCursor'] as String : null,
        hasUnread: json['hasUnread'] == true,
      );

  final List<AlertSection> sections;
  final String? nextCursor;

  /// Any unread alert, also one no row shows (ADR 0061): then the app marks all read.
  final bool hasUnread;
}

/// A page may go on with the section the last one ended in: the same key in a row is one section
/// (like the website's joinPages).
List<AlertSection> joinSections(List<AlertSection> shown, List<AlertSection> more) {
  final joined = [for (final s in shown) AlertSection(key: s.key, groups: [...s.groups])];
  for (final section in more) {
    if (joined.isNotEmpty && joined.last.key == section.key) {
      joined.last.groups.addAll(section.groups);
    } else {
      joined.add(AlertSection(key: section.key, groups: [...section.groups]));
    }
  }
  return joined;
}

/// `PushPrefs`: what to be told about, and quiet hours.
class PushPrefs {
  const PushPrefs({
    this.likes = true,
    this.comments = true,
    this.follows = true,
    this.messages = true,
    this.groups = true,
    this.quiet = false,
    this.quietFrom = 23,
    this.quietTo = 7,
    this.tzOffset = 0,
  });

  factory PushPrefs.fromJson(Json json) {
    bool flag(String key, bool fallback) => json[key] is bool ? json[key] as bool : fallback;
    int hour(String key, int fallback) => json[key] is num ? (json[key] as num).toInt() : fallback;
    return PushPrefs(
      likes: flag('likes', true),
      comments: flag('comments', true),
      follows: flag('follows', true),
      messages: flag('messages', true),
      groups: flag('groups', true),
      quiet: flag('quiet', false),
      quietFrom: hour('quietFrom', 23),
      quietTo: hour('quietTo', 7),
      tzOffset: hour('tzOffset', 0),
    );
  }

  final bool likes;
  final bool comments;
  final bool follows;
  final bool messages;
  final bool groups;
  final bool quiet;
  final int quietFrom;
  final int quietTo;
  final int tzOffset;

  /// The switches in the website's order.
  static const kinds = ['messages', 'comments', 'likes', 'follows', 'groups'];

  bool kind(String name) => switch (name) {
        'messages' => messages,
        'comments' => comments,
        'likes' => likes,
        'follows' => follows,
        _ => groups,
      };

  Json toJson() => {
        'likes': likes,
        'comments': comments,
        'follows': follows,
        'messages': messages,
        'groups': groups,
        'quiet': quiet,
        'quietFrom': quietFrom,
        'quietTo': quietTo,
        'tzOffset': tzOffset,
      };

  PushPrefs copyWith(Json change) => PushPrefs.fromJson({...toJson(), ...change});
}
