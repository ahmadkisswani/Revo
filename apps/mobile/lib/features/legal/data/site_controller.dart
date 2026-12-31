import 'package:flutter/foundation.dart';

import '../../../api/api_client.dart';
import '../../../site.g.dart';

/// Revo's company name, contact email and public address (ADR 0084). They come from GET /config
/// (cached for the app's life); until it answers, the values of config/site.json for this build's
/// API stand in. Nothing of these is typed into the app.
class SiteController extends ChangeNotifier {
  SiteController(this._client) : _value = fallbackFor(_client.origin);

  final ApiClient _client;
  SiteSettings _value;
  Future<void>? _loading;

  SiteSettings get value => _value;

  /// The settings from config/site.json whose API is [apiOrigin]; for another API (local
  /// development, tests) staging's name and email, with that API's own address.
  static SiteSettings fallbackFor(String apiOrigin) {
    for (final site in const [siteStaging, siteProduction]) {
      if (site.apiOrigin == apiOrigin) return site;
    }
    return SiteSettings(
      companyName: siteStaging.companyName,
      contactEmail: siteStaging.contactEmail,
      publicOrigin: apiOrigin,
      apiOrigin: apiOrigin,
    );
  }

  /// Asks GET /config once; a failure keeps the stand-in values and is tried again next time.
  Future<void> load() => _loading ??= _load();

  Future<void> _load() async {
    try {
      final json = await _client.getJson('/config');
      String pick(String key, String old) {
        final value = json[key];
        return value is String && value.trim().isNotEmpty ? value.trim() : old;
      }

      _value = SiteSettings(
        companyName: pick('companyName', _value.companyName),
        contactEmail: pick('contactEmail', _value.contactEmail),
        publicOrigin: pick('publicOrigin', _value.publicOrigin),
        apiOrigin: pick('apiOrigin', _value.apiOrigin),
      );
      notifyListeners();
    } on Object {
      _loading = null;
    }
  }

  /// A link people can open: a shared post, listing or profile.
  String link(String path) => '${_value.publicOrigin}$path';
}

