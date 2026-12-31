import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../../compose/ui/edit_post_screen.dart';
import 'report_sheet.dart';

/// The website's long-press menu on a post (PeekMenu): Share, Copy link, Copy text, Edit post
/// (only when the server says canEdit), Delete (tap twice; only when it says canDelete), Report
/// (not on my own posts).
Future<void> showPostMenu(
  BuildContext context,
  Post post, {
  Future<void> Function()? onDelete,
  ValueChanged<Post>? onEdited,
}) {
  HapticFeedback.mediumImpact();
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    builder: (_) => _PostMenu(post: post, onDelete: onDelete, onEdited: onEdited, outer: context),
  );
}

/// The post's address on the website, for copying and sharing (the public address, ADR 0084).
String postLink(BuildContext context, String postId) => AppScope.of(context).site.link('/posts/$postId');

Future<void> copyAndSay(BuildContext context, String text, String said) async {
  await Clipboard.setData(ClipboardData(text: text));
  if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(said)));
}

/// The share button. Sending to people and groups is not in the app yet: the link can be copied.
Future<void> showShareSheet(BuildContext context, Post post) => showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (sheet) {
        final l = sheet.l;
        return SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsetsDirectional.only(start: RevoSpace.s4, bottom: RevoSpace.s2),
                child: Text(l.shareTitle, style: Theme.of(sheet).textTheme.titleLarge),
              ),
              ListTile(
                key: const Key('share.copy'),
                leading: const Icon(Icons.link),
                title: Text(l.shareCopy),
                onTap: () {
                  Navigator.of(sheet).pop();
                  copyAndSay(context, postLink(context, post.id), l.mobileLinkCopied);
                },
              ),
            ],
          ),
        );
      },
    );

class _PostMenu extends StatefulWidget {
  const _PostMenu({required this.post, required this.onDelete, required this.onEdited, required this.outer});

  final Post post;
  final Future<void> Function()? onDelete;
  final ValueChanged<Post>? onEdited;

  /// The card's context: still there after the menu closes.
  final BuildContext outer;

  @override
  State<_PostMenu> createState() => _PostMenuState();
}

class _PostMenuState extends State<_PostMenu> {
  bool _sure = false;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final post = widget.post;
    final outer = widget.outer;
    final onDelete = widget.onDelete;
    void close() => Navigator.of(context).pop();
    final body = post.body;
    return SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(
            key: const Key('menu.share'),
            leading: const Icon(Icons.send_outlined),
            title: Text(l.shareTitle),
            onTap: () {
              close();
              showShareSheet(outer, post);
            },
          ),
          ListTile(
            key: const Key('menu.copyLink'),
            leading: const Icon(Icons.link),
            title: Text(l.shareCopy),
            onTap: () {
              close();
              copyAndSay(outer, postLink(outer, post.id), l.mobileLinkCopied);
            },
          ),
          if (body != null && body.isNotEmpty)
            ListTile(
              key: const Key('menu.copyText'),
              leading: const Icon(Icons.copy),
              title: Text(l.peekCopyText),
              onTap: () {
                close();
                copyAndSay(outer, body, l.mobileTextCopied);
              },
            ),
          if (post.canEdit && widget.onEdited != null)
            ListTile(
              key: const Key('menu.edit'),
              leading: const Icon(Icons.edit_outlined),
              title: Text(l.mobileEditPost),
              onTap: () async {
                close();
                final edited =
                    await Navigator.of(outer).push<Post>(MaterialPageRoute(builder: (_) => EditPostScreen(post: post)));
                if (edited != null) widget.onEdited?.call(edited);
              },
            ),
          if (post.canDelete && onDelete != null)
            ListTile(
              key: const Key('menu.delete'),
              leading: Icon(Icons.delete_outline, color: c.danger),
              title: Text(_sure ? l.peekTapToDelete : l.postsDelete, style: TextStyle(color: c.danger)),
              onTap: () async {
                if (!_sure) {
                  unawaited(HapticFeedback.heavyImpact());
                  setState(() => _sure = true);
                  return;
                }
                close();
                try {
                  await onDelete();
                  if (outer.mounted) {
                    ScaffoldMessenger.of(outer).showSnackBar(SnackBar(content: Text(outer.l.mobileDeleted)));
                  }
                } on Object catch (error) {
                  if (outer.mounted) {
                    ScaffoldMessenger.of(outer).showSnackBar(SnackBar(content: Text(errorText(outer.l, error))));
                  }
                }
              },
            ),
          if (!post.mine)
            ListTile(
              key: const Key('menu.report'),
              leading: Icon(Icons.flag_outlined, color: c.danger),
              title: Text(l.reportReport, style: TextStyle(color: c.danger)),
              onTap: () {
                close();
                showReportSheet(outer, kind: 'post', targetId: post.id);
              },
            ),
        ],
      ),
    );
  }
}
