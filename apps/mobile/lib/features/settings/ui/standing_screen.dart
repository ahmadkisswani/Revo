import 'package:material_ui/material_ui.dart';

import '../../../api/api_error.dart';
import '../../../app_scope.dart';
import '../../../l10n/lookup.g.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../data/settings_repository.dart';
import 'settings_parts.dart';

/// Settings › My account standing (ADR 0067), like the website's MyStanding: what was decided
/// about my content and account, the rule in plain words, and what one more strike would do.
/// Never who reported. Each recent strike or warning can be appealed.
class StandingScreen extends StatelessWidget {
  const StandingScreen({super.key});

  @override
  Widget build(BuildContext context) => SettingsPartScreen(
        title: context.l.standingTitle,
        child: LoadView<Standing>(
          load: (s) => s.account.standing(),
          builder: (context, data, reload) => RefreshIndicator(onRefresh: reload, child: _StandingBody(data, reload)),
        ),
      );
}

class _StandingBody extends StatefulWidget {
  const _StandingBody(this.data, this.reload);

  final Standing data;
  final Future<void> Function() reload;

  @override
  State<_StandingBody> createState() => _StandingBodyState();
}

class _StandingBodyState extends State<_StandingBody> {
  String? _appealing;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final theme = Theme.of(context);
    final data = widget.data;
    final until = data.suspendedUntil;
    final status = until != null
        ? until.startsWith('9999')
            ? l.suspendedBanned
            : l.standingSuspendedUntil(mediumDate(l, DateTime.tryParse(until) ?? DateTime.now()))
        : textFor(l, 'standing.next.${data.next}') ?? '';
    return ListView(
      padding: partPadding,
      children: [
        RevoCard(
          padding: const EdgeInsets.all(RevoSpace.s4),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(l.standingStrikes('${data.strikes30}'), key: const Key('standing.strikes'), style: theme.textTheme.titleMedium),
              const SizedBox(height: RevoSpace.s1),
              Text(status, style: TextStyle(color: context.revo.muted)),
            ],
          ),
        ),
        const SizedBox(height: RevoSpace.s4),
        if (data.decisions.isEmpty) Text(l.standingNone, style: TextStyle(color: context.revo.muted)),
        for (final d in data.decisions) ...[
          _DecisionCard(
            decision: d,
            appealing: _appealing == d.id,
            onAppeal: () => setState(() => _appealing = d.id),
            onSent: widget.reload,
          ),
          const SizedBox(height: RevoSpace.s3),
        ],
        const SizedBox(height: RevoSpace.s2),
        Hint(l.standingNote),
      ],
    );
  }
}

class _DecisionCard extends StatelessWidget {
  const _DecisionCard({required this.decision, required this.appealing, required this.onAppeal, required this.onSent});

  final StandingDecision decision;
  final bool appealing;
  final VoidCallback onAppeal;
  final Future<void> Function() onSent;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final theme = Theme.of(context);
    final c = context.revo;
    final d = decision;
    Widget tag(String text) => Container(
          padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s2, vertical: RevoSpace.s1),
          decoration: BoxDecoration(color: c.tint, borderRadius: BorderRadius.circular(RevoRadius.pill)),
          child: Text(text, style: theme.textTheme.labelSmall),
        );
    final outcomeColour = switch (d.outcome) {
      'strike' || 'suspended' || 'banned' || 'removed' => c.danger,
      'accepted' || 'no_action' => c.success,
      _ => c.ink,
    };
    return Opacity(
      opacity: d.undone ? 0.6 : 1,
      child: RevoCard(
        key: Key('decision.${d.id}'),
        padding: const EdgeInsets.all(RevoSpace.s4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Wrap(
              spacing: RevoSpace.s2,
              runSpacing: RevoSpace.s1,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Text(textFor(l, 'decision.outcome.${d.outcome}') ?? d.outcome,
                    style: theme.textTheme.titleSmall?.copyWith(color: outcomeColour)),
                if (d.source == 'report') tag(textFor(l, 'report.kind.${d.kind}') ?? d.kind),
                if (d.undone) tag(l.decisionUndone),
                Text(mediumDate(l, d.decidedAt), style: theme.textTheme.bodySmall),
              ],
            ),
            const SizedBox(height: RevoSpace.s2),
            Text(textFor(l, 'decision.rule.${d.rule}') ?? '', key: Key('decision.${d.id}.rule')),
            if (d.excerpt != null) ...[
              const SizedBox(height: RevoSpace.s2),
              Container(
                width: double.infinity,
                padding: const EdgeInsetsDirectional.only(start: RevoSpace.s3),
                decoration: BoxDecoration(border: BorderDirectional(start: BorderSide(color: c.lineStrong, width: 3))),
                child: UserText(d.excerpt!, style: TextStyle(color: c.inkSoft)),
              ),
            ],
            if (d.category != null) ...[
              const SizedBox(height: RevoSpace.s2),
              Text(textFor(l, 'decision.category.${d.category}') ?? '', style: theme.textTheme.bodySmall),
            ],
            if (d.canAppeal) ...[
              const SizedBox(height: RevoSpace.s3),
              if (appealing)
                AppealForm(decisionId: d.id, startOpen: true, onSent: onSent)
              else
                OutlinedButton(key: Key('decision.${d.id}.appeal'), onPressed: onAppeal, child: Text(l.appealOpen)),
            ],
          ],
        ),
      ),
    );
  }
}

/// Ask for a review (ADR 0031, 0067), like the website's AppealForm: under the suspension
/// banner, or of one decision on the standing page. One open appeal at a time.
class AppealForm extends StatefulWidget {
  const AppealForm({super.key, this.decisionId, this.startOpen = false, this.onSent});

  final String? decisionId;
  final bool startOpen;
  final Future<void> Function()? onSent;

  @override
  State<AppealForm> createState() => _AppealFormState();
}

class _AppealFormState extends State<AppealForm> {
  final _text = TextEditingController();
  late bool _open = widget.startOpen;
  String? _status;
  bool _sending = false;
  String? _problem;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _loadStatus();
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _loadStatus() async {
    try {
      final status = await AppScope.of(context).account.myAppealStatus();
      if (mounted) setState(() => _status = status);
    } on ApiException {
      // Unknown: the form stays usable; the server says no if one is open.
    }
  }

  Future<void> _send() async {
    final l = context.l;
    setState(() {
      _sending = true;
      _problem = null;
    });
    try {
      await AppScope.of(context).account.appeal(_text.text.trim(), decisionId: widget.decisionId);
      if (!mounted) return;
      setState(() => _status = 'open');
      await widget.onSent?.call();
    } on ApiException catch (error) {
      final wait = error.detail == 'appeal.wait';
      if (mounted) setState(() => _problem = wait ? l.appealWait : l.appealFailed);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    if (_status == 'open') return Text(l.appealWaiting, key: const Key('appeal.waiting'));
    if (!_open) {
      return Align(
        alignment: AlignmentDirectional.centerStart,
        child: OutlinedButton(
          key: const Key('appeal.open'),
          onPressed: () => setState(() => _open = true),
          child: Text(_status == 'rejected' ? l.appealAgain : l.appealOpen),
        ),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          key: const Key('appeal.text'),
          controller: _text,
          minLines: 3,
          maxLines: 6,
          maxLength: 1000,
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(labelText: l.appealWhy, alignLabelWithHint: true),
        ),
        if (_problem != null) ...[FormMessage(_problem!), const SizedBox(height: RevoSpace.s2)],
        Wrap(
          spacing: RevoSpace.s2,
          runSpacing: RevoSpace.s2,
          children: [
            FilledButton(
              key: const Key('appeal.send'),
              onPressed: _text.text.trim().length < 10 || _sending ? null : _send,
              child: Text(l.appealSend),
            ),
            TextButton(onPressed: () => setState(() => _open = false), child: Text(l.appCancel)),
          ],
        ),
      ],
    );
  }
}

/// "Ask for a review" of my suspension on its own screen (opened from the banner).
class AppealScreen extends StatelessWidget {
  const AppealScreen({super.key});

  @override
  Widget build(BuildContext context) => SettingsPartScreen(
        title: context.l.appealOpen,
        child: const SingleChildScrollView(padding: partPadding, child: AppealForm(startOpen: true)),
      );
}

/// Shown above every screen while the account is suspended (the website's SuspendedBanner in
/// AppShell): wraps the app's navigator, so pushed screens get it too. [onAppeal] opens
/// [AppealScreen] on that navigator.
class SuspendedFrame extends StatelessWidget {
  const SuspendedFrame({super.key, required this.onAppeal, required this.child});

  final VoidCallback onAppeal;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final session = AppScope.of(context).session;
    return ListenableBuilder(
      listenable: session,
      builder: (context, _) {
        final until = session.user?.suspendedUntil;
        // One shape whether suspended or not, so the navigator below never loses its screens.
        if (until == null) {
          return Column(children: [
            const SizedBox.shrink(),
            Expanded(child: MediaQuery.removePadding(context: context, child: child)),
          ]);
        }
        final end = DateTime.tryParse(until);
        final text = until.startsWith('9999') || end == null
            ? l.suspendedBanned
            : l.suspendedUntil('${mediumDate(l, end)} ${TimeOfDay.fromDateTime(end.toLocal()).format(context)}');
        final c = context.revo;
        return Column(
          children: [
            Material(
              color: c.dangerSoft,
              child: SafeArea(
                bottom: false,
                child: Padding(
                  key: const Key('suspended.banner'),
                  padding: const EdgeInsets.all(RevoSpace.s3),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(text, style: TextStyle(color: c.dangerSoftInk, fontWeight: FontWeight.w600)),
                      const SizedBox(height: RevoSpace.s2),
                      Align(
                        alignment: AlignmentDirectional.centerStart,
                        child: OutlinedButton(
                            key: const Key('suspended.appeal'), onPressed: onAppeal, child: Text(l.appealOpen)),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            // The banner already covers the status bar: screens below start right under it.
            Expanded(child: MediaQuery.removePadding(context: context, removeTop: true, child: child)),
          ],
        );
      },
    );
  }
}
