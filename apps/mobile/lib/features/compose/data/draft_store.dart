import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:path_provider/path_provider.dart';

import '../../chats/data/chats_repository.dart';

/// A post not sent yet, kept on this phone only (never on the server) so closing the app does
/// not lose it. Deleted when it is posted and when the person signs out.
class ComposeDraft {
  const ComposeDraft({
    this.body = '',
    this.carId = '',
    this.question = false,
    this.topic = '',
    this.photos = const [],
    this.groupId,
  });

  final String body;
  final String carId;
  final bool question;
  final String topic;
  final List<OutgoingPhoto> photos;

  /// Drafts are per place: one for everyone's feed, one for a group.
  final String? groupId;

  bool get isEmpty => body.trim().isEmpty && topic.trim().isEmpty && photos.isEmpty && carId.isEmpty;
}

abstract class DraftStore {
  /// The draft for this place (null: none).
  Future<ComposeDraft?> read({String? groupId});

  /// Saves the draft (an empty one deletes it).
  Future<void> write(ComposeDraft draft);

  /// Deletes every draft (sign-out).
  Future<void> clear();
}

/// For tests, and the fallback when the phone gives no app folder.
class MemoryDraftStore implements DraftStore {
  ComposeDraft? draft;

  @override
  Future<ComposeDraft?> read({String? groupId}) async => draft?.groupId == groupId ? draft : null;

  @override
  Future<void> write(ComposeDraft next) async => draft = next.isEmpty ? null : next;

  @override
  Future<void> clear() async => draft = null;
}

/// In the app's own private folder (Application Support; not backed up to other apps, removed
/// with the app). Photos are files next to draft.json, already cleaned of hidden data.
/// One draft at a time; every call waits for the one before it.
class FileDraftStore implements DraftStore {
  FileDraftStore([Future<Directory> Function()? folder]) : _folder = folder ?? getApplicationSupportDirectory;

  final Future<Directory> Function() _folder;
  Future<void> _last = Future.value();

  Future<T> _queue<T>(Future<T> Function() work) {
    final next = _last.then((_) => work());
    _last = next.then((_) {}, onError: (_) {});
    return next;
  }

  Future<Directory> _dir() async => Directory('${(await _folder()).path}/compose-draft');

  @override
  Future<ComposeDraft?> read({String? groupId}) => _queue(() async {
        try {
          final dir = await _dir();
          final file = File('${dir.path}/draft.json');
          if (!file.existsSync()) return null;
          final json = jsonDecode(await file.readAsString());
          if (json is! Map<String, dynamic>) return null;
          final group = json['groupId'] is String ? json['groupId'] as String : null;
          if (group != groupId) return null;
          final photos = <OutgoingPhoto>[];
          final names = json['photos'] is List ? (json['photos'] as List).whereType<String>() : const <String>[];
          for (final name in names) {
            final photo = File('${dir.path}/$name');
            if (photo.existsSync()) photos.add(OutgoingPhoto(Uint8List.fromList(await photo.readAsBytes()), name));
          }
          String text(String key) => json[key] is String ? json[key] as String : '';
          return ComposeDraft(
            body: text('body'),
            carId: text('carId'),
            question: json['question'] == true,
            topic: text('topic'),
            photos: photos,
            groupId: group,
          );
        } on Object {
          return null;
        }
      });

  @override
  Future<void> write(ComposeDraft draft) => _queue(() async {
        final dir = await _dir();
        if (dir.existsSync()) await dir.delete(recursive: true);
        if (draft.isEmpty) return;
        await dir.create(recursive: true);
        final names = <String>[];
        for (final (i, photo) in draft.photos.indexed) {
          final name = 'photo-$i.jpg';
          await File('${dir.path}/$name').writeAsBytes(photo.bytes, flush: true);
          names.add(name);
        }
        await File('${dir.path}/draft.json').writeAsString(jsonEncode({
          'body': draft.body,
          'carId': draft.carId,
          'question': draft.question,
          'topic': draft.topic,
          'photos': names,
          if (draft.groupId != null) 'groupId': draft.groupId,
        }), flush: true);
      });

  @override
  Future<void> clear() => _queue(() async {
        final dir = await _dir();
        if (dir.existsSync()) await dir.delete(recursive: true);
      });
}
