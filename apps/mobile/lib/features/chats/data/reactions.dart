import 'chat_models.dart';

/// My reaction changed, shown straight away like the website's useReact: a chat has two
/// people, so every reaction not from [otherId] is mine. The server's copy replaces it after.
ThreadMessage applyMyReaction(ThreadMessage message, String otherId, String? emoji) => message.withReactions(
      [
        ...message.reactions.where((r) => r.accountId == otherId),
        if (emoji != null) ChatReaction(emoji, ''),
      ],
      emoji,
    );

/// The reaction chip under a message: each emoji once, and how many when more than one
/// (the website's msg__reactions).
({String emojis, int count}) reactionSummary(List<ChatReaction> reactions) {
  final seen = <String>[];
  for (final r in reactions) {
    if (!seen.contains(r.emoji)) seen.add(r.emoji);
  }
  return (emojis: seen.join(), count: reactions.length);
}
