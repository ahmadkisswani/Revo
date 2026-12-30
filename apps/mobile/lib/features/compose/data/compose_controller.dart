import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../../api/api_error.dart';
import '../../../api/models.dart';
import '../../../l10n/messages.dart';
import '../../chats/data/chats_repository.dart';
import 'compose_repository.dart';
import 'draft_store.dart';

/// The new-post form's state: what is typed and picked, the draft on the phone, sending with
/// progress, and the server's answer. Every rule (empty post, limits, moderation) is the API's.
class ComposeController extends ChangeNotifier {
  ComposeController({required ComposeRepository repository, required DraftStore drafts, this.groupId, this.initialBody = '', bool question = false})
      : _repository = repository,
        _drafts = drafts,
        body = initialBody,
        question = groupId == null && question;

  final ComposeRepository _repository;
  final DraftStore _drafts;

  /// Posting inside this group (the website's `/post/new?group=<id>`); no question then.
  final String? groupId;
  final String initialBody;

  String body;
  String carId = '';
  bool question;
  String topic = '';
  List<OutgoingPhoto> photos = const [];
  List<GarageCar> cars = const [];

  /// A draft from an earlier visit was put back.
  bool restored = false;
  bool sending = false;

  /// 0..1 while photos and words are on their way.
  double? progress;

  /// A message code for [messageFor] (e.g. "content.blocked.words", "offline").
  String? error;
  Timer? _save;
  bool _disposed = false;

  /// The last send failed without an answer from the server (offline, timeout, 5xx): try again.
  bool get canRetry => error == 'offline' || error == 'generic';

  Future<void> start() async {
    final draft = await _drafts.read(groupId: groupId);
    if (draft != null && !draft.isEmpty && !_disposed) {
      body = draft.body;
      carId = draft.carId;
      question = groupId == null && draft.question;
      topic = draft.topic;
      photos = draft.photos;
      restored = true;
      notifyListeners();
    }
    try {
      final mine = await _repository.myCars();
      if (_disposed) return;
      cars = mine;
      // A car that was deleted since the draft was kept.
      if (carId.isNotEmpty && !mine.any((car) => car.id == carId)) carId = '';
      notifyListeners();
    } on Object {
      // No car list (offline): the post can still be sent without a car.
    }
  }

  void setBody(String value) => _change(() => body = value);
  void setCar(String value) => _change(() => carId = value);
  void setQuestion(bool value) => _change(() => question = groupId == null && value);
  void setTopic(String value) => _change(() => topic = value);
  void removePhoto(int index) => _change(() => photos = [...photos]..removeAt(index));

  /// Places left for photos (the website shows the add button until 4).
  int get photoRoom => maxPostPhotos - photos.length;

  void addPhotos(List<OutgoingPhoto> picked) {
    final fits = picked.where((photo) => photo.bytes.length <= maxPhotoBytes).toList();
    _change(() {
      photos = [...photos, ...fits].take(maxPostPhotos).toList();
      error = fits.length < picked.length ? 'photo.tooBig' : null;
    });
  }

  void _change(void Function() apply) {
    apply();
    notifyListeners();
    _save?.cancel();
    _save = Timer(const Duration(milliseconds: 400), _saveNow);
  }

  void _saveNow() {
    _save?.cancel();
    _save = null;
    unawaited(_drafts.write(_draft()).catchError((_) {}));
  }

  ComposeDraft _draft() =>
      ComposeDraft(body: body, carId: carId, question: question, topic: topic, photos: photos, groupId: groupId);

  /// Sends the post. Null when it failed ([error] says why; the draft is kept).
  Future<Post?> submit() async {
    if (sending) return null;
    _save?.cancel();
    sending = true;
    progress = photos.isEmpty ? null : 0;
    error = null;
    notifyListeners();
    try {
      final post = await _repository.create(
        NewPostInput(body: body, carId: carId, photos: photos, groupId: groupId, question: question, topic: topic),
        onProgress: photos.isEmpty
            ? null
            : (value) {
                progress = value;
                if (!_disposed) notifyListeners();
              },
      );
      await _drafts.clear();
      return post;
    } on ApiException catch (failure) {
      final errors = formErrorsFrom(failure);
      error = errors.form ?? errors.fields.values.first;
      await _drafts.write(_draft()).catchError((_) {});
      return null;
    } on Object {
      error = 'generic';
      return null;
    } finally {
      sending = false;
      progress = null;
      if (!_disposed) notifyListeners();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    // Closing the screen (or the app) keeps what was typed.
    if (_save != null) _saveNow();
    super.dispose();
  }
}
