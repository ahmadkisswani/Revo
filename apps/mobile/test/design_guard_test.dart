import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// Like apps/web/src/styles/tokens.test.ts: colours, text sizes and corners come only from
/// lib/theme/tokens.g.dart (made from tokens.css by scripts/mobile-gen.mjs). No hand-typed ones.
void main() {
  final banned = <String, RegExp>{
    'a raw colour (use context.revo.<token>)': RegExp(r'Color\(0x|Color\.fromARGB|Color\.fromRGBO|\bColors\.(?!transparent\b)'),
    'a typed font size (use RevoText.<size> or the text theme)': RegExp(r'fontSize:\s*\d'),
    'a typed corner (use RevoRadius.<size>)': RegExp(r'Radius\.circular\(\s*\d'),
  };

  test('lib/ uses design tokens only', () {
    final problems = <String>[];
    final files = Directory('lib')
        .listSync(recursive: true)
        .whereType<File>()
        .where((f) => f.path.endsWith('.dart'))
        .where((f) => !f.path.endsWith('tokens.g.dart') && !f.path.contains('${Platform.pathSeparator}gen${Platform.pathSeparator}'));
    for (final file in files) {
      final lines = file.readAsLinesSync();
      for (var i = 0; i < lines.length; i++) {
        banned.forEach((what, pattern) {
          if (pattern.hasMatch(lines[i])) problems.add('${file.path}:${i + 1}: $what\n  ${lines[i].trim()}');
        });
      }
    }
    expect(problems, isEmpty, reason: problems.join('\n'));
  });
}
