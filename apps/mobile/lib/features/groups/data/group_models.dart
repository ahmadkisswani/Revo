import '../../../api/models.dart';

String _s(Object? v) => v is String ? v : '';
String? _sn(Object? v) => v is String && v.isNotEmpty ? v : null;
bool _b(Object? v) => v == true;
int _i(Object? v) => v is num ? v.toInt() : 0;

/// `Group.me`: me in this group (packages/contracts Group). null: I'm not in it.
class GroupMe {
  const GroupMe({required this.role, required this.status, this.muted = false, this.canModerate = false});

  factory GroupMe.fromJson(Json json) => GroupMe(
        role: _s(json['role']),
        status: _s(json['status']),
        muted: _b(json['muted']),
        canModerate: _b(json['canModerate']),
      );

  /// "owner", "moderator" or "member".
  final String role;

  /// "active", "pending", "invited" or "banned".
  final String status;
  final bool muted;
  final bool canModerate;
}

/// `Group` (ADR 0030).
class Group {
  const Group({
    required this.id,
    required this.name,
    required this.about,
    required this.rules,
    required this.make,
    required this.model,
    required this.isPublic,
    required this.photoUrl,
    required this.memberCount,
    required this.me,
    required this.canRead,
  });

  factory Group.fromJson(Json json) => Group(
        id: _s(json['id']),
        name: _s(json['name']),
        about: _s(json['about']),
        rules: _s(json['rules']),
        make: _sn(json['make']),
        model: _sn(json['model']),
        isPublic: json['visibility'] != 'private',
        photoUrl: _sn(json['photoUrl']),
        memberCount: _i(json['memberCount']),
        me: json['me'] is Map<String, dynamic> ? GroupMe.fromJson(json['me'] as Json) : null,
        canRead: _b(json['canRead']),
      );

  final String id;
  final String name;
  final String about;
  final String rules;
  final String? make;
  final String? model;
  final bool isPublic;
  final String? photoUrl;
  final int memberCount;
  final GroupMe? me;

  /// Whether I can see its posts and members (public, or I'm a member).
  final bool canRead;

  bool get isActive => me?.status == 'active';
  bool get canModerate => me?.canModerate == true;

  /// "MAKE MODEL", like the website's header.
  String? get car {
    final words = [make, model].whereType<String>().join(' ');
    return words.isEmpty ? null : words.toUpperCase();
  }
}

List<Group> groupsFromJson(Object? value) => value is List
    ? value.whereType<Map<String, dynamic>>().map(Group.fromJson).toList()
    : const [];

/// `GroupMember`, with the actions the server says I may take on them (ADR 0054).
class GroupMember {
  const GroupMember({required this.id, required this.name, this.avatarUrl, required this.role, this.actions = const []});

  factory GroupMember.fromJson(Json json) => GroupMember(
        id: _s(json['id']),
        name: _s(json['name']),
        avatarUrl: _sn(json['avatarUrl']),
        role: _s(json['role']),
        actions: json['actions'] is List ? (json['actions'] as List).whereType<String>().toList() : const [],
      );

  final String id;
  final String name;
  final String? avatarUrl;
  final String role;
  final List<String> actions;
}

List<GroupMember> membersFromJson(Object? value) => value is List
    ? value.whereType<Map<String, dynamic>>().map(GroupMember.fromJson).toList()
    : const [];
