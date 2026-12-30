import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:revo/features/chats/data/chats_repository.dart';
import 'package:revo/features/compose/data/draft_store.dart';

void main() {
  late Directory folder;
  setUp(() async => folder = await Directory.systemTemp.createTemp('revo-draft'));
  tearDown(() async {
    if (folder.existsSync()) await folder.delete(recursive: true);
  });

  test('a draft with photos is kept in files and comes back after a restart', () async {
    final photo = OutgoingPhoto(Uint8List.fromList([1, 2, 3, 4]), 'a.jpg');
    await FileDraftStore(() async => folder)
        .write(ComposeDraft(body: 'Half written', carId: 'car1', question: true, topic: 'BMW', photos: [photo]));

    // A new store, like the app opened again.
    final back = await FileDraftStore(() async => folder).read();
    expect(back, isNotNull);
    expect(back!.body, 'Half written');
    expect(back.carId, 'car1');
    expect(back.question, isTrue);
    expect(back.topic, 'BMW');
    expect(back.photos.single.bytes, [1, 2, 3, 4]);
    // Not the group's draft.
    expect(await FileDraftStore(() async => folder).read(groupId: 'g1'), isNull);
  });

  test('clear and an empty draft delete everything', () async {
    final store = FileDraftStore(() async => folder);
    await store.write(const ComposeDraft(body: 'x'));
    await store.clear();
    expect(await store.read(), isNull);
    expect(Directory('${folder.path}/compose-draft').existsSync(), isFalse);

    await store.write(const ComposeDraft(body: 'y'));
    await store.write(const ComposeDraft());
    expect(await store.read(), isNull);
  });

  test('a draft is only for its account: another account gets nothing and the draft is deleted', () async {
    final store = FileDraftStore(() async => folder);
    await store.write(const ComposeDraft(body: 'Mine', accountId: 'u-a', key: 'k1234567'));
    final mine = await store.read(accountId: 'u-a');
    expect(mine?.body, 'Mine');
    expect(mine?.key, 'k1234567');

    expect(await store.read(accountId: 'u-b'), isNull);
    expect(await store.read(accountId: 'u-a'), isNull);
  });

  test('retry keys are new each time and fit the API (8-64 letters, digits, - or _)', () {
    final a = newIdempotencyKey();
    expect(a, matches(RegExp(r'^[A-Za-z0-9_-]{8,64}$')));
    expect(newIdempotencyKey(), isNot(a));
  });
}
