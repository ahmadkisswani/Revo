import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:revo/api/live.dart';
import 'package:revo/features/chats/data/chats_repository.dart';
import 'package:revo/features/chats/data/inbox_controller.dart';

import '../support/chat_fixtures.dart';
import '../support/fake_api.dart';
import '../support/test_app.dart';

void main() {
  test('a load still running at sign-out is dropped: the last person\'s Inbox never comes back', () async {
    final answer = Completer<FakeResponse>();
    var calls = 0;
    final api = FakeApi({
      'GET /inbox': (_, __) {
        calls++;
        return calls == 1 ? answer.future : FakeResponse(200, inboxJson);
      },
    });
    final services = await makeServices(api);
    final signals = StreamController<LiveSignal>.broadcast();
    final inbox = InboxController(ChatsRepository(services.client), signals.stream);

    final first = inbox.load();
    await Future<void>.delayed(Duration.zero);
    inbox.clear(); // signed out while the Inbox was loading
    answer.complete(FakeResponse(200, inboxJson));
    await first;
    expect(inbox.data, isNull);
    expect(inbox.loading, isFalse);

    // The next person's load is not blocked by the dropped one.
    await inbox.load();
    expect(inbox.data, isNotNull);
    expect(calls, 2);

    inbox.dispose();
    await signals.close();
  });
}
