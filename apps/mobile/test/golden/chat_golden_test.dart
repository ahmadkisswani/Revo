@Tags(['golden'])
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:revo/features/chats/ui/thread_screen.dart';

import '../support/chat_fixtures.dart';
import '../support/fake_api.dart';
import '../support/fake_recorder.dart';
import '../support/test_app.dart';
import 'screens_golden_test.dart' show loadFonts;

/// Chat states that need a tap first: the reactions sheet, recording, the GIF picker.
/// EN/AR, dark/light; uploaded with the other screenshots (not committed).
void main() {
  setUpAll(loadFonts);

  final states = <String, Future<void> Function(WidgetTester)>{
    'thread-reactions': (tester) async {
      await tester.longPress(find.byKey(const Key('msg.m6')));
    },
    'thread-recording': (tester) async {
      await tester.tap(find.byKey(const Key('thread.record')));
      await settle(tester);
      await tester.pump(const Duration(seconds: 7));
    },
    'thread-gif-picker': (tester) async {
      await tester.tap(find.byKey(const Key('thread.gif')));
    },
  };

  for (final language in ['en', 'ar']) {
    for (final dark in [true, false]) {
      for (final entry in states.entries) {
        final name = '${entry.key}-$language-${dark ? 'dark' : 'light'}';
        testWidgets(name, (tester) async {
          tester.view.physicalSize = const Size(780, 1688);
          tester.view.devicePixelRatio = 2;
          addTearDown(tester.view.reset);
          final services = await makeServices(
            FakeApi(chatRoutes()),
            language: language,
            theme: dark ? ThemeMode.dark : ThemeMode.light,
          );
          final mic = FakeRecorder();
          await pumpApp(tester, services, home: ThreadScreen.chat(chatId: 'c1', recorder: () => mic));
          await entry.value(tester);
          await settle(tester);
          await tester.pump(const Duration(milliseconds: 400));
          await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/$name.png'));
        });
      }
    }
  }
}
