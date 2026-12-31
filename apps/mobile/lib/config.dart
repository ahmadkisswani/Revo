import 'site.g.dart';

/// Where the app finds the API. CI passes `--dart-define=REVO_API=...` from config/site.json
/// (ADR 0084), so a new domain is a change of that file only. Staging is the default.
const String revoApiBase = String.fromEnvironment('REVO_API', defaultValue: siteStagingApiOrigin);
