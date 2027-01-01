import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:revo/api/live.dart';
import 'package:revo/features/chats/data/chats_repository.dart';
import 'package:revo/features/chats/ui/inbox_screen.dart';
import 'package:revo/features/chats/ui/thread_screen.dart';

import '../support/chat_fixtures.dart';
import '../support/fake_api.dart';
import '../support/test_app.dart';

/// A 1x1 PNG.
const _png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

void phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(780, 1688);
  tester.view.devicePixelRatio = 2;
  addTearDown(tester.view.reset);
}

class _Socket implements LiveSocket {
  final controller = StreamController<dynamic>();

  @override
  int? closeCode;

  @override
  Stream<dynamic> get messages => controller.stream;

  @override
  void send(String data) {}

  @override
  Future<void> close() async {
    closeCode ??= 1000;
    if (!controller.isClosed) await controller.close();
  }
}

void main() {
  testWidgets('the Inbox lists chats and Market conversations with names, previews and unread', (tester) async {
    phone(tester);
    final services = await makeServices(FakeApi(chatRoutes()));
    await pumpApp(tester, services, home: const InboxScreen());

    expect(find.text('Laith Haddad'), findsOneWidget);
    expect(find.text('Dana Farouk'), findsOneWidget);
    expect(find.text('Deleted account'), findsOneWidget);
    expect(find.text('1 unread'), findsOneWidget);
    expect(find.text('Requests'), findsOneWidget);
    expect(find.text('2 people want to message you'), findsOneWidget);
    expect(find.textContaining('Selling'), findsOneWidget);
    expect(find.text('You: \u2068تمام، نلتقي عند الدوار السابع\u2069'), findsOneWidget);
    expect(find.text('Photo'), findsOneWidget);
    expect(find.text('Voice note'), findsOneWidget);
  });

  testWidgets('an empty Inbox says so', (tester) async {
    phone(tester);
    final services = await makeServices(FakeApi({
      'GET /inbox': (_, __) => const FakeResponse(200, {
            'items': [],
            'unreadCount': 0,
            'requests': {'count': 0, 'preview': []},
          }),
    }));
    await pumpApp(tester, services, home: const InboxScreen());
    expect(find.text('No messages yet'), findsOneWidget);
  });

  testWidgets('a chat shows days, the shared listing, voice notes and Seen; marks it read', (tester) async {
    phone(tester);
    final api = FakeApi(chatRoutes());
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));
    await settle(tester);

    expect(find.text('Today'), findsOneWidget);
    expect(find.byKey(const Key('chat.voice')), findsOneWidget);
    expect(find.text('0:14'), findsOneWidget);
    expect(find.text('Seen'), findsOneWidget);
    expect(api.count('POST /chats/c1/read'), 1);

    // Older messages are above (the list starts at the newest).
    await tester.dragUntilVisible(find.text('Yesterday'), find.byKey(const Key('thread.list')), const Offset(0, 200));
    await settle(tester);
    expect(find.text('Yesterday'), findsOneWidget);
    expect(find.byKey(const Key('chat.listing')), findsOneWidget);
    expect(find.text('1998 Toyota Supra'), findsOneWidget);
  });

  testWidgets('sending text and a photo posts one multipart message and shows it', (tester) async {
    phone(tester);
    FormData? sent;
    final api = FakeApi({
      ...chatRoutes(),
      'POST /chats/c1/messages': (_, body) {
        sent = body as FormData;
        return FakeResponse(201, message('m7', 'On my way', Duration.zero, mine: true));
      },
    });
    final services = await makeServices(api,
        pickPhotos: (max) async => [OutgoingPhoto(Uint8List.fromList(base64Decode(_png)), 'a.png')]);
    await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));

    await tester.tap(find.byKey(const Key('thread.photos')));
    await settle(tester);
    expect(find.text('1 photo(s) ready to send'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('thread.text')), 'On my way');
    await tester.tap(find.byKey(const Key('thread.send')));
    await settle(tester);

    expect(sent!.fields.single.value, 'On my way');
    expect(sent!.files.single.key, 'photos');
    expect(find.text('On my way'), findsOneWidget);
    expect(find.text('1 photo(s) ready to send'), findsNothing);
  });

  testWidgets('a blocked person: "not available" and no reply box', (tester) async {
    phone(tester);
    final api = FakeApi({
      ...chatRoutes(),
      'POST /chats/c1/messages': (_, __) => FakeResponse(403, problem(403, 'forbidden', {'person': 'person.blocked'})),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));

    await tester.enterText(find.byKey(const Key('thread.text')), 'Hello?');
    await tester.pump();
    await tester.tap(find.byKey(const Key('thread.send')));
    await settle(tester);

    expect(find.text("This person isn't available."), findsOneWidget);
    expect(find.byKey(const Key('thread.text')), findsNothing);
    expect(find.text('Hello?'), findsNothing);
  });

  testWidgets('a server error on send is shown in words', (tester) async {
    phone(tester);
    final api = FakeApi({
      ...chatRoutes(),
      'POST /chats/c1/messages': (_, __) => FakeResponse(400, problem(400, 'validation', {'body': 'chat.tooLong'})),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));

    await tester.enterText(find.byKey(const Key('thread.text')), 'x');
    await tester.pump();
    await tester.tap(find.byKey(const Key('thread.send')));
    await settle(tester);
    expect(find.text('That message is too long.'), findsOneWidget);
  });

  testWidgets('a message request shows Accept and Decline instead of the reply box', (tester) async {
    phone(tester);
    final api = FakeApi({
      ...chatRoutes(),
      'GET /chats/c1': (_, __) => FakeResponse(200, {
            ...threadJson,
            'chat': chatSummary('c1', status: 'request', needsAnswer: true),
          }),
      'POST /chats/c1/accept': (_, __) => const FakeResponse(204),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));

    expect(find.byKey(const Key('thread.request')), findsOneWidget);
    expect(find.byKey(const Key('thread.text')), findsNothing);
    expect(api.count('POST /chats/c1/read'), 0);
    await tester.tap(find.byKey(const Key('thread.accept')));
    await settle(tester);
    expect(api.count('POST /chats/c1/accept'), 1);
  });

  testWidgets('a Market conversation shows the listing card and has no photo button', (tester) async {
    phone(tester);
    final services = await makeServices(FakeApi(chatRoutes()));
    await pumpApp(tester, services, home: const ThreadScreen.market(conversationId: 'cv1'));

    expect(find.byKey(const Key('chat.listing')), findsOneWidget);
    expect(find.text('Is the price final?'), findsOneWidget);
    expect(find.byKey(const Key('thread.photos')), findsNothing);
  });

  testWidgets('a live signal for this chat reloads it', (tester) async {
    phone(tester);
    final api = FakeApi(chatRoutes());
    final socket = _Socket();
    final services = await makeServices(api, liveConnector: (_, __) async => socket);
    await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));
    services.live.start();
    await settle(tester);
    final before = api.count('GET /chats/c1');

    socket.controller.add('{"type":"chat","chatId":"c1"}');
    await settle(tester);
    expect(api.count('GET /chats/c1'), before + 1);

    socket.controller.add('{"type":"chat","chatId":"other"}');
    await settle(tester);
    expect(api.count('GET /chats/c1'), before + 1);
    await services.live.stop();
  });
}
