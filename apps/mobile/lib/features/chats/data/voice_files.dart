import 'dart:io';

/// Voice notes live on the phone only while they are recorded or played: as
/// `<temp>/revo-voice-*`. They are deleted when the player closes, after sending, on sign-out
/// and once when the app starts (in case the app was closed halfway).
const voiceFilePrefix = 'revo-voice-';

Directory voiceFolder() => Directory.systemTemp;

Future<void> deleteVoiceFiles({Directory? folder}) async {
  final dir = folder ?? voiceFolder();
  try {
    if (!dir.existsSync()) return;
    // Plain (sync) file calls: a few small files, and it finishes at once (also in tests).
    for (final entry in dir.listSync(followLinks: false)) {
      final name = entry.uri.pathSegments.where((s) => s.isNotEmpty).lastOrNull ?? '';
      if (entry is File && name.startsWith(voiceFilePrefix)) {
        try {
          entry.deleteSync();
        } on FileSystemException {
          // In use or already gone: the next clean-up takes it.
        }
      }
    }
  } on FileSystemException {
    // No temp folder to read: nothing to delete.
  }
}

Future<void> deleteQuietly(File file) async {
  try {
    if (file.existsSync()) file.deleteSync();
  } on FileSystemException {
    // Already gone.
  }
}
