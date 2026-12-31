import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../l10n/gen/app_localizations.dart';
import '../../../shared/widgets.dart';
import '../../../site.g.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';

/// Privacy, Terms and Help: the website's /privacy, /terms and /help, with the same texts in the
/// same order (apps/web/src/lib/legal.ts). Open signed in (Settings) or out (sign-in screen).
enum LegalKind { privacy, terms, help }

/// One page: its title, intro, whether it has an effective date, and (title, body) sections.
/// The company name and email come from [SiteSettings] (GET /config), never from here.
({String title, String intro, bool dated, List<(String, String)> sections}) legalPage(
  AppLocalizations l,
  LegalKind kind,
  SiteSettings site,
) {
  final company = bdi(site.companyName);
  return switch (kind) {
    LegalKind.privacy => (
        title: l.privacyTitle,
        intro: l.privacyIntro(company),
        dated: true,
        sections: [
          (l.privacyCollectTitle, l.privacyCollectBody),
          (l.privacyWhyTitle, l.privacyWhyBody),
          (l.privacyWhereTitle, l.privacyWhereBody),
          (l.privacyShareTitle, l.privacyShareBody),
          (l.privacyKeepTitle, l.privacyKeepBody),
          (l.privacyRightsTitle, l.privacyRightsBody),
          (l.privacyChildrenTitle, l.privacyChildrenBody),
          (l.privacyAiTitle, l.privacyAiBody),
          (l.privacySecurityTitle, l.privacySecurityBody),
          (l.privacyChangesTitle, l.privacyChangesBody),
        ],
      ),
    LegalKind.terms => (
        title: l.termsTitle,
        intro: l.termsIntro(company),
        dated: true,
        sections: [
          (l.termsWhoTitle, l.termsWhoBody),
          (l.termsContentTitle, l.termsContentBody),
          (l.termsRulesTitle, l.termsRulesBody),
          (l.termsMarketTitle, l.termsMarketBody),
          (l.termsSafetyTitle, l.termsSafetyBody),
          (l.termsGroupsTitle, l.termsGroupsBody),
          (l.termsEndTitle, l.termsEndBody),
          (l.termsLiabilityTitle, l.termsLiabilityBody(company)),
          (l.termsLawTitle, l.termsLawBody),
          (l.termsChangesTitle, l.termsChangesBody),
        ],
      ),
    LegalKind.help => (
        title: l.helpTitle,
        intro: l.helpIntro,
        dated: false,
        sections: [
          (l.helpPostTitle, l.helpPostBody),
          (l.helpMarketTitle, l.helpMarketBody),
          (l.helpGroupsTitle, l.helpGroupsBody),
          (l.helpReportTitle, l.helpReportBody),
          (l.helpStandingTitle, l.helpStandingBody),
          (l.helpDevicesTitle, l.helpDevicesBody),
          (l.helpDeleteTitle, l.helpDeleteBody),
          (l.helpInstallTitle, l.helpInstallBody),
        ],
      ),
  };
}

String legalLabel(AppLocalizations l, LegalKind kind) => switch (kind) {
      LegalKind.privacy => l.legalPrivacy,
      LegalKind.terms => l.legalTerms,
      LegalKind.help => l.legalHelp,
    };

class LegalScreen extends StatefulWidget {
  const LegalScreen({super.key, required this.kind});

  final LegalKind kind;

  @override
  State<LegalScreen> createState() => _LegalScreenState();
}

class _LegalScreenState extends State<LegalScreen> {
  bool _asked = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_asked) return;
    _asked = true;
    unawaited(AppScope.of(context).site.load());
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final site = AppScope.of(context).site;
    final theme = Theme.of(context);
    return ListenableBuilder(
      listenable: site,
      builder: (context, _) {
        final page = legalPage(l, widget.kind, site.value);
        return Scaffold(
          appBar: AppBar(title: Text(page.title), centerTitle: true),
          body: SafeArea(
            child: ListView(
              key: Key('legal.${widget.kind.name}.page'),
              padding: const EdgeInsets.all(RevoSpace.s4),
              children: [
                if (page.dated)
                  Text(l.legalEffective, style: theme.textTheme.bodySmall?.copyWith(color: context.revo.muted)),
                const SizedBox(height: RevoSpace.s3),
                Text(page.intro, style: theme.textTheme.bodyLarge),
                for (final (title, body) in page.sections) ...[
                  const SizedBox(height: RevoSpace.s5),
                  Text(title, style: theme.textTheme.titleMedium),
                  const SizedBox(height: RevoSpace.s2),
                  _Body(body),
                ],
                const SizedBox(height: RevoSpace.s5),
                RevoCard(
                  child: Padding(
                    padding: const EdgeInsets.all(RevoSpace.s4),
                    child: SelectableText(
                      l.legalContact(bdi(site.value.companyName), bdi(site.value.contactEmail)),
                      key: const Key('legal.contact'),
                    ),
                  ),
                ),
                const SizedBox(height: RevoSpace.s4),
                LegalLinks(current: widget.kind, replace: true),
              ],
            ),
          ),
        );
      },
    );
  }
}

/// A body: lines starting with "• " are list items, the others paragraphs (like the website).
class _Body extends StatelessWidget {
  const _Body(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    final style = Theme.of(context).textTheme.bodyMedium;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final line in text.split('\n'))
          if (line.startsWith('• '))
            Padding(
              padding: const EdgeInsetsDirectional.only(start: RevoSpace.s2, bottom: RevoSpace.s2),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('•', style: style),
                  const SizedBox(width: RevoSpace.s2),
                  Expanded(child: Text(line.substring(2), style: style)),
                ],
              ),
            )
          else if (line.trim().isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: RevoSpace.s2),
              child: Text(line, style: style),
            ),
      ],
    );
  }
}

/// Privacy · Terms · Help, under the sign-in and sign-up forms and at the foot of each page.
class LegalLinks extends StatelessWidget {
  const LegalLinks({super.key, this.current, this.replace = false});

  final LegalKind? current;

  /// From one page to another: replace it, so Back goes to where the reader came from.
  final bool replace;

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    return Wrap(
      alignment: WrapAlignment.center,
      spacing: RevoSpace.s2,
      children: [
        for (final kind in LegalKind.values)
          TextButton(
            key: Key('legal.${kind.name}'),
            onPressed: kind == current
                ? null
                : () {
                    final route = MaterialPageRoute<void>(builder: (_) => LegalScreen(kind: kind));
                    final navigator = Navigator.of(context);
                    if (replace) {
                      unawaited(navigator.pushReplacement(route));
                    } else {
                      unawaited(navigator.push(route));
                    }
                  },
            style: TextButton.styleFrom(foregroundColor: context.revo.muted),
            child: Text(legalLabel(l, kind)),
          ),
      ],
    );
  }
}
