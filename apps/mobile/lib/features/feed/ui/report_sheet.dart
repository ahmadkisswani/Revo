import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../l10n/gen/app_localizations.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../data/feed_repository.dart';

/// The website's ReportSheet: why it breaks the rules, an optional note, Send (ADR 0031).
Future<void> showReportSheet(BuildContext context, {required String kind, required String targetId}) =>
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => ReportSheet(kind: kind, targetId: targetId),
    );

String reportReasonText(AppLocalizations l, String reason) => switch (reason) {
      'spam' => l.reportReasonSpam,
      'hate' => l.reportReasonHate,
      'harassment' => l.reportReasonHarassment,
      'sexual' => l.reportReasonSexual,
      'violence' => l.reportReasonViolence,
      'scam' => l.reportReasonScam,
      _ => l.reportReasonOther,
    };

class ReportSheet extends StatefulWidget {
  const ReportSheet({super.key, required this.kind, required this.targetId});

  final String kind;
  final String targetId;

  @override
  State<ReportSheet> createState() => _ReportSheetState();
}

class _ReportSheetState extends State<ReportSheet> {
  final _note = TextEditingController();
  String? _reason;
  bool _sending = false;
  bool _failed = false;
  bool _sent = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final reason = _reason;
    if (reason == null) return;
    setState(() {
      _sending = true;
      _failed = false;
    });
    try {
      await ReportRepository(AppScope.of(context).client)
          .report(kind: widget.kind, targetId: widget.targetId, reason: reason, note: _note.text.trim());
      if (mounted) setState(() => _sent = true);
    } on Object {
      if (mounted) setState(() => _failed = true);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final theme = Theme.of(context);
    final close = Navigator.of(context).pop;
    final title = switch (widget.kind) {
      'group' => l.reportTitleGroup,
      'person' => l.reportTitlePerson,
      _ => l.reportTitlePost,
    };
    return Padding(
      padding: EdgeInsets.fromLTRB(
          RevoSpace.s4, 0, RevoSpace.s4, RevoSpace.s4 + MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        child: _sent
            ? Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(l.reportThanks, style: theme.textTheme.titleLarge),
                  const SizedBox(height: RevoSpace.s2),
                  Text(l.reportThanksText, style: theme.textTheme.bodyMedium),
                  const SizedBox(height: RevoSpace.s4),
                  OutlinedButton(key: const Key('report.done'), onPressed: close, child: Text(l.appDone)),
                ],
              )
            : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(title, style: theme.textTheme.titleLarge),
                  const SizedBox(height: RevoSpace.s3),
                  Text(l.reportWhy, style: theme.textTheme.titleSmall),
                  RadioGroup<String>(
                    groupValue: _reason,
                    onChanged: (value) => setState(() => _reason = value),
                    child: Column(
                      children: [
                        for (final reason in reportReasons)
                          RadioListTile<String>(
                            key: Key('report.$reason'),
                            contentPadding: EdgeInsets.zero,
                            value: reason,
                            title: Text(reportReasonText(l, reason)),
                          ),
                      ],
                    ),
                  ),
                  TextField(
                    controller: _note,
                    maxLength: 500,
                    minLines: 2,
                    maxLines: 4,
                    decoration: InputDecoration(labelText: l.reportNote),
                  ),
                  if (_failed) FormMessage(l.reportFailed),
                  const SizedBox(height: RevoSpace.s3),
                  FilledButton(
                    key: const Key('report.send'),
                    style: FilledButton.styleFrom(backgroundColor: context.revo.danger, foregroundColor: context.revo.onDanger),
                    onPressed: _reason == null || _sending ? null : _send,
                    child: Text(l.reportSend),
                  ),
                  TextButton(onPressed: close, child: Text(l.appCancel)),
                ],
              ),
      ),
    );
  }
}
