import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:revo/features/chats/data/chats_repository.dart';

/// The app's photo limits are copies of the server's (packages/contracts). This fails when the
/// server's change and the app's do not.
void main() {
  test('chat photo limits match packages/contracts', () {
    final contracts = File('../../packages/contracts/src/index.ts').readAsStringSync();
    int constant(String name) {
      final match = RegExp('export const $name = ([0-9 *]+);').firstMatch(contracts);
      expect(match, isNotNull, reason: '$name is missing in packages/contracts');
      return match!.group(1)!.split('*').map((n) => int.parse(n.trim())).reduce((a, b) => a * b);
    }

    expect(maxChatPhotos, constant('MAX_CHAT_PHOTOS'));
    expect(maxPhotoBytes, constant('MAX_PHOTO_BYTES'));
  });
}
