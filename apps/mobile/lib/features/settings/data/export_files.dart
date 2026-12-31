import 'dart:io';

import 'package:path_provider/path_provider.dart';

/// "Download my data" files (ADR 0042, 0083). They hold the person's email, chats and posts, so
/// they go only in the app's private folder (never shared storage), and every one is deleted
/// when this phone signs out or the account is deleted.
class ExportFiles {
  ExportFiles({Future<Directory> Function()? folder}) : _folder = folder ?? getApplicationDocumentsDirectory;

  final Future<Directory> Function() _folder;

  static final _name = RegExp(r'^revo-data-.*\.json$');

  /// Saves [content] as [name] and returns its path.
  Future<String> save(String name, String content) async {
    final file = File('${(await _folder()).path}/$name');
    await file.writeAsString(content, flush: true);
    return file.path;
  }

  /// Deletes every revo-data-*.json. Never fails sign-out: a file that can't be deleted is left.
  Future<void> deleteAll() async {
    try {
      final dir = await _folder();
      if (!dir.existsSync()) return;
      for (final entry in dir.listSync()) {
        if (entry is File && _name.hasMatch(entry.uri.pathSegments.last)) await entry.delete();
      }
    } on Object {
      // Nothing more to do here.
    }
  }
}
