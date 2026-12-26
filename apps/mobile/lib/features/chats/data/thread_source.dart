import '../../../api/live.dart';
import '../../market/data/market_repository.dart';
import 'chat_models.dart';
import 'chats_repository.dart';

/// What a thread screen shows, from either kind of conversation.
class ThreadSnapshot {
  const ThreadSnapshot({
    required this.other,
    required this.messages,
    this.status = 'open',
    this.needsAnswer = false,
    this.listingId,
    this.listingTitle,
    this.myRole,
    this.otherReadAt,
    this.unread = false,
  });

  final ChatPerson other;

  /// Oldest first.
  final List<ThreadMessage> messages;

  /// "open", "request" or "declined" (chats). Market conversations are always open.
  final String status;
  final bool needsAnswer;

  /// Market conversations: the listing it is about.
  final String? listingId;
  final String? listingTitle;
  final String? myRole;
  final DateTime? otherReadAt;
  final bool unread;
}

/// A conversation the thread screen can show: a chat (text, photos, voice, shares) or a Market
/// conversation about one listing (text). Both use the same screen.
abstract class ThreadSource {
  /// Photos can be sent (chats only; the Market API takes text).
  bool get canSendPhotos;

  Future<ThreadSnapshot> load();

  Future<void> markRead();

  Future<ThreadMessage> send(String text, List<OutgoingPhoto> photos);

  /// Accept or decline a message request (chats).
  Future<void> answer({required bool accept});

  /// A live signal that means this thread changed.
  bool isAbout(LiveSignal signal);
}

class ChatThreadSource implements ThreadSource {
  ChatThreadSource(this._chats, this.chatId);

  final ChatsRepository _chats;
  final String chatId;

  @override
  bool get canSendPhotos => true;

  @override
  Future<ThreadSnapshot> load() async {
    final page = await _chats.thread(chatId);
    return ThreadSnapshot(
      other: page.chat.other,
      messages: page.items,
      status: page.chat.status,
      needsAnswer: page.chat.needsAnswer,
      otherReadAt: page.otherReadAt,
      unread: page.chat.unread,
    );
  }

  @override
  Future<void> markRead() => _chats.markRead(chatId);

  @override
  Future<ThreadMessage> send(String text, List<OutgoingPhoto> photos) => _chats.send(chatId, text, photos);

  @override
  Future<void> answer({required bool accept}) => _chats.answer(chatId, accept: accept);

  @override
  bool isAbout(LiveSignal signal) =>
      (signal.type == 'chat' && signal.chatId == chatId) || signal.type == 'blocked' || signal.type == 'resync';
}

class MarketThreadSource implements ThreadSource {
  MarketThreadSource(this._market, this.conversationId);

  final MarketRepository _market;
  final String conversationId;

  @override
  bool get canSendPhotos => false;

  @override
  Future<ThreadSnapshot> load() async {
    final thread = await _market.thread(conversationId);
    final c = thread.conversation;
    return ThreadSnapshot(
      other: ChatPerson(id: c.other.id, name: c.other.name, avatarUrl: c.other.avatarUrl),
      messages: thread.messages.map(ThreadMessage.fromMarket).toList(),
      listingId: c.listingId,
      listingTitle: c.listingTitle,
    );
  }

  // Opening a Market conversation marks it read on the server.
  @override
  Future<void> markRead() async {}

  @override
  Future<ThreadMessage> send(String text, List<OutgoingPhoto> photos) async =>
      ThreadMessage.fromMarket(await _market.reply(conversationId, text));

  @override
  Future<void> answer({required bool accept}) async {}

  @override
  bool isAbout(LiveSignal signal) =>
      (signal.type == 'message' && signal.conversationId == conversationId) ||
      signal.type == 'blocked' ||
      signal.type == 'resync';
}
