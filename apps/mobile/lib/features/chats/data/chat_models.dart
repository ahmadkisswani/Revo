// Chats and the Inbox, as packages/contracts describes them (ChatSummary, ChatMessage,
// ChatMedia, ChatThread, Inbox, Conversation). Keep the field names in step.

import '../../../api/models.dart';

String _s(Object? v) => v is String ? v : '';
String? _sn(Object? v) => v is String ? v : null;
int? _in(Object? v) => v is num ? v.toInt() : null;
bool _b(Object? v) => v == true;
Json _m(Object? v) => v is Map<String, dynamic> ? v : const {};
List<Json> _l(Object? v) => v is List ? v.whereType<Map<String, dynamic>>().toList() : const [];
DateTime _t(Object? v) => DateTime.tryParse(_s(v)) ?? DateTime.fromMillisecondsSinceEpoch(0, isUtc: true);

/// The other person in a chat. An empty name: the account was deleted (ADR 0043).
class ChatPerson {
  const ChatPerson({required this.id, required this.name, this.avatarUrl});

  factory ChatPerson.fromJson(Json json) =>
      ChatPerson(id: _s(json['id']), name: _s(json['name']), avatarUrl: _sn(json['avatarUrl']));

  final String id;
  final String name;
  final String? avatarUrl;

  bool get deleted => name.isEmpty;
}

/// `ChatSummary`: one chat in the list.
class ChatSummary {
  const ChatSummary({
    required this.id,
    required this.other,
    required this.status,
    required this.needsAnswer,
    required this.lastAt,
    required this.preview,
    required this.lastFromMe,
    required this.unread,
  });

  factory ChatSummary.fromJson(Json json) => ChatSummary(
        id: _s(json['id']),
        other: ChatPerson.fromJson(_m(json['with'])),
        status: _s(json['status']),
        needsAnswer: _b(json['needsAnswer']),
        lastAt: _t(json['lastAt']),
        preview: _s(json['preview']),
        lastFromMe: _b(json['lastFromMe']),
        unread: _b(json['unread']),
      );

  final String id;
  final ChatPerson other;

  /// "open", "request" or "declined".
  final String status;
  final bool needsAnswer;
  final DateTime lastAt;

  /// The text, or a marker: [voice] [photo] [post] [listing] [gif] [removed].
  final String preview;
  final bool lastFromMe;
  final bool unread;
}

/// `Conversation` with the list fields: a buyer and a seller about one listing.
class MarketChatSummary {
  const MarketChatSummary({
    required this.id,
    required this.listingId,
    required this.listingTitle,
    required this.other,
    required this.myRole,
    required this.lastBody,
    required this.lastFromMe,
    required this.lastAt,
    required this.unread,
  });

  factory MarketChatSummary.fromJson(Json json) {
    final last = _m(json['lastMessage']);
    return MarketChatSummary(
      id: _s(json['id']),
      listingId: _s(json['listingId']),
      listingTitle: _s(json['listingTitle']),
      other: ChatPerson.fromJson(_m(json['with'])),
      myRole: _s(json['myRole']),
      lastBody: _s(last['body']),
      lastFromMe: _b(last['fromMe']),
      lastAt: _t(last['at']),
      unread: _b(json['unread']),
    );
  }

  final String id;
  final String listingId;
  final String listingTitle;
  final ChatPerson other;

  /// "buyer" or "seller".
  final String myRole;
  final String lastBody;
  final bool lastFromMe;
  final DateTime lastAt;
  final bool unread;
}

/// One row of the Inbox: a chat or a Market conversation (`InboxItem`).
class InboxItem {
  const InboxItem.chat(ChatSummary this.chat) : market = null;
  const InboxItem.market(MarketChatSummary this.market) : chat = null;

  final ChatSummary? chat;
  final MarketChatSummary? market;

  static InboxItem? fromJson(Json json) => switch (json['type']) {
        'chat' => InboxItem.chat(ChatSummary.fromJson(_m(json['chat']))),
        'market' => InboxItem.market(MarketChatSummary.fromJson(_m(json['conversation']))),
        _ => null,
      };

  String get key => chat != null ? 'chat-${chat!.id}' : 'market-${market!.id}';
  ChatPerson get other => chat?.other ?? market!.other;
  DateTime get lastAt => chat?.lastAt ?? market!.lastAt;
  bool get unread => chat?.unread ?? market!.unread;
}

/// GET /inbox: merged and ordered by the server, unread counted by the server.
class InboxData {
  const InboxData({required this.items, required this.unreadCount, required this.requestCount, required this.requests});

  factory InboxData.fromJson(Json json) {
    final requests = _m(json['requests']);
    return InboxData(
      items: _l(json['items']).map(InboxItem.fromJson).whereType<InboxItem>().toList(),
      unreadCount: _in(json['unreadCount']) ?? 0,
      requestCount: _in(requests['count']) ?? 0,
      requests: _l(requests['preview']).map(ChatSummary.fromJson).toList(),
    );
  }

  static const empty = InboxData(items: [], unreadCount: 0, requestCount: 0, requests: []);

  final List<InboxItem> items;
  final int unreadCount;
  final int requestCount;
  final List<ChatSummary> requests;
}

/// `ChatMedia`.
class ChatMedia {
  const ChatMedia({required this.kind, required this.url, this.id, this.ms, this.width, this.height, this.peaks = const []});

  factory ChatMedia.fromJson(Json json) => ChatMedia(
        kind: _s(json['kind']),
        url: _s(json['url']),
        id: _sn(json['id']),
        ms: _in(json['ms']),
        width: _in(json['width']),
        height: _in(json['height']),
        peaks: json['peaks'] is List ? (json['peaks'] as List<dynamic>).whereType<num>().map((n) => n.toInt()).toList() : const [],
      );

  /// "photo", "voice", "gif", "post" or "listing".
  final String kind;
  final String url;
  final String? id;
  final int? ms;
  final int? width;
  final int? height;
  final List<int> peaks;
}

/// One reaction on a chat message: who and which emoji (one each, ADR 0037).
class ChatReaction {
  const ChatReaction(this.emoji, this.accountId);

  factory ChatReaction.fromJson(Json json) => ChatReaction(_s(json['emoji']), _s(json['accountId']));

  final String emoji;
  final String accountId;
}

/// One message in a thread, for chats and Market conversations alike.
class ThreadMessage {
  const ThreadMessage({
    required this.id,
    required this.mine,
    required this.body,
    required this.createdAt,
    this.media = const [],
    this.pending = false,
    this.reactions = const [],
    this.myReaction,
  });

  /// `ChatMessage` from /chats.
  factory ThreadMessage.fromChatJson(Json json) => ThreadMessage(
        id: _s(json['id']),
        mine: _b(json['mine']),
        body: _s(json['body']),
        createdAt: _t(json['createdAt']),
        media: _l(json['media']).map(ChatMedia.fromJson).toList(),
        reactions: _l(json['reactions']).map(ChatReaction.fromJson).toList(),
        myReaction: _sn(json['myReaction']),
      );

  /// `Message` from /market/conversations.
  factory ThreadMessage.fromMarket(ChatMessage message) =>
      ThreadMessage(id: message.id, mine: message.fromMe, body: message.body, createdAt: message.createdAt);

  final String id;
  final bool mine;
  final String body;
  final DateTime createdAt;
  final List<ChatMedia> media;

  /// Shown while it is on its way.
  final bool pending;

  /// Who reacted with what (chats only).
  final List<ChatReaction> reactions;

  /// My own reaction, or null.
  final String? myReaction;

  /// "[removed]": taken down by moderation (the website shows a note instead of the text).
  bool get removed => body == '[removed]';

  ThreadMessage withReactions(List<ChatReaction> reactions, String? myReaction) => ThreadMessage(
        id: id,
        mine: mine,
        body: body,
        createdAt: createdAt,
        media: media,
        pending: pending,
        reactions: reactions,
        myReaction: myReaction,
      );
}

/// `ChatThread`: the newest page of a chat, oldest first.
class ChatThreadPage {
  const ChatThreadPage({required this.chat, required this.items, required this.nextCursor, required this.otherReadAt});

  factory ChatThreadPage.fromJson(Json json) => ChatThreadPage(
        chat: ChatSummary.fromJson(_m(json['chat'])),
        items: _l(json['items']).map(ThreadMessage.fromChatJson).toList(),
        nextCursor: _sn(json['nextCursor']),
        otherReadAt: DateTime.tryParse(_s(json['otherReadAt'])),
      );

  final ChatSummary chat;
  final List<ThreadMessage> items;
  final String? nextCursor;
  final DateTime? otherReadAt;
}

/// `Gif` from /gifs (GIPHY through Revo, ADR 0034).
class Gif {
  const Gif({required this.id, required this.url, required this.previewUrl, this.width = 0, this.height = 0, this.title = ''});

  factory Gif.fromJson(Json json) => Gif(
        id: _s(json['id']),
        url: _s(json['url']),
        previewUrl: _s(json['previewUrl']),
        width: _in(json['width']) ?? 0,
        height: _in(json['height']) ?? 0,
        title: _s(json['title']),
      );

  final String id;
  final String url;
  final String previewUrl;
  final int width;
  final int height;
  final String title;
}

/// One page of GIF search. `enabled` false: GIFs are off on the server (no key).
class GifPage {
  const GifPage({required this.enabled, required this.items, required this.next});

  factory GifPage.fromJson(Json json) => GifPage(
        enabled: json['enabled'] != false,
        items: _l(json['items']).map(Gif.fromJson).toList(),
        next: _in(json['next']),
      );

  final bool enabled;
  final List<Gif> items;
  final int? next;
}
