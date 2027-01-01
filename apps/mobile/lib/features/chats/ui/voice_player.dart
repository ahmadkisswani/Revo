import 'dart:async';
import 'dart:io';

import 'package:just_audio/just_audio.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../shared/widgets.dart';
import '../../../theme/tokens.g.dart';
import '../data/chat_models.dart';
import '../data/voice_files.dart';
import '../data/voice_format.dart';

String _clock(int ms) {
  final seconds = (ms / 1000).round();
  return '${seconds ~/ 60}:${(seconds % 60).toString().padLeft(2, '0')}';
}

/// A voice note: play/pause, the loudness bars and the length. The file is private, so it is
/// downloaded with the sign-in first, then played. A WebM/Ogg note (from some Android browsers)
/// can't play on an iPhone: it says so instead of failing quietly.
class VoicePlayer extends StatefulWidget {
  const VoicePlayer({super.key, required this.media, required this.color});

  final ChatMedia media;
  final Color color;

  @override
  State<VoicePlayer> createState() => _VoicePlayerState();
}

class _VoicePlayerState extends State<VoicePlayer> {
  AudioPlayer? _player;
  StreamSubscription<PlayerState>? _state;
  StreamSubscription<Duration>? _position;
  bool _playing = false;
  bool _loading = false;
  bool _failed = false;
  bool _unplayable = false;
  File? _file;
  double _progress = 0;

  @override
  void dispose() {
    unawaited(_state?.cancel());
    unawaited(_position?.cancel());
    final file = _file;
    // The played file is deleted when the player closes (the bytes are private).
    unawaited((_player?.dispose() ?? Future<void>.value()).whenComplete(() => file == null ? null : deleteQuietly(file)));
    super.dispose();
  }

  Future<void> _toggle() async {
    final current = _player;
    if (current != null) {
      _playing ? await current.pause() : await current.play();
      return;
    }
    setState(() {
      _loading = true;
      _failed = false;
    });
    try {
      final iOS = Theme.of(context).platform == TargetPlatform.iOS;
      final bytes = await AppScope.of(context).chats.media(widget.media.url);
      final kind = voiceKind(bytes);
      if (!playableOn(iOS: iOS, kind: kind)) {
        if (mounted) setState(() => _unplayable = true);
        return;
      }
      final file = File('${voiceFolder().path}/$voiceFilePrefix${widget.media.url.hashCode}.${voiceExtension(kind)}');
      _file = file;
      await file.writeAsBytes(bytes, flush: true);
      final player = AudioPlayer();
      _player = player;
      await player.setFilePath(file.path);
      final total = widget.media.ms ?? player.duration?.inMilliseconds ?? 0;
      _state = player.playerStateStream.listen((state) {
        if (!mounted) return;
        if (state.processingState == ProcessingState.completed) {
          unawaited(player.pause());
          unawaited(player.seek(Duration.zero));
        }
        setState(() => _playing = state.playing && state.processingState != ProcessingState.completed);
      });
      _position = player.positionStream.listen((at) {
        if (mounted && total > 0) setState(() => _progress = (at.inMilliseconds / total).clamp(0.0, 1.0));
      });
      unawaited(player.play());
    } on Object {
      unawaited(_player?.dispose());
      _player = null;
      if (mounted) setState(() => _failed = true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final color = widget.color;
    final peaks = widget.media.peaks.isEmpty ? List<int>.filled(24, 10) : widget.media.peaks;
    if (_unplayable) {
      return Row(
        key: const Key('chat.voiceUnplayable'),
        children: [
          Padding(
            padding: const EdgeInsets.all(RevoSpace.s2),
            child: Icon(Icons.music_off_outlined, color: color),
          ),
          Flexible(child: Text(l.mobileVoiceCantPlay, style: Theme.of(context).textTheme.bodyMedium?.copyWith(color: color))),
        ],
      );
    }
    return Row(
      key: const Key('chat.voice'),
      children: [
        IconButton(
          tooltip: _playing ? l.mobilePauseVoice : l.mobilePlayVoice,
          onPressed: _loading ? null : _toggle,
          icon: _loading
              ? SizedBox.square(
                  dimension: RevoSpace.s5, child: CircularProgressIndicator(strokeWidth: 2, color: color))
              : Icon(_failed ? Icons.error_outline : (_playing ? Icons.pause_rounded : Icons.play_arrow_rounded),
                  color: color),
        ),
        Expanded(
          child: SizedBox(
            height: RevoSpace.s6,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                for (var i = 0; i < peaks.length; i++)
                  Expanded(
                    child: Center(
                      child: Container(
                        width: 2,
                        height: 4 + peaks[i] * 0.85,
                        color: color.withValues(alpha: i / peaks.length <= _progress ? 1 : 0.45),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
        const SizedBox(width: RevoSpace.s2),
        Text(_clock(widget.media.ms ?? 0),
            textDirection: TextDirection.ltr,
            style: Theme.of(context).textTheme.bodySmall?.copyWith(color: color)),
      ],
    );
  }
}
