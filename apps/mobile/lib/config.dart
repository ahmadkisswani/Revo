/// Where the app finds the API. Change it with
/// `--dart-define=REVO_API=https://...` (no trailing slash). Staging is the default.
const String revoApiBase = String.fromEnvironment(
  'REVO_API',
  defaultValue: 'https://revo-staging.ahmadkisswanisite.workers.dev',
);
