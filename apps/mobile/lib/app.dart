import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart' show GlobalCupertinoLocalizations;
import 'package:flutter_localizations/flutter_localizations.dart' show GlobalWidgetsLocalizations;
import 'package:material_ui/material_ui.dart';

import 'app_scope.dart';
import 'features/auth/data/session_controller.dart';
import 'features/auth/ui/sign_in_screen.dart';
import 'features/auth/ui/verify_screen.dart';
import 'features/settings/ui/standing_screen.dart';
import 'features/shell/ui/tab_shell.dart';
import 'l10n/gen/app_localizations.dart';
import 'shared/widgets.dart';
import 'theme/app_theme.dart';

class RevoApp extends StatefulWidget {
  const RevoApp({super.key, required this.services, this.home});

  final AppServices services;

  /// Tests and golden screenshots can show one screen directly.
  final Widget? home;

  @override
  State<RevoApp> createState() => _RevoAppState();
}

class _RevoAppState extends State<RevoApp> {
  final _navigator = GlobalKey<NavigatorState>();
  late SessionStatus _status = widget.services.session.status;
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    widget.services.session.addListener(_sessionChanged);
    // In the background the live connection closes (no ping or reconnect timers: battery and
    // radio). Back in front it opens again at once and the screens reload what they show.
    final live = widget.services.live;
    _lifecycle = AppLifecycleListener(
      onHide: () => unawaited(live.pause()),
      onResume: live.resume,
    );
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    widget.services.session.removeListener(_sessionChanged);
    super.dispose();
  }

  /// Signing in, out or confirming the email shows a new first screen: close anything open.
  void _sessionChanged() {
    final status = widget.services.session.status;
    if (status == _status) return;
    _status = status;
    _navigator.currentState?.popUntil((route) => route.isFirst);
  }

  @override
  Widget build(BuildContext context) {
    final services = widget.services;
    return AppScope(
      services: services,
      child: ListenableBuilder(
        listenable: services.settings,
        builder: (context, _) {
          final settings = services.settings;
          return MaterialApp(
            navigatorKey: _navigator,
            onGenerateTitle: (context) => 'Revo',
            debugShowCheckedModeBanner: false,
            theme: buildRevoTheme(dark: false, arabic: settings.isArabic),
            darkTheme: buildRevoTheme(dark: true, arabic: settings.isArabic),
            themeMode: settings.themeMode,
            locale: settings.locale,
            supportedLocales: AppLocalizations.supportedLocales,
            localizationsDelegates: const [
              AppLocalizations.delegate,
              GlobalMaterialLocalizations.delegate,
              GlobalWidgetsLocalizations.delegate,
              GlobalCupertinoLocalizations.delegate,
            ],
            home: widget.home ?? const _Gate(),
            // While suspended: the website's banner above every screen, pushed ones too.
            builder: (context, child) => SuspendedFrame(
              onAppeal: () =>
                  _navigator.currentState?.push<void>(MaterialPageRoute(builder: (_) => const AppealScreen())),
              child: child ?? const SizedBox.shrink(),
            ),
          );
        },
      ),
    );
  }
}

/// The first screen follows the sign-in state.
class _Gate extends StatelessWidget {
  const _Gate();

  @override
  Widget build(BuildContext context) {
    final session = AppScope.of(context).session;
    return ListenableBuilder(
      listenable: session,
      builder: (context, _) => switch (session.status) {
        SessionStatus.loading => const _Loading(),
        SessionStatus.signedOut => const SignInScreen(),
        SessionStatus.needsVerify => const VerifyScreen(),
        SessionStatus.signedIn => const TabShell(),
        SessionStatus.offline => const _Offline(),
      },
    );
  }
}

class _Loading extends StatelessWidget {
  const _Loading();

  @override
  Widget build(BuildContext context) => Scaffold(
        body: Center(child: CircularProgressIndicator(semanticsLabel: context.l.appLoading)),
      );
}

class _Offline extends StatelessWidget {
  const _Offline();

  @override
  Widget build(BuildContext context) => Scaffold(
        body: ErrorView(message: context.l.errorOffline, onRetry: AppScope.of(context).session.start),
      );
}
