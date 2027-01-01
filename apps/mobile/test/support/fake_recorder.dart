import 'dart:typed_data';

import 'package:revo/features/chats/data/voice_recorder.dart';

/// A microphone for tests: no sound, a small MP4 header as the "file".
class FakeRecorder implements VoiceRecorder {
  FakeRecorder({this.allow = true, this.ms = 3200});

  bool allow;
  final int ms;
  int asks = 0;
  int starts = 0;
  int cancels = 0;

  @override
  Future<bool> askPermission() async {
    asks++;
    return allow;
  }

  @override
  Future<void> start() async => starts++;

  @override
  Future<RecordedVoice?> stop() async =>
      RecordedVoice(Uint8List.fromList([0, 0, 0, 0x18, ...'ftypM4A '.codeUnits]), ms, const [-30, -12, -3, -20, -8]);

  @override
  Future<void> cancel() async => cancels++;

  @override
  Future<void> dispose() async {}
}
