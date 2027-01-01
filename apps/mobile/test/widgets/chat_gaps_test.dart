import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:revo/api/live.dart';
import 'package:revo/features/chats/ui/thread_screen.dart';

import '../support/chat_fixtures.dart';
import '../support/fake_api.dart';
import '../support/fake_recorder.dart';
import '../support/test_app.dart';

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

/// Answers the voice note file with raw bytes (the fake API only answers JSON).
class _BytesApi extends FakeApi {
  _BytesApi(super.routes, this.bytes);

  final Uint8List bytes;

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) {
    if (options.uri.path.endsWith('/media/v1')) {
      requests.add(options);
      return Future.value(ResponseBody.fromBytes(bytes, 200, headers: {
        Headers.contentTypeHeader: ['audio/webm'],
      }));
    }
    return super.fetch(options, requestStream, cancelFuture);
  }
}

Map<String, Object?> _thread(List<Map<String, Object?>> items, {String? cursor}) =>
    {...threadJson, 'items': items, 'nextCursor': cursor};

List<Map<String, Object?>> get _items => (threadJson['items']! as List).cast<Map<String, Object?>>();

Future<void> _longPress(WidgetTester tester, String id) async {
  await tester.longPress(find.byKey(Key('msg.$id')));
  await settle(tester);
}

void main() {
  testWidgets('scrolling up loads older messages with the cursor, once per page', (tester) async {
    phone(tester);
    final cursors = <String?>[];
    final api = FakeApi({
      ...chatRoutes(),
      'GET /chats/c1': (request, _) {
        final cursor = request.queryParameters['cursor'] as String?;
        cursors.add(cursor);
        if (cursor == 'cur1') {
          return FakeResponse(200, _thread([message('m0', 'Older hello from last week', const Duration(days: 6))]));
        }
        return FakeResponse(200, _thread(_items, cursor: 'cur1'));
      },
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));
    await tester.dragUntilVisible(
        find.text('Older hello from last week'), find.byKey(const Key('thread.list')), const Offset(0, 300));
    await settle(tester);
    expect(find.text('Older hello from last week'), findsOneWidget);
    expect(cursors.where((c) => c == 'cur1').length, 1);
    // Older messages sit above the newest page: the newest stays at the bottom.
    expect(find.text('Saw your Supra at the Dead Sea run. Clean build!'), findsOneWidget);
  });

  testWidgets('a live change on an older loaded message shows (reaction, then unsend)', (tester) async {
    phone(tester);
    var state = 'plain';
    final socket = _Socket();
    final api = FakeApi({
      ...chatRoutes(),
      'GET /chats/c1': (request, _) {
        if (request.queryParameters['cursor'] == 'cur1') {
          return FakeResponse(
              200,
              _thread([
                if (state != 'gone')
                  message('m0', 'Older hello from last week', const Duration(days: 6),
                      reactions: state == 'reacted' ? [{'emoji': '😮', 'accountId': 'u-c1'}] : const []),
              ]));
        }
        return FakeResponse(200, _thread(_items, cursor: 'cur1'));
      },
    });
    final services = await makeServices(api, liveConnector: (_, __) async => socket);
    await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));
    services.live.start();
    await tester.dragUntilVisible(
        find.text('Older hello from last week'), find.byKey(const Key('thread.list')), const Offset(0, 300));
    await settle(tester);
    expect(find.byKey(const Key('msg.reactions.m0')), findsNothing);

    state = 'reacted';
    socket.controller.add('{"type":"chat","chatId":"c1"}');
    await settle(tester);
    expect(find.byKey(const Key('msg.reactions.m0')), findsOneWidget);

    state = 'gone';
    socket.controller.add('{"type":"chat","chatId":"c1"}');
    await settle(tester);
    expect(find.text('Older hello from last week'), findsNothing);
    expect(find.text('Saw your Supra at the Dead Sea run. Clean build!'), findsOneWidget);
    await services.live.stop();
  });

  testWidgets('reactions: the chip shows, long-press reacts, the same one takes it back', (tester) async {
    phone(tester);
    final sent = <Object?>[];
    final api = FakeApi({
      ...chatRoutes(),
      'PUT /chats/c1/messages/m6/reaction': (_, body) {
        sent.add((body as Map)['emoji']);
        return const FakeResponse(204);
      },
      'PUT /chats/c1/messages/m2/reaction': (_, body) {
        sent.add((body as Map)['emoji']);
        return const FakeResponse(204);
      },
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));
    expect(find.byKey(const Key('msg.reactions.m6')), findsOneWidget);

    await _longPress(tester, 'm6');
    expect(find.byKey(const Key('msg.actions')), findsOneWidget);
    expect(find.byKey(const Key('msg.unsend')), findsOneWidget);
    await tester.tap(find.byKey(const Key('msg.react.😮')));
    await settle(tester);
    expect(sent, ['😮']);
    expect(api.count('GET /chats/c1'), greaterThanOrEqualTo(2));

    await tester.dragUntilVisible(find.byKey(const Key('msg.m2')), find.byKey(const Key('thread.list')), const Offset(0, 200));
    await tester.tap(find.byKey(const Key('msg.reactions.m2')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('msg.react.❤️')));
    await settle(tester);
    expect(sent, ['😮', null]);
  });

  testWidgets("someone else's reaction arrives live", (tester) async {
    phone(tester);
    var reacted = false;
    final socket = _Socket();
    final api = FakeApi({
      ...chatRoutes(),
      'GET /chats/c1': (_, __) => FakeResponse(
          200,
          _thread([
            for (final m in _items)
              m['id'] == 'm4' && reacted
                  ? {...m, 'reactions': [{'emoji': '😡', 'accountId': 'me'}, {'emoji': '😢', 'accountId': 'u-c1'}]}
                  : m,
          ])),
    });
    final services = await makeServices(api, liveConnector: (_, __) async => socket);
    await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));
    services.live.start();
    await settle(tester);
    expect(find.byKey(const Key('msg.reactions.m4')), findsNothing);
    reacted = true;
    socket.controller.add('{"type":"chat","chatId":"c1"}');
    await settle(tester);
    expect(find.byKey(const Key('msg.reactions.m4')), findsOneWidget);
    expect(find.descendant(of: find.byKey(const Key('msg.reactions.m4')), matching: find.text('2')), findsOneWidget);
    await services.live.stop();
  });

  testWidgets('unsend my message: gone for both; theirs has no Unsend', (tester) async {
    phone(tester);
    var gone = false;
    final api = FakeApi({
      ...chatRoutes(),
      'GET /chats/c1': (_, __) => FakeResponse(200, _thread(_items.where((m) => !(gone && m['id'] == 'm6')).toList())),
      'DELETE /chats/c1/messages/m6': (_, __) {
        gone = true;
        return const FakeResponse(204);
      },
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));

    await _longPress(tester, 'm4');
    expect(find.byKey(const Key('msg.unsend')), findsNothing);
    expect(find.byKey(const Key('msg.copy')), findsOneWidget);
    await tester.tapAt(const Offset(10, 10));
    await settle(tester);

    await _longPress(tester, 'm6');
    await tester.tap(find.byKey(const Key('msg.unsend')));
    await settle(tester);
    expect(api.count('DELETE /chats/c1/messages/m6'), 1);
    expect(find.text('Yes, see you there 👍'), findsNothing);
  });

  testWidgets('unsend refused by the server: the message comes back with the reason', (tester) async {
    phone(tester);
    final api = FakeApi({
      ...chatRoutes(),
      'DELETE /chats/c1/messages/m6': (_, __) => FakeResponse(403, problem(403, 'forbidden')),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));
    await _longPress(tester, 'm6');
    await tester.tap(find.byKey(const Key('msg.unsend')));
    await settle(tester);
    expect(find.text('Yes, see you there 👍'), findsOneWidget);
    expect(find.byType(SnackBar), findsOneWidget);
  });

  testWidgets('unsend that fails for any reason (not an API answer) brings the message back', (tester) async {
    phone(tester);
    final api = FakeApi({
      ...chatRoutes(),
      'DELETE /chats/c1/messages/m6': (_, __) => throw StateError('connection lost'),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));
    await _longPress(tester, 'm6');
    await tester.tap(find.byKey(const Key('msg.unsend')));
    await settle(tester);
    expect(find.text('Yes, see you there 👍'), findsOneWidget);
    expect(find.byType(SnackBar), findsOneWidget);
  });

  testWidgets('voice: tap the mic (permission asked then), stop sends the note like the website', (tester) async {
    phone(tester);
    FormData? sent;
    final api = FakeApi({
      ...chatRoutes(),
      'POST /chats/c1/messages': (_, body) {
        sent = body as FormData;
        return FakeResponse(201, message('m7', '', Duration.zero, mine: true, media: [
          {'kind': 'voice', 'url': '/api/v1/chats/c1/media/v7', 'ms': 3200, 'peaks': [1, 2, 3]},
        ]));
      },
    });
    final mic = FakeRecorder();
    final services = await makeServices(api);
    await pumpApp(tester, services, home: ThreadScreen.chat(chatId: 'c1', recorder: () => mic));
    expect(mic.asks, 0);

    await tester.tap(find.byKey(const Key('thread.record')));
    await settle(tester);
    expect(mic.asks, 1);
    expect(find.byKey(const Key('thread.recording')), findsOneWidget);
    expect(find.text('Recording… tap stop to send'), findsOneWidget);
    await tester.pump(const Duration(seconds: 3));
    expect(find.text('0:03'), findsOneWidget);

    await tester.tap(find.byKey(const Key('thread.stop')));
    await settle(tester);
    final fields = {for (final f in sent!.fields) f.key: f.value};
    expect(fields['voiceMs'], '3200');
    expect((jsonDecode(fields['peaks']!) as List).length, 5);
    expect(sent!.files.single.key, 'voice');
    expect(find.byKey(const Key('thread.recording')), findsNothing);
    expect(find.text('0:03'), findsOneWidget);
  });

  testWidgets('voice: cancel throws it away; a denied microphone says how to allow it', (tester) async {
    phone(tester);
    final api = FakeApi(chatRoutes());
    final mic = FakeRecorder();
    final services = await makeServices(api);
    await pumpApp(tester, services, home: ThreadScreen.chat(chatId: 'c1', recorder: () => mic));

    await tester.tap(find.byKey(const Key('thread.record')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('thread.cancelRecording')));
    await settle(tester);
    expect(mic.cancels, 1);
    expect(api.count('POST /chats/c1/messages'), 0);

    mic.allow = false;
    await tester.tap(find.byKey(const Key('thread.record')));
    await settle(tester);
    expect(find.text('Allow the microphone to send voice notes.'), findsOneWidget);
    expect(mic.starts, 1);
  });

  testWidgets('voice: stops and sends by itself at 2 minutes', (tester) async {
    phone(tester);
    final api = FakeApi({
      ...chatRoutes(),
      'POST /chats/c1/messages': (_, __) => FakeResponse(201, message('m7', '', Duration.zero, mine: true)),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: ThreadScreen.chat(chatId: 'c1', recorder: () => FakeRecorder(ms: 120000)));
    await tester.tap(find.byKey(const Key('thread.record')));
    await settle(tester);
    await tester.pump(const Duration(minutes: 2));
    await settle(tester);
    expect(api.count('POST /chats/c1/messages'), 1);
  });

  testWidgets('GIFs: the picker loads through /gifs and sends the GIPHY id', (tester) async {
    phone(tester);
    FormData? sent;
    final api = FakeApi({
      ...chatRoutes(),
      'POST /chats/c1/messages': (_, body) {
        sent = body as FormData;
        return FakeResponse(201, message('m7', '', Duration.zero, mine: true, media: [
          {'kind': 'gif', 'url': 'https://media.giphy.test/g2.gif', 'width': 200, 'height': 150},
        ]));
      },
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));
    await tester.tap(find.byKey(const Key('thread.gif')));
    await settle(tester);
    expect(find.byKey(const Key('gif.grid')), findsOneWidget);
    expect(api.requests.last.queryParameters['type'], 'gifs');
    await tester.tap(find.byKey(const Key('gif.item.g2')));
    await settle(tester);
    expect({for (final f in sent!.fields) f.key: f.value}['gif'], 'g2');
    expect(find.byKey(const Key('gif.picker')), findsNothing);
  });

  testWidgets('GIFs off on the server: the picker says so', (tester) async {
    phone(tester);
    final api = FakeApi({
      ...chatRoutes(),
      'GET /gifs': (_, __) => const FakeResponse(200, {'enabled': false, 'items': [], 'next': null}),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));
    await tester.tap(find.byKey(const Key('thread.gif')));
    await settle(tester);
    expect(find.text("GIFs aren't available right now."), findsOneWidget);
  });

  testWidgets('a WebM voice note on an iPhone says it cannot play here', (tester) async {
    phone(tester);
    debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
    try {
      final api = _BytesApi(chatRoutes(), Uint8List.fromList([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]));
      final services = await makeServices(api);
      await pumpApp(tester, services, home: const ThreadScreen.chat(chatId: 'c1'));
      await tester.tap(find.descendant(of: find.byKey(const Key('chat.voice')), matching: find.byType(IconButton)));
      await settle(tester);
      expect(find.byKey(const Key('chat.voiceUnplayable')), findsOneWidget);
      expect(find.text("This voice note can't play on this phone."), findsOneWidget);
    } finally {
      debugDefaultTargetPlatformOverride = null;
    }
  });
}
