import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:revo/api/live.dart';

import '../support/chat_fixtures.dart';
import '../support/fake_api.dart';
import '../support/test_app.dart';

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
  testWidgets('the live connection closes in the background and opens again in front', (tester) async {
    final sockets = <_Socket>[];
    final services = await makeServices(FakeApi(chatRoutes()), liveConnector: (_, __) async {
      final socket = _Socket();
      sockets.add(socket);
      return socket;
    });
    await pumpApp(tester, services, home: const SizedBox());
    final binding = tester.binding;
    binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    services.live.start();
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 10)));
    await tester.pump();
    expect(sockets, hasLength(1));
    expect(services.live.isOpen.value, isTrue);

    binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    await tester.pump();
    expect(services.live.paused, isTrue);
    expect(services.live.isOpen.value, isFalse);
    expect(sockets.single.closeCode, 1000);

    binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 10)));
    await tester.pump();
    expect(services.live.paused, isFalse);
    expect(sockets, hasLength(2));
    expect(services.live.isOpen.value, isTrue);
    // Back in front, the resync reloads the Inbox: let that request finish.
    await settle(tester);
    expect(services.inbox.data, isNotNull);

    await services.live.stop();
    await settle(tester);
  });
}
