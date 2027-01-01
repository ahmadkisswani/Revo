import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:revo/features/chats/data/voice_files.dart';

import '../support/fake_api.dart';
import '../support/test_app.dart';

void main() {
  test('only revo-voice-* files are deleted', () async {
    final dir = Directory.systemTemp.createTempSync('voice-files-test');
    addTearDown(() => dir.deleteSync(recursive: true));
    File('${dir.path}/revo-voice-1.m4a').writeAsStringSync('a');
    File('${dir.path}/revo-voice-2.webm').writeAsStringSync('b');
    File('${dir.path}/other.txt').writeAsStringSync('c');
    await deleteVoiceFiles(folder: dir);
    expect(dir.listSync().map((e) => e.uri.pathSegments.last), ['other.txt']);
    await deleteVoiceFiles(folder: Directory('${dir.path}/missing'));
  });

  test('signing out deletes voice note files', () async {
    final file = File('${voiceFolder().path}/${voiceFilePrefix}sign-out-test.m4a')..writeAsStringSync('x');
    addTearDown(() => file.existsSync() ? file.deleteSync() : null);
    final services = await makeServices(FakeApi({'POST /auth/sign-out': (_, __) => const FakeResponse(204)}));
    await services.session.signOut();
    expect(file.existsSync(), isFalse);
  });
}
