import 'dart:typed_data';

/// The kind of a voice note file, from its first bytes (the same check as the API's
/// detectVoiceType): "webm", "ogg", "mp4" or "mp3"; null when unknown.
String? voiceKind(Uint8List bytes) {
  if (bytes.length >= 4 && bytes[0] == 0x1a && bytes[1] == 0x45 && bytes[2] == 0xdf && bytes[3] == 0xa3) return 'webm';
  if (bytes.length >= 4 && String.fromCharCodes(bytes.sublist(0, 4)) == 'OggS') return 'ogg';
  if (bytes.length >= 8 && String.fromCharCodes(bytes.sublist(4, 8)) == 'ftyp') return 'mp4';
  if (bytes.length >= 3 && String.fromCharCodes(bytes.sublist(0, 3)) == 'ID3') return 'mp3';
  if (bytes.length >= 2 && bytes[0] == 0xff && (bytes[1] & 0xe0) == 0xe0) return 'mp3';
  return null;
}

/// The file ending the player needs to know the format (iPhones go by it).
String voiceExtension(String? kind) => switch (kind) {
      'webm' => 'webm',
      'ogg' => 'ogg',
      'mp3' => 'mp3',
      _ => 'm4a',
    };

/// iPhones can't play WebM or Ogg voice notes (recorded by some Android browsers on the
/// website). Making them playable is a server job (separate task); until then the app says so.
bool playableOn({required bool iOS, required String? kind}) => !(iOS && (kind == 'webm' || kind == 'ogg'));
