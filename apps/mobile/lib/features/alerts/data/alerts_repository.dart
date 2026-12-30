import '../../../api/api_client.dart';
import 'alert_models.dart';

/// Talks to /alerts and /push. Folding, sections, days and who may be told are the API's
/// (ADR 0032, 0055, 0080).
class AlertsRepository {
  AlertsRepository(this._client);

  final ApiClient _client;

  Future<AlertSectionPage> sections({String? cursor}) async => AlertSectionPage.fromJson(
        await _client.getJson('/alerts/sections', query: {if (cursor != null) 'cursor': cursor}),
      );

  Future<int> unread() async {
    final count = (await _client.getJson('/alerts/unread'))['count'];
    return count is num ? count.toInt() : 0;
  }

  Future<void> markAllRead() => _client.send('POST', '/alerts/read');

  Future<PushPrefs> pushPrefs() async => PushPrefs.fromJson(await _client.getJson('/push/settings'));

  Future<PushPrefs> savePushPrefs(PushPrefs prefs) async {
    final json = await _client.send('PUT', '/push/settings', data: prefs.toJson());
    return json is Map<String, dynamic> ? PushPrefs.fromJson(json) : prefs;
  }

  /// Whether this phone gets pushes for this account.
  Future<bool> deviceOn() async => (await _client.getJson('/push/device'))['on'] == true;

  Future<void> saveDevice(String platform, String token) =>
      _client.send('PUT', '/push/device', data: {'platform': platform, 'token': token});

  Future<void> removeDevice() => _client.send('DELETE', '/push/device');
}
