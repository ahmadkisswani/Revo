import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/tokens.g.dart';
import '../data/settings_repository.dart';
import 'settings_parts.dart';

/// Settings › Shared links (ADR 0073), like the website's PublicLinksPanel: may people without
/// Revo open my shared posts, listings and profile? Off until I say yes; the server saves each
/// answer with its time and the version of the text.
class PublicLinksScreen extends StatelessWidget {
  const PublicLinksScreen({super.key});

  @override
  Widget build(BuildContext context) => SettingsPartScreen(
        title: context.l.linksTitle,
        child: LoadView<PublicLinksSetting>(
          load: (s) => s.account.publicLinks(),
          builder: (context, data, _) => _LinksPanel(initial: data),
        ),
      );
}

class _LinksPanel extends StatefulWidget {
  const _LinksPanel({required this.initial});

  final PublicLinksSetting initial;

  @override
  State<_LinksPanel> createState() => _LinksPanelState();
}

class _LinksPanelState extends State<_LinksPanel> {
  late PublicLinksSetting _setting = widget.initial;
  bool _saving = false;
  String? _problem;

  Future<void> _save(bool allowed) async {
    final l = context.l;
    setState(() {
      _saving = true;
      _problem = null;
    });
    try {
      final next = await AppScope.of(context).account.setPublicLinks(allowed);
      if (mounted) setState(() => _setting = next);
    } on Object catch (error) {
      if (mounted) setState(() => _problem = errorText(l, error));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final decidedAt = _setting.decidedAt;
    return ListView(
      padding: partPadding,
      children: [
        Text(l.linksText),
        const SizedBox(height: RevoSpace.s3),
        RevoCard(
          child: SwitchListTile(
            key: const Key('links.toggle'),
            title: Text(l.linksToggle),
            value: _setting.allowed,
            onChanged: _saving ? null : _save,
          ),
        ),
        if (decidedAt != null) ...[
          const SizedBox(height: RevoSpace.s2),
          Hint(l.linksSince(mediumDate(l, decidedAt))),
        ],
        if (_problem != null) ...[const SizedBox(height: RevoSpace.s3), FormMessage(_problem!)],
      ],
    );
  }
}

/// The one-time question on Home for people who were never asked (the website's
/// PublicLinksAsk). Only when the server says askNow; nothing is on until "Yes".
class PublicLinksAsk extends StatefulWidget {
  const PublicLinksAsk({super.key});

  @override
  State<PublicLinksAsk> createState() => _PublicLinksAskState();
}

class _PublicLinksAskState extends State<PublicLinksAsk> {
  bool _show = false;
  bool _saving = false;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _load();
  }

  Future<void> _load() async {
    try {
      final setting = await AppScope.of(context).account.publicLinks();
      if (mounted) setState(() => _show = setting.askNow);
    } on Object {
      // No card when it can't be loaded; Settings still has the switch.
    }
  }

  Future<void> _answer(bool allowed) async {
    setState(() => _saving = true);
    try {
      final setting = await AppScope.of(context).account.setPublicLinks(allowed);
      if (mounted) setState(() => _show = setting.askNow);
    } on Object {
      // Stays on screen to try again.
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!_show) return const SizedBox.shrink();
    final l = context.l;
    return Padding(
      padding: const EdgeInsets.only(bottom: RevoSpace.s3),
      child: RevoCard(
        key: const Key('links.ask'),
        padding: const EdgeInsets.all(RevoSpace.s4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(l.linksAskTitle, style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: RevoSpace.s2),
            Text(l.linksAskText),
            const SizedBox(height: RevoSpace.s3),
            Wrap(
              spacing: RevoSpace.s2,
              runSpacing: RevoSpace.s2,
              children: [
                FilledButton(
                  key: const Key('links.yes'),
                  onPressed: _saving ? null : () => _answer(true),
                  child: Text(l.linksYes),
                ),
                OutlinedButton(
                  key: const Key('links.notNow'),
                  onPressed: _saving ? null : () => _answer(false),
                  child: Text(l.linksNotNow),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
