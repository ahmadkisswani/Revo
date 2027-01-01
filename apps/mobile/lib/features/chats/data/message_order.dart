import 'chat_models.dart';

/// A row in a thread: a day heading or a message.
sealed class ThreadEntry {
  const ThreadEntry();
}

class DayEntry extends ThreadEntry {
  const DayEntry(this.day);

  /// Midnight of the day, in the phone's time.
  final DateTime day;
}

class MessageEntry extends ThreadEntry {
  const MessageEntry(this.message);

  final ThreadMessage message;
}

int _compare(ThreadMessage a, ThreadMessage b) {
  final byTime = a.createdAt.compareTo(b.createdAt);
  if (byTime != 0) return byTime;
  // Not sent yet goes after sent ones of the same moment; then by id, so the order never jumps.
  if (a.pending != b.pending) return a.pending ? 1 : -1;
  return a.id.compareTo(b.id);
}

/// Adds [incoming] (a fresh page, a sent message, a live update) to [current]: one copy per id
/// (the newer copy wins), oldest first. Messages still on their way stay until they are sent.
List<ThreadMessage> mergeMessages(List<ThreadMessage> current, List<ThreadMessage> incoming) {
  final byId = <String, ThreadMessage>{for (final m in current) m.id: m};
  for (final m in incoming) {
    byId[m.id] = m;
  }
  return byId.values.toList()..sort(_compare);
}

/// The newest page from the server replaces what it covers: anything older than its first
/// message is kept (pages loaded before), anything in its time span that it no longer has was
/// unsent or removed and goes. Pending messages stay. [reachedStart]: the pages go back to the
/// chat's first message (no cursor left), so nothing older is kept either.
List<ThreadMessage> applyNewestPage(List<ThreadMessage> current, List<ThreadMessage> page, {bool reachedStart = false}) {
  if (page.isEmpty || reachedStart) return mergeMessages(current.where((m) => m.pending).toList(), page);
  final sorted = [...page]..sort(_compare);
  final from = sorted.first.createdAt;
  final kept = current.where((m) => m.pending || m.createdAt.isBefore(from));
  return mergeMessages(kept.toList(), sorted);
}

DateTime _day(DateTime at) {
  final local = at.toLocal();
  return DateTime(local.year, local.month, local.day);
}

/// The rows to draw: messages oldest first, with a day heading before each new day.
List<ThreadEntry> threadEntries(List<ThreadMessage> messages) {
  final entries = <ThreadEntry>[];
  DateTime? lastDay;
  for (final m in [...messages]..sort(_compare)) {
    final day = _day(m.createdAt);
    if (day != lastDay) {
      entries.add(DayEntry(day));
      lastDay = day;
    }
    entries.add(MessageEntry(m));
  }
  return entries;
}

/// How far [day] is from today, in the phone's time: 0 today, 1 yesterday, ...
int daysAgo(DateTime day, DateTime now) => (_day(now).difference(_day(day)).inHours / 24).round();
