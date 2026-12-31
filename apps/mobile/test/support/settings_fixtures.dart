import 'fake_api.dart';

/// GET /people/me/standing: one strike from a report (can be appealed), one photo decision a
/// person will look at (A4), and one undone warning.
Map<String, Object?> standingJson({bool appealOpen = false}) => {
      'strikes30': 1,
      'suspendedUntil': null,
      'next': 'warning',
      'appealOpen': appealOpen,
      'decisions': [
        {
          'id': 'd1',
          'source': 'report',
          'kind': 'comment',
          'outcome': 'strike',
          'rule': 'R3-strike',
          'category': 'harassment',
          'decidedAt': '2026-12-20T10:00:00Z',
          'until': null,
          'undone': false,
          'canAppeal': true,
          'excerpt': 'You drive like my grandmother',
        },
        {
          'id': 'd2',
          'source': 'report',
          'kind': 'post',
          'outcome': 'referred',
          'rule': 'A4-human',
          'category': 'spam',
          'decidedAt': '2026-12-18T10:00:00Z',
          'until': null,
          'undone': false,
          'canAppeal': false,
          'excerpt': null,
        },
        {
          'id': 'd3',
          'source': 'undo',
          'kind': 'post',
          'outcome': 'warned',
          'rule': 'U1-undo',
          'category': 'words',
          'decidedAt': '2026-11-02T10:00:00Z',
          'until': null,
          'undone': true,
          'canAppeal': false,
          'excerpt': 'تجربة',
        },
      ],
    };

Map<String, Object?> linksJson({bool allowed = false, bool askNow = false, String? decidedAt}) => {
      'allowed': allowed,
      'asked': decidedAt != null,
      'decidedAt': decidedAt,
      'version': decidedAt == null ? null : 2,
      'askNow': askNow,
    };

Map<String, Object?> devicesJson() => {
      'devices': [
        {'id': 's1', 'name': 'Test phone', 'app': true, 'current': true, 'createdAt': '2026-12-01T10:00:00Z', 'lastSeenAt': '2026-12-26T11:00:00Z'},
        {'id': 's2', 'name': 'Chrome on Windows', 'app': false, 'current': false, 'createdAt': '2026-11-01T10:00:00Z', 'lastSeenAt': '2026-12-24T09:00:00Z'},
        {'id': 's3', 'name': 'Pixel 8', 'app': true, 'current': false, 'createdAt': '2026-10-01T10:00:00Z', 'lastSeenAt': '2026-12-10T09:00:00Z'},
      ],
    };

Map<String, Object?> detailsJson() => {
      'details': {
        'country': null,
        'city': null,
        'birthYear': 1990,
        'gender': null,
        'language': 'en',
        'timeZone': 'Asia/Amman',
        'suggestions': true,
        'partners': false,
        'promptDismissed': false,
      },
      'suggested': {'country': 'JO', 'city': 'Amman', 'timeZone': 'Asia/Amman'},
    };

/// Everything the Settings screens load.
Map<String, FakeHandler> settingsRoutes({bool askNow = false}) => {
      'GET /people/me/standing': (_, __) => FakeResponse(200, standingJson()),
      'GET /appeals/mine': (_, __) => const FakeResponse(200, {'appeal': null}),
      'GET /people/me/public-links': (_, __) => FakeResponse(200, linksJson(askNow: askNow)),
      'GET /auth/devices': (_, __) => FakeResponse(200, devicesJson()),
      'GET /foryou/interests': (_, __) => const FakeResponse(200, {
            'interests': ['toyota', 'track days', 'jdm', 'دريفت'],
          }),
      'GET /people/me/details': (_, __) => FakeResponse(200, detailsJson()),
      'GET /people/me/blocked': (_, __) => const FakeResponse(200, {
            'people': [
              {'id': 'u-sami', 'username': 'sami', 'displayName': 'Sami Nasser'},
            ],
          }),
    };
