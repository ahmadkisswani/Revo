import 'dart:convert';

import '../../../api/api_client.dart';
import '../../../api/models.dart';

String _s(Object? v) => v is String ? v : '';
String? _sn(Object? v) => v is String ? v : null;
List<Json> _l(Object? v) => v is List ? v.whereType<Json>().toList() : const [];

/// One decision on my standing page (the website's MyStanding, ADR 0067). Never who reported.
class StandingDecision {
  const StandingDecision({
    required this.id,
    required this.source,
    required this.kind,
    required this.outcome,
    required this.rule,
    required this.category,
    required this.decidedAt,
    required this.undone,
    required this.canAppeal,
    required this.excerpt,
  });

  factory StandingDecision.fromJson(Json json) => StandingDecision(
        id: _s(json['id']),
        source: _s(json['source']),
        kind: _s(json['kind']),
        outcome: _s(json['outcome']),
        rule: _s(json['rule']),
        category: _sn(json['category']),
        decidedAt: DateTime.tryParse(_s(json['decidedAt'])) ?? DateTime.now(),
        undone: json['undone'] == true,
        canAppeal: json['canAppeal'] == true,
        excerpt: _sn(json['excerpt']),
      );

  final String id;
  final String source;
  final String kind;
  final String outcome;
  final String rule;
  final String? category;
  final DateTime decidedAt;
  final bool undone;
  final bool canAppeal;
  final String? excerpt;
}

/// GET /people/me/standing. The server decides everything here; the app only shows it.
class Standing {
  const Standing({
    required this.decisions,
    required this.strikes30,
    required this.suspendedUntil,
    required this.next,
    required this.appealOpen,
  });

  factory Standing.fromJson(Json json) => Standing(
        decisions: _l(json['decisions']).map(StandingDecision.fromJson).toList(),
        strikes30: json['strikes30'] is num ? (json['strikes30'] as num).toInt() : 0,
        suspendedUntil: _sn(json['suspendedUntil']),
        next: _s(json['next']),
        appealOpen: json['appealOpen'] == true,
      );

  final List<StandingDecision> decisions;
  final int strikes30;
  final String? suspendedUntil;
  final String next;
  final bool appealOpen;
}

/// My shared-links answer (ADR 0073): off until I say yes; the server keeps the text version.
class PublicLinksSetting {
  const PublicLinksSetting({required this.allowed, required this.decidedAt, required this.askNow});

  factory PublicLinksSetting.fromJson(Json json) => PublicLinksSetting(
        allowed: json['allowed'] == true,
        decidedAt: DateTime.tryParse(_s(json['decidedAt'])),
        askNow: json['askNow'] == true,
      );

  final bool allowed;
  final DateTime? decidedAt;
  final bool askNow;
}

/// One place I am signed in (GET /auth/devices).
class SignedInDevice {
  const SignedInDevice({
    required this.id,
    required this.name,
    required this.app,
    required this.current,
    required this.lastSeenAt,
  });

  factory SignedInDevice.fromJson(Json json) => SignedInDevice(
        id: _s(json['id']),
        name: _s(json['name']),
        app: json['app'] == true,
        current: json['current'] == true,
        lastSeenAt: DateTime.tryParse(_s(json['lastSeenAt'])),
      );

  final String id;
  final String name;
  final bool app;
  final bool current;
  final DateTime? lastSeenAt;
}

/// "About you" (ADR 0039): saved details and Revo's suggestions for empty ones.
class AboutYouDetails {
  const AboutYouDetails({required this.details, required this.suggested});

  factory AboutYouDetails.fromJson(Json json) => AboutYouDetails(
        details: json['details'] is Json ? json['details'] as Json : const {},
        suggested: json['suggested'] is Json ? json['suggested'] as Json : const {},
      );

  final Json details;
  final Json suggested;

  String? get country => _sn(details['country']);
  String? get city => _sn(details['city']);
  int? get birthYear => details['birthYear'] is num ? (details['birthYear'] as num).toInt() : null;
  String? get gender => _sn(details['gender']);
  String? get timeZone => _sn(details['timeZone']);
  bool get suggestions => details['suggestions'] == true;
  bool get partners => details['partners'] == true;
  String? get suggestedCountry => _sn(suggested['country']);
  String? get suggestedCity => _sn(suggested['city']);
  String? get suggestedTimeZone => _sn(suggested['timeZone']);
}

/// Settings and safety: the same /api/v1 calls as the website's Settings.
class SettingsRepository {
  SettingsRepository(this._client);

  final ApiClient _client;

  Future<Standing> standing() async => Standing.fromJson(await _client.getJson('/people/me/standing'));

  /// "open", "rejected", "accepted" or null (no appeal).
  Future<String?> myAppealStatus() async {
    final appeal = (await _client.getJson('/appeals/mine'))['appeal'];
    return appeal is Json ? _sn(appeal['status']) : null;
  }

  Future<void> appeal(String text, {String? decisionId}) =>
      _client.send('POST', '/appeals', data: {'text': text, if (decisionId != null) 'decisionId': decisionId});

  Future<PublicLinksSetting> publicLinks() async =>
      PublicLinksSetting.fromJson(await _client.getJson('/people/me/public-links'));

  Future<PublicLinksSetting> setPublicLinks(bool allowed) async =>
      PublicLinksSetting.fromJson(await _client.putJson('/people/me/public-links', {'allowed': allowed}));

  Future<List<SignedInDevice>> devices() async =>
      _l((await _client.getJson('/auth/devices'))['devices']).map(SignedInDevice.fromJson).toList();

  Future<void> revokeDevice(String id) => _client.send('DELETE', '/auth/devices/${Uri.encodeComponent(id)}');

  Future<List<String>> interests() async =>
      ((await _client.getJson('/foryou/interests'))['interests'] as List? ?? const []).whereType<String>().toList();

  Future<void> resetInterests() => _client.send('DELETE', '/foryou/interests');

  Future<AboutYouDetails> details() async => AboutYouDetails.fromJson(await _client.getJson('/people/me/details'));

  Future<AboutYouDetails> saveDetails(Json input) async =>
      AboutYouDetails.fromJson(await _client.putJson('/people/me/details', input));

  Future<List<PersonSummary>> blocked() async =>
      _l((await _client.getJson('/people/me/blocked'))['people']).map(PersonSummary.fromJson).toList();

  Future<void> sendDeleteCode() => _client.send('POST', '/auth/delete/code');

  /// Returns the day the account is deleted for good.
  Future<DateTime> deleteAccount(String code) async =>
      DateTime.tryParse(_s((await _client.postJson('/auth/delete', {'code': code}))['deleteAfter'])) ?? DateTime.now();

  /// Download my data (ADR 0042): the same JSON file as the website.
  Future<String> exportData() async {
    final data = await _client.send('GET', '/people/me/export');
    return data is String ? data : const JsonEncoder.withIndent('  ').convert(data);
  }
}
