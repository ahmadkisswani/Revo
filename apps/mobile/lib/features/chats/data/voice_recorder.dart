import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:record/record.dart';

import 'voice_files.dart';

/// What came out of a recording: the file, how long it is, and the loudness readings (dBFS).
class RecordedVoice {
  const RecordedVoice(this.bytes, this.ms, this.levels);

  final Uint8List bytes;
  final int ms;
  final List<double> levels;
}

/// The microphone, behind a small interface so tests use a fake one.
abstract class VoiceRecorder {
  /// Asks for the microphone the first time (only when the person taps record).
  Future<bool> askPermission();

  Future<void> start();

  /// Stops and gives the recording (null if nothing was recorded).
  Future<RecordedVoice?> stop();

  /// Stops and throws the recording away.
  Future<void> cancel();

  Future<void> dispose();
}

typedef VoiceRecorderFactory = VoiceRecorder Function();

/// The real microphone: AAC in MP4 at 32 kbit/s, mono, like the website's first choice
/// (apps/web/src/lib/voiceFormat.ts), so every phone and browser can play it.
class MicVoiceRecorder implements VoiceRecorder {
  final _recorder = AudioRecorder();
  final _levels = <double>[];
  final _clock = Stopwatch();
  StreamSubscription<Amplitude>? _amplitude;
  String? _path;

  @override
  Future<bool> askPermission() => _recorder.hasPermission();

  @override
  Future<void> start() async {
    _levels.clear();
    final path = '${voiceFolder().path}/$voiceFilePrefix${DateTime.now().microsecondsSinceEpoch}.m4a';
    _path = path;
    await _recorder.start(
      const RecordConfig(encoder: AudioEncoder.aacLc, bitRate: 32000, sampleRate: 44100, numChannels: 1),
      path: path,
    );
    _clock
      ..reset()
      ..start();
    _amplitude = _recorder
        .onAmplitudeChanged(const Duration(milliseconds: 100))
        .listen((a) => _levels.add(a.current));
  }

  @override
  Future<RecordedVoice?> stop() async {
    _clock.stop();
    await _amplitude?.cancel();
    final path = await _recorder.stop() ?? _path;
    if (path == null) return null;
    final file = File(path);
    try {
      if (!file.existsSync()) return null;
      final bytes = await file.readAsBytes();
      return RecordedVoice(bytes, _clock.elapsedMilliseconds, List.of(_levels));
    } finally {
      // The bytes are in memory now: the file never stays on the phone.
      await deleteQuietly(file);
    }
  }

  @override
  Future<void> cancel() async {
    _clock.stop();
    await _amplitude?.cancel();
    try {
      await _recorder.cancel();
    } finally {
      final path = _path;
      if (path != null) await deleteQuietly(File(path));
    }
  }

  @override
  Future<void> dispose() async {
    await _amplitude?.cancel();
    await _recorder.dispose();
  }
}
