import 'dart:math' as math;

/// Loudness bars for a voice note (ADR 0037), worked out on the phone like the website's
/// lib/peaks.ts: the recording split into [count] parts, each the loudest moment, scaled so the
/// loudest is 31. [levels] are the recorder's readings in dBFS (0 is the loudest, -160 silence).
List<int> voicePeaks(List<double> levels, {int count = 40}) {
  if (levels.isEmpty) return const [];
  final linear = levels.map((db) => db.isFinite ? math.pow(10, db.clamp(-160, 0) / 20).toDouble() : 0.0).toList();
  final parts = math.min(count, linear.length);
  final raw = <double>[];
  for (var i = 0; i < parts; i++) {
    final from = (i * linear.length / parts).floor();
    final to = math.max(from + 1, ((i + 1) * linear.length / parts).floor());
    raw.add(linear.sublist(from, math.min(to, linear.length)).reduce(math.max));
  }
  final top = math.max(raw.reduce(math.max), 0.01);
  return raw.map((v) => (v / top * 31).round().clamp(0, 31)).toList();
}
