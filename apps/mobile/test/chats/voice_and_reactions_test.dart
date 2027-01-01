import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:revo/features/chats/data/chat_models.dart';
import 'package:revo/features/chats/data/chats_repository.dart';
import 'package:revo/features/chats/data/reactions.dart';
import 'package:revo/features/chats/data/voice_format.dart';
import 'package:revo/features/chats/data/voice_peaks.dart';

Uint8List _b(List<int> v) => Uint8List.fromList(v);

void main() {
  test('voice peaks: loudest is 31, quiet is low, at most 40 bars', () {
    final peaks = voicePeaks([for (var i = 0; i < 200; i++) i < 100 ? -40.0 : 0.0]);
    expect(peaks.length, 40);
    expect(peaks.last, 31);
    expect(peaks.first, lessThan(2));
    expect(peaks.every((p) => p >= 0 && p <= 31), isTrue);
    expect(voicePeaks(const []), isEmpty);
    expect(voicePeaks([-10, -20]).length, 2);
  });

  test('voice kind from the first bytes, like the API', () {
    expect(voiceKind(_b([0x1a, 0x45, 0xdf, 0xa3, 0])), 'webm');
    expect(voiceKind(_b('OggS'.codeUnits)), 'ogg');
    expect(voiceKind(_b([0, 0, 0, 0x18, ...'ftypM4A '.codeUnits])), 'mp4');
    expect(voiceKind(_b('ID3x'.codeUnits)), 'mp3');
    expect(voiceKind(_b([1, 2, 3, 4])), isNull);
    expect(voiceExtension('mp4'), 'm4a');
    expect(voiceExtension('webm'), 'webm');
  });

  test('iPhones cannot play WebM/Ogg; Android can', () {
    expect(playableOn(iOS: true, kind: 'webm'), isFalse);
    expect(playableOn(iOS: true, kind: 'ogg'), isFalse);
    expect(playableOn(iOS: true, kind: 'mp4'), isTrue);
    expect(playableOn(iOS: false, kind: 'webm'), isTrue);
  });

  test('my reaction replaces my old one and keeps theirs; null takes it back', () {
    final m = ThreadMessage(
      id: 'm1',
      mine: false,
      body: 'hi',
      createdAt: DateTime.utc(2026),
      reactions: const [ChatReaction('😂', 'them'), ChatReaction('❤️', 'me')],
      myReaction: '❤️',
    );
    final changed = applyMyReaction(m, 'them', '👍');
    expect(changed.myReaction, '👍');
    expect(changed.reactions.map((r) => r.emoji), ['😂', '👍']);
    final gone = applyMyReaction(m, 'them', null);
    expect(gone.myReaction, isNull);
    expect(gone.reactions.map((r) => r.emoji), ['😂']);
  });

  test('reaction chip: each emoji once, count of all', () {
    final s = reactionSummary(const [ChatReaction('👍', 'a'), ChatReaction('👍', 'b'), ChatReaction('😂', 'c')]);
    expect(s.emojis, '👍😂');
    expect(s.count, 3);
  });

  test('the six reactions and 2 minutes match packages/contracts', () {
    final contracts = File('../../packages/contracts/src/index.ts').readAsStringSync();
    final set = RegExp(r'CHAT_REACTIONS = \[([^\]]+)\]').firstMatch(contracts)!.group(1)!;
    expect(RegExp('"([^"]+)"').allMatches(set).map((m) => m.group(1)).toList(), chatReactions);
    final ms = RegExp(r'MAX_VOICE_MS = ([0-9_]+);').firstMatch(contracts)!.group(1)!;
    expect(int.parse(ms.replaceAll('_', '')), maxVoiceMs);
  });

  test('chat messages read reactions and my reaction', () {
    final m = ThreadMessage.fromChatJson({
      'id': 'm1',
      'mine': true,
      'body': '[removed]',
      'createdAt': '2026-12-26T10:00:00Z',
      'reactions': [
        {'emoji': '😮', 'accountId': 'u1'},
      ],
      'myReaction': null,
    });
    expect(m.reactions.single.emoji, '😮');
    expect(m.myReaction, isNull);
    expect(m.removed, isTrue);
    final page = GifPage.fromJson({'enabled': false, 'items': [], 'next': null});
    expect(page.enabled, isFalse);
  });
}
