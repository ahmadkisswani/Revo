import 'package:flutter_test/flutter_test.dart';
import 'package:revo/features/chats/data/chat_models.dart';
import 'package:revo/features/chats/data/message_order.dart';

ThreadMessage msg(String id, String at, {bool pending = false}) =>
    ThreadMessage(id: id, mine: false, body: id, createdAt: DateTime.parse(at), pending: pending);

List<String> ids(List<ThreadMessage> list) => list.map((m) => m.id).toList();

void main() {
  test('merge keeps one copy per id, oldest first, ties by id', () {
    final merged = mergeMessages(
      [msg('b', '2026-12-26T10:00:00Z'), msg('a', '2026-12-26T09:00:00Z')],
      [msg('c', '2026-12-26T10:00:00Z'), msg('a', '2026-12-26T09:00:00Z')],
    );
    expect(ids(merged), ['a', 'b', 'c']);
  });

  test('a message still on its way stays last among the same moment', () {
    final merged = mergeMessages(
      [msg('pending-0', '2026-12-26T10:00:00Z', pending: true)],
      [msg('z', '2026-12-26T10:00:00Z')],
    );
    expect(ids(merged), ['z', 'pending-0']);
  });

  test('the newest page replaces what it covers and keeps older pages and pending ones', () {
    final current = [
      msg('old', '2026-12-20T10:00:00Z'),
      msg('unsent', '2026-12-26T09:30:00Z'),
      msg('m1', '2026-12-26T09:00:00Z'),
      msg('pending-0', '2026-12-26T11:00:00Z', pending: true),
    ];
    final page = [msg('m2', '2026-12-26T10:00:00Z'), msg('m1', '2026-12-26T09:00:00Z')];
    expect(ids(applyNewestPage(current, page)), ['old', 'm1', 'm2', 'pending-0']);
  });

  test('pages back to the first message: an older message that is gone goes too', () {
    final current = [msg('old', '2026-12-20T10:00:00Z'), msg('m1', '2026-12-26T09:00:00Z')];
    expect(ids(applyNewestPage(current, [msg('m1', '2026-12-26T09:00:00Z')], reachedStart: true)), ['m1']);
  });

  test('an empty page leaves only pending messages', () {
    expect(ids(applyNewestPage([msg('x', '2026-12-26T09:00:00Z'), msg('p', '2026-12-26T09:00:00Z', pending: true)], [])),
        ['p']);
  });

  test('a day heading before each new day', () {
    final entries = threadEntries([
      msg('c', '2026-12-26T08:00:00Z'),
      msg('a', '2026-12-24T08:00:00Z'),
      msg('b', '2026-12-24T09:00:00Z'),
    ]);
    expect(
      entries.map((e) => switch (e) {
            DayEntry(:final day) => 'day ${day.day}',
            MessageEntry(:final message) => message.id,
          }),
      ['day 24', 'a', 'b', 'day 26', 'c'],
    );
  });

  test('days ago by the phone calendar', () {
    final now = DateTime(2026, 12, 26, 0, 30);
    expect(daysAgo(DateTime(2026, 12, 26, 0, 1), now), 0);
    expect(daysAgo(DateTime(2026, 12, 25, 23, 59), now), 1);
    expect(daysAgo(DateTime(2026, 12, 19, 12), now), 7);
  });
}
