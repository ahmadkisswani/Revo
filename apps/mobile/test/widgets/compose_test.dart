import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:revo/api/models.dart';
import 'package:revo/features/chats/data/chats_repository.dart';
import 'package:revo/features/compose/data/draft_store.dart';
import 'package:revo/features/compose/ui/compose_screen.dart';
import 'package:revo/features/post/ui/post_screen.dart';

import '../support/fake_api.dart';
import '../support/test_app.dart';

/// A 1x1 PNG.
final _png = base64Decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=');

void phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(780, 1688);
  tester.view.devicePixelRatio = 2;
  addTearDown(tester.view.reset);
}

Map<String, Object?> postJson(String id, String body, {bool mine = false}) => {
      'id': id,
      'kind': 'post',
      'author': {'id': 'u-me', 'name': 'Ahmad Kisswani', 'avatarUrl': null},
      'body': body,
      'photoUrls': <String>[],
      'car': null,
      'likeCount': 0,
      'commentCount': 0,
      'likedByMe': false,
      'savedByMe': false,
      'createdAt': testNow.toIso8601String(),
      'editedAt': null,
      'mine': mine,
      'canEdit': mine,
      'canDelete': mine,
    };

final _cars = [
  {'id': 'car1', 'ownerId': 'u-me', 'make': 'Toyota', 'model': 'GR86', 'year': 2022, 'nickname': null, 'photoUrl': null},
];

Map<String, FakeHandler> _routes({FakeHandler? create}) => {
      'GET /garage/me': (_, __) => FakeResponse(200, _cars),
      'POST /posts': create ?? (_, __) => FakeResponse(201, postJson('p7', 'Hello')),
      'GET /posts/p7': (_, __) => FakeResponse(200, postJson('p7', 'Hello', mine: true)),
      'GET /posts/p7/comments': (_, __) => const FakeResponse(200, {'items': [], 'nextCursor': null}),
    };

FakeResponse _blocked(String reason, String action) =>
    FakeResponse(422, problem(422, 'content_blocked', {'reason': reason, 'action': action}));

void main() {
  testWidgets('a new post sends words, car and photos in one form, then opens the post', (tester) async {
    phone(tester);
    FormData? sent;
    final drafts = MemoryDraftStore();
    final services = await makeServices(
      FakeApi(_routes(create: (_, body) {
        sent = body as FormData;
        return FakeResponse(201, postJson('p7', 'Hello'));
      })),
      drafts: drafts,
      pickPhotos: (max) async => [OutgoingPhoto(Uint8List.fromList(_png), 'a.png')],
    );
    await pumpApp(tester, services, home: const ComposeScreen());

    expect(find.text('Up to 4 photos. (0/4)'), findsOneWidget);
    await tester.tap(find.byKey(const Key('compose.photos')));
    await settle(tester);
    expect(find.text('Up to 4 photos. (1/4)'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('compose.text')), 'Hello');
    await tester.tap(find.text('No car'));
    await settle(tester);
    await tester.tap(find.text('\u20682022 Toyota GR86\u2069').last);
    await settle(tester);
    await tester.tap(find.byKey(const Key('compose.share')));
    await settle(tester);

    expect(sent, isNotNull);
    expect(Map.fromEntries(sent!.fields), {'body': 'Hello', 'carId': 'car1'});
    expect(sent!.files.single.key, 'photos');
    expect(find.byType(PostScreen), findsOneWidget);
    expect(drafts.draft, isNull);
  });

  testWidgets('a self-harm answer shows the caring message, not rules; the draft is kept', (tester) async {
    phone(tester);
    final drafts = MemoryDraftStore();
    final services = await makeServices(FakeApi(_routes(create: (_, __) => _blocked('self-harm', 'blocked'))), drafts: drafts);
    await pumpApp(tester, services, home: const ComposeScreen());

    await tester.enterText(find.byKey(const Key('compose.text')), 'something');
    await tester.tap(find.byKey(const Key('compose.share')));
    await settle(tester);

    expect(
      find.text("We didn't post this because it could hurt someone. If you are going through a hard time, you are "
          'not alone: talk to someone you trust. In an emergency in Jordan, call 911.'),
      findsOneWidget,
    );
    expect(find.byType(ComposeScreen), findsOneWidget);
    expect(drafts.draft?.body, 'something');
  });

  testWidgets('a blocked post says why and what happened to the account, like the website', (tester) async {
    phone(tester);
    final services = await makeServices(FakeApi(_routes(create: (_, __) => _blocked('words', 'warning'))));
    await pumpApp(tester, services, home: const ComposeScreen());

    await tester.enterText(find.byKey(const Key('compose.text')), 'bad');
    await tester.tap(find.byKey(const Key('compose.share')));
    await settle(tester);

    expect(
      find.text("This can't be posted: it breaks Revo's rules. It has bad words. "
          'This is your warning. Next time, your account will be suspended.'),
      findsOneWidget,
    );
  });

  testWidgets('offline: the post stays and can be sent again', (tester) async {
    phone(tester);
    var tries = 0;
    final keys = <Object?>[];
    final services = await makeServices(FakeApi(_routes(create: (request, __) {
      tries++;
      keys.add(request.headers['Idempotency-Key']);
      if (tries == 1) throw DioException.connectionError(requestOptions: request, reason: 'offline');
      return FakeResponse(201, postJson('p7', 'Hello'));
    })));
    await pumpApp(tester, services, home: const ComposeScreen());

    await tester.enterText(find.byKey(const Key('compose.text')), 'Hello');
    await tester.tap(find.byKey(const Key('compose.share')));
    await settle(tester);
    expect(find.byKey(const Key('compose.error')), findsOneWidget);
    expect(find.text('Try again'), findsOneWidget);

    await tester.tap(find.byKey(const Key('compose.share')));
    await settle(tester);
    expect(tries, 2);
    // The same key both times: if the first one was saved, the server answers with that post.
    expect(keys[0], isA<String>());
    expect(keys[1], keys[0]);
    expect(find.byType(PostScreen), findsOneWidget);
  });

  testWidgets('a kept draft comes back when the composer opens', (tester) async {
    phone(tester);
    final drafts = MemoryDraftStore()..draft = const ComposeDraft(body: 'Half written');
    final services = await makeServices(FakeApi(_routes()), drafts: drafts);
    await pumpApp(tester, services, home: const ComposeScreen());

    expect(find.text('Half written'), findsOneWidget);
    expect(find.text('Draft saved on this phone'), findsOneWidget);
  });

  testWidgets('signing out deletes the draft', (tester) async {
    final drafts = MemoryDraftStore()..draft = const ComposeDraft(body: 'Half written');
    final services = await makeServices(
      FakeApi({'POST /auth/sign-out': (_, __) => const FakeResponse(204)}),
      drafts: drafts,
    );
    final done = services.session.signOut();
    await settle(tester);
    await done;
    await tester.pump();

    expect(drafts.draft, isNull);
  });

  testWidgets('my post can be edited and deleted after asking', (tester) async {
    phone(tester);
    var deleted = 0;
    String? editedBody;
    final services = await makeServices(FakeApi({
      ..._routes(),
      'PATCH /posts/p7': (_, body) {
        editedBody = (body as Map)['body'] as String;
        return FakeResponse(200, {...postJson('p7', editedBody!, mine: true), 'editedAt': testNow.toIso8601String()});
      },
      'DELETE /posts/p7': (_, __) {
        deleted++;
        return const FakeResponse(204);
      },
    }));
    String? gone;
    await pumpApp(tester, services,
        home: PostScreen(postId: 'p7', initial: Post.fromJson(postJson('p7', 'Hello', mine: true)), onDeleted: (id) => gone = id));

    await tester.tap(find.byKey(const Key('post.more')));
    await settle(tester);
    await tester.tap(find.text('Edit post'));
    await settle(tester);
    await tester.enterText(find.byKey(const Key('edit.text')), 'Hello again');
    await tester.tap(find.byKey(const Key('edit.save')));
    await settle(tester);
    await tester.pump(const Duration(seconds: 1));
    expect(editedBody, 'Hello again');
    expect(find.text('Hello again'), findsOneWidget);

    await tester.tap(find.byKey(const Key('post.more')));
    await settle(tester);
    await tester.tap(find.text('Delete post'));
    await settle(tester);
    expect(find.text("Delete this post? This can't be undone."), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await settle(tester);
    await tester.pump(const Duration(seconds: 1));
    expect(deleted, 0);

    await tester.tap(find.byKey(const Key('post.more')));
    await settle(tester);
    await tester.tap(find.text('Delete post'));
    await settle(tester);
    await tester.tap(find.byKey(const Key('post.deleteConfirm')));
    await settle(tester);
    expect(deleted, 1);
    expect(gone, 'p7');
  });

  testWidgets('someone else\'s post has no edit or delete', (tester) async {
    phone(tester);
    final services = await makeServices(FakeApi({
      'GET /posts/p8': (_, __) => FakeResponse(200, postJson('p8', 'Theirs')),
      'GET /posts/p8/comments': (_, __) => const FakeResponse(200, {'items': [], 'nextCursor': null}),
    }));
    await pumpApp(tester, services, home: const PostScreen(postId: 'p8'));
    expect(find.byKey(const Key('post.more')), findsNothing);
  });

  testWidgets('signing out while the composer is open leaves no draft behind', (tester) async {
    phone(tester);
    final drafts = MemoryDraftStore();
    final services = await makeServices(
      FakeApi({..._routes(), 'POST /auth/sign-out': (_, __) => const FakeResponse(204)}),
      drafts: drafts,
    );
    await pumpApp(tester, services, home: const ComposeScreen());
    await tester.enterText(find.byKey(const Key('compose.text')), 'Private words');

    final done = services.session.signOut();
    await settle(tester);
    await done;
    // The composer closes (the app shows sign-in), with a save still waiting.
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 1));

    expect(drafts.draft, isNull);
  });

  testWidgets("another account's draft is never shown, and it is deleted", (tester) async {
    phone(tester);
    final drafts = MemoryDraftStore()..draft = const ComposeDraft(body: 'Secret of A', accountId: 'u-a');
    final services = await makeServices(
      FakeApi({
        ..._routes(),
        'GET /auth/session': (_, __) => const FakeResponse(200, {
              'id': 'u-b',
              'username': 'b',
              'displayName': 'B',
              'email': 'b@example.com',
              'emailVerified': true,
            }),
      }),
      drafts: drafts,
    );
    final started = services.session.start();
    await settle(tester);
    await started;
    expect(services.session.user?.id, 'u-b');

    await pumpApp(tester, services, home: const ComposeScreen());
    expect(find.text('Secret of A'), findsNothing);
    expect(drafts.draft, isNull);
  });

  testWidgets('a big photo is sent like on the website; the server decides', (tester) async {
    phone(tester);
    FormData? sent;
    final services = await makeServices(
      FakeApi(_routes(create: (_, body) {
        sent = body as FormData;
        return FakeResponse(400, problem(400, 'validation', {'photos': 'photo.tooBig'}));
      })),
      pickPhotos: (_) async => [OutgoingPhoto(Uint8List(6 * 1024 * 1024), 'big.jpg')],
    );
    await pumpApp(tester, services, home: const ComposeScreen());
    await tester.tap(find.byKey(const Key('compose.photos')));
    await settle(tester);
    expect(find.text('Up to 4 photos. (1/4)'), findsOneWidget);

    await tester.tap(find.byKey(const Key('compose.share')));
    await settle(tester);
    expect(sent!.files, hasLength(1));
    expect(find.text('This photo is too big'), findsOneWidget);
  });

  testWidgets('an answer with no message code shows "something went wrong", not a crash', (tester) async {
    phone(tester);
    final services = await makeServices(
      FakeApi(_routes(create: (_, __) => FakeResponse(409, problem(409, 'conflict')))),
    );
    await pumpApp(tester, services, home: const ComposeScreen());
    await tester.enterText(find.byKey(const Key('compose.text')), 'Hello');
    await tester.tap(find.byKey(const Key('compose.share')));
    await settle(tester);

    expect(find.byKey(const Key('compose.error')), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
