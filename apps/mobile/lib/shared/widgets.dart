import 'package:material_ui/material_ui.dart';

import '../app_scope.dart';
import '../l10n/gen/app_localizations.dart';
import '../theme/app_theme.dart';
import '../theme/tokens.g.dart';

extension L10nContext on BuildContext {
  AppLocalizations get l => AppLocalizations.of(this);
}

/// A raised card, like `.card` on the website.
class RevoCard extends StatelessWidget {
  const RevoCard({super.key, required this.child, this.padding = EdgeInsets.zero});

  final Widget child;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    return Material(
      color: c.paperRaised,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        side: BorderSide(color: c.line),
        borderRadius: BorderRadius.circular(RevoRadius.l),
      ),
      child: Padding(padding: padding, child: child),
    );
  }
}

/// A profile picture, or the person's initials in a circle.
class Avatar extends StatelessWidget {
  const Avatar({super.key, required this.name, this.url, this.size = 40});

  final String name;
  final String? url;
  final double size;

  String get initials {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.isEmpty) return '?';
    final first = parts.first.characters.first;
    final last = parts.length > 1 ? parts.last.characters.first : '';
    return (first + last).toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    final letters = Center(
      child: Text(
        initials,
        style: TextStyle(fontSize: size * 0.36, fontWeight: FontWeight.w800, color: c.onSignal),
      ),
    );
    final path = url;
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(shape: BoxShape.circle, color: c.signal),
        child: path == null
            ? letters
            : Image.network(
                AppScope.of(context).client.resolve(path),
                fit: BoxFit.cover,
                errorBuilder: (_, __, ___) => letters,
              ),
      ),
    );
  }
}

/// A failed load, with "Try again".
class ErrorView extends StatelessWidget {
  const ErrorView({super.key, required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(RevoSpace.s5),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(message, textAlign: TextAlign.center, style: Theme.of(context).textTheme.bodyLarge),
            const SizedBox(height: RevoSpace.s4),
            FilledButton(onPressed: onRetry, child: Text(context.l.appRetry)),
          ],
        ),
      ),
    );
  }
}

/// "No posts yet" and friends.
class EmptyView extends StatelessWidget {
  const EmptyView({super.key, required this.title, this.text, this.icon});

  final String title;
  final String? text;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s5, vertical: RevoSpace.s7),
      child: Column(
        children: [
          if (icon != null) Icon(icon, size: RevoSpace.s7, color: context.revo.muted),
          if (icon != null) const SizedBox(height: RevoSpace.s3),
          Text(title, textAlign: TextAlign.center, style: theme.textTheme.titleMedium),
          if (text != null) ...[
            const SizedBox(height: RevoSpace.s2),
            Text(text!, textAlign: TextAlign.center, style: theme.textTheme.bodyMedium),
          ],
        ],
      ),
    );
  }
}

/// A whole-form message (wrong password, offline, ...), in the danger colours.
class FormMessage extends StatelessWidget {
  const FormMessage(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    return Semantics(
      liveRegion: true,
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(RevoSpace.s3),
        decoration: BoxDecoration(color: c.dangerSoft, borderRadius: BorderRadius.circular(RevoRadius.m)),
        child: Text(text, style: TextStyle(color: c.dangerSoftInk, fontWeight: FontWeight.w600)),
      ),
    );
  }
}

/// The wordmark.
class RevoWordmark extends StatelessWidget {
  const RevoWordmark({super.key});

  @override
  Widget build(BuildContext context) => Text(
        'REVO',
        textDirection: TextDirection.ltr,
        style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w900, letterSpacing: 2),
      );
}

final _rtlLetter = RegExp(r'[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]');
final _ltrLetter = RegExp(r'[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]');

/// The direction of people's own words: from their first letter, like `dir="auto"` on the
/// website (ADR 0071). An English post reads left-to-right in the Arabic app, and the other way.
TextDirection? autoDirection(String text) {
  for (final rune in text.runes) {
    final char = String.fromCharCode(rune);
    if (_rtlLetter.hasMatch(char)) return TextDirection.rtl;
    if (_ltrLetter.hasMatch(char)) return TextDirection.ltr;
  }
  return null;
}

/// Text someone wrote (a post, a comment, a name, a car): direction from its own letters.
class UserText extends StatelessWidget {
  const UserText(this.text, {super.key, this.style, this.overflow, this.maxLines});

  final String text;
  final TextStyle? style;
  final TextOverflow? overflow;
  final int? maxLines;

  @override
  Widget build(BuildContext context) => Text(
        text,
        style: style,
        overflow: overflow,
        maxLines: maxLines,
        textDirection: autoDirection(text) ?? Directionality.of(context),
      );
}

/// Like `<bdi>` on the website: someone's words as their own island inside a line in the app's
/// language ("You: مرحبا" keeps "You:" first). Unicode first-strong isolate ... pop isolate.
String bdi(String text) => '\u2068$text\u2069';
