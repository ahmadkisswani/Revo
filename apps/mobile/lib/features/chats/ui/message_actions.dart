import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../data/chat_models.dart';
import '../data/chats_repository.dart';

/// What was picked in the message sheet.
sealed class MessageAction {
  const MessageAction();
}

class ReactAction extends MessageAction {
  const ReactAction(this.emoji);

  /// Null: take my reaction back.
  final String? emoji;
}

class UnsendAction extends MessageAction {
  const UnsendAction();
}

/// Long-press on a message (the website's MessageActions): the six reactions on top (tap
/// mine again to take it back), then Copy, and Unsend for my own messages.
Future<MessageAction?> showMessageActions(BuildContext context, ThreadMessage message) =>
    showModalBottomSheet<MessageAction>(
      context: context,
      showDragHandle: true,
      builder: (_) => MessageActionsSheet(message: message),
    );

class MessageActionsSheet extends StatelessWidget {
  const MessageActionsSheet({super.key, required this.message});

  final ThreadMessage message;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final text = message.removed ? '' : message.body;
    return SafeArea(
      child: Column(
        key: const Key('msg.actions'),
        mainAxisSize: MainAxisSize.min,
        children: [
          Semantics(
            label: l.msgReact,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s4),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                children: [
                  for (final emoji in chatReactions)
                    _Emoji(
                      key: Key('msg.react.$emoji'),
                      emoji: emoji,
                      selected: message.myReaction == emoji,
                      onTap: () => Navigator.of(context).pop(ReactAction(message.myReaction == emoji ? null : emoji)),
                    ),
                ],
              ),
            ),
          ),
          const SizedBox(height: RevoSpace.s2),
          if (text.isNotEmpty)
            ListTile(
              key: const Key('msg.copy'),
              leading: const Icon(Icons.copy_rounded),
              title: Text(l.msgCopy),
              onTap: () {
                Clipboard.setData(ClipboardData(text: text));
                Navigator.of(context).pop();
              },
            ),
          if (message.mine)
            ListTile(
              key: const Key('msg.unsend'),
              leading: Icon(Icons.undo_rounded, color: c.danger),
              title: Text(l.msgUnsend, style: TextStyle(color: c.danger)),
              onTap: () => Navigator.of(context).pop(const UnsendAction()),
            ),
          const SizedBox(height: RevoSpace.s2),
        ],
      ),
    );
  }
}

class _Emoji extends StatelessWidget {
  const _Emoji({super.key, required this.emoji, required this.selected, required this.onTap});

  final String emoji;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    return Semantics(
      button: true,
      selected: selected,
      label: emoji,
      child: InkWell(
        customBorder: const CircleBorder(),
        onTap: onTap,
        child: Container(
          width: 48,
          height: 48,
          alignment: Alignment.center,
          decoration: BoxDecoration(shape: BoxShape.circle, color: selected ? c.tintStrong : null),
          child: Text(emoji, style: const TextStyle(fontSize: RevoText.xl)),
        ),
      ),
    );
  }
}
