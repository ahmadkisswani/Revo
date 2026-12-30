import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:revo/features/compose/data/compose_repository.dart';

/// The composer's limits and make suggestions are copies of the server's (packages/contracts).
/// This fails when one side changes and the other does not.
void main() {
  final contracts = File('../../packages/contracts/src/index.ts').readAsStringSync();

  int constant(String name) {
    final match = RegExp('export const $name = ([0-9 *]+);').firstMatch(contracts);
    expect(match, isNotNull, reason: '$name is missing in packages/contracts');
    return match!.group(1)!.split('*').map((n) => int.parse(n.trim())).reduce((a, b) => a * b);
  }

  test('post limits match packages/contracts', () {
    expect(maxPostPhotos, constant('MAX_POST_PHOTOS'));
    expect(maxPostChars, constant('MAX_POST_CHARS'));
    expect(contracts, contains('topic: optionalText($maxTopicChars, "post.topic.long")'));
  });

  test('make suggestions match POPULAR_MAKES', () {
    final block = RegExp(r'export const POPULAR_MAKES = \[([\s\S]*?)\]').firstMatch(contracts)!.group(1)!;
    final makes = RegExp(r'"([^"]+)"').allMatches(block).map((m) => m.group(1)).toList();
    expect(popularMakes, makes);
  });
}
