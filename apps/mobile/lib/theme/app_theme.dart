import 'package:material_ui/material_ui.dart';

import 'tokens.g.dart';

/// Our tokens on the theme, so any widget can read them: `context.revo.signal`.
class RevoTheme extends ThemeExtension<RevoTheme> {
  const RevoTheme(this.colors);

  final RevoColors colors;

  @override
  RevoTheme copyWith({RevoColors? colors}) => RevoTheme(colors ?? this.colors);

  @override
  RevoTheme lerp(RevoTheme? other, double t) => t < 0.5 || other == null ? this : other;
}

extension RevoThemeContext on BuildContext {
  RevoColors get revo => Theme.of(this).extension<RevoTheme>()!.colors;
}

/// Material 3 themed only with the web's tokens (apps/web/src/styles/tokens.css, ADR 0072).
ThemeData buildRevoTheme({required bool dark, required bool arabic}) {
  final c = dark ? revoDark : revoLight;
  final tight = arabic ? RevoLeadingArabic.tight : RevoLeading.tight;
  final snug = arabic ? RevoLeadingArabic.snug : RevoLeading.snug;
  final body = arabic ? RevoLeadingArabic.body : RevoLeading.body;

  final scheme = ColorScheme(
    brightness: dark ? Brightness.dark : Brightness.light,
    primary: c.signal,
    onPrimary: c.onSignal,
    secondary: c.signalInk,
    onSecondary: c.onSignal,
    error: c.danger,
    onError: c.onDanger,
    surface: c.paper,
    onSurface: c.ink,
    onSurfaceVariant: c.muted,
    surfaceContainerLowest: c.paper,
    surfaceContainerLow: c.paperRaised,
    surfaceContainer: c.paperRaised,
    surfaceContainerHigh: c.paperHigh,
    surfaceContainerHighest: c.paperHover,
    outline: c.lineStrong,
    outlineVariant: c.line,
    shadow: c.fixedBlack,
    scrim: c.scrim,
    inverseSurface: c.ink,
    onInverseSurface: c.paper,
    surfaceTint: c.paper,
  );

  TextStyle own(double size, FontWeight weight, double height, Color color) =>
      TextStyle(fontSize: size, fontWeight: weight, height: height, color: color);

  final ownText = TextTheme(
    displaySmall: own(RevoText.xl3, FontWeight.w800, tight, c.ink),
    headlineMedium: own(RevoText.xl2, FontWeight.w800, tight, c.ink),
    titleLarge: own(RevoText.xl, FontWeight.w700, snug, c.ink),
    titleMedium: own(RevoText.l, FontWeight.w700, snug, c.ink),
    titleSmall: own(RevoText.base, FontWeight.w700, snug, c.ink),
    bodyLarge: own(RevoText.base, FontWeight.w400, body, c.ink),
    bodyMedium: own(RevoText.m, FontWeight.w400, body, c.inkSoft),
    bodySmall: own(RevoText.s, FontWeight.w400, snug, c.muted),
    labelLarge: own(RevoText.base, FontWeight.w700, snug, c.ink),
    labelMedium: own(RevoText.m, FontWeight.w600, snug, c.ink),
    labelSmall: own(RevoText.xs, FontWeight.w600, snug, c.muted),
  );

  // Material adds the phone's own font family to the text theme; component styles below are
  // taken from the merged theme so they get it too.
  final base = ThemeData(useMaterial3: true, colorScheme: scheme, textTheme: ownText);
  final text = base.textTheme;
  TextStyle style(double size, FontWeight weight, double height, Color color) =>
      text.bodyLarge!.copyWith(fontSize: size, fontWeight: weight, height: height, color: color);

  final fieldBorder = OutlineInputBorder(
    borderRadius: BorderRadius.circular(RevoRadius.m),
    borderSide: BorderSide(color: c.lineStrong),
  );
  final buttonShape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(RevoRadius.m));
  const tapSize = Size(revoTap, revoTap);

  return base.copyWith(
    scaffoldBackgroundColor: c.paper,
    canvasColor: c.paper,
    dividerColor: c.line,
    materialTapTargetSize: MaterialTapTargetSize.padded,
    visualDensity: VisualDensity.standard,
    extensions: [RevoTheme(c)],
    appBarTheme: AppBarTheme(
      backgroundColor: c.bar,
      foregroundColor: c.ink,
      elevation: 0,
      scrolledUnderElevation: 0,
      surfaceTintColor: c.bar,
      centerTitle: false,
      titleTextStyle: text.titleLarge,
      shape: Border(bottom: BorderSide(color: c.line)),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: c.bar,
      surfaceTintColor: c.bar,
      indicatorColor: c.tint,
      elevation: 0,
      height: 64,
      labelTextStyle: WidgetStateProperty.resolveWith(
        (states) => style(
          RevoText.xs,
          FontWeight.w700,
          snug,
          states.contains(WidgetState.selected) ? c.signal : c.muted,
        ),
      ),
      iconTheme: WidgetStateProperty.resolveWith(
        (states) => IconThemeData(color: states.contains(WidgetState.selected) ? c.signal : c.muted),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: c.signal,
        foregroundColor: c.onSignal,
        disabledBackgroundColor: c.paperHigh,
        disabledForegroundColor: c.muted,
        minimumSize: tapSize,
        shape: buttonShape,
        textStyle: text.labelLarge,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: c.ink,
        side: BorderSide(color: c.lineStrong),
        minimumSize: tapSize,
        shape: buttonShape,
        textStyle: text.labelLarge,
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: c.signalInk,
        minimumSize: tapSize,
        shape: buttonShape,
        textStyle: text.labelLarge,
      ),
    ),
    iconButtonTheme: IconButtonThemeData(
      style: IconButton.styleFrom(foregroundColor: c.ink, minimumSize: tapSize),
    ),
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: SegmentedButton.styleFrom(
        foregroundColor: c.ink,
        selectedForegroundColor: c.onSignal,
        selectedBackgroundColor: c.signal,
        side: BorderSide(color: c.lineStrong),
        minimumSize: tapSize,
        textStyle: text.labelMedium,
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: c.paperRaised,
      labelStyle: style(RevoText.base, FontWeight.w400, snug, c.muted),
      hintStyle: style(RevoText.base, FontWeight.w400, snug, c.muted),
      helperStyle: text.bodySmall,
      errorStyle: style(RevoText.s, FontWeight.w600, snug, c.danger),
      contentPadding: const EdgeInsets.symmetric(horizontal: RevoSpace.s4, vertical: RevoSpace.s3),
      border: fieldBorder,
      enabledBorder: fieldBorder,
      focusedBorder: fieldBorder.copyWith(borderSide: BorderSide(color: c.focus, width: 2)),
      errorBorder: fieldBorder.copyWith(borderSide: BorderSide(color: c.danger)),
      focusedErrorBorder: fieldBorder.copyWith(borderSide: BorderSide(color: c.danger, width: 2)),
    ),
    checkboxTheme: CheckboxThemeData(
      fillColor: WidgetStateProperty.resolveWith(
        (states) => states.contains(WidgetState.selected) ? c.signal : c.paper,
      ),
      checkColor: WidgetStatePropertyAll(c.onSignal),
      side: BorderSide(color: c.lineStrong, width: 2),
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: c.signal),
    dividerTheme: DividerThemeData(color: c.line, thickness: 1, space: 1),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: c.paperHigh,
      contentTextStyle: style(RevoText.m, FontWeight.w600, snug, c.ink),
      behavior: SnackBarBehavior.floating,
    ),
    iconTheme: IconThemeData(color: c.ink),
  );
}
