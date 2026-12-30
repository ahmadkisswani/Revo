import 'package:flutter_test/flutter_test.dart';
import 'package:revo/features/compose/data/compose_controller.dart';
import 'package:revo/features/compose/data/draft_store.dart';

import '../support/fake_api.dart';
import '../support/test_app.dart';

void main() {
  test('a 404 (the first post was deleted) gives the next try a new key; other errors keep it', () async {
    var status = 500;
    final api = FakeApi({'POST /posts': (_, __) => FakeResponse(status, problem(status, 'x'))});
    final services = await makeServices(api);
    final controller = ComposeController(repository: services.compose, drafts: MemoryDraftStore())..setBody('Hello');

    final first = controller.key;
    await controller.submit();
    expect(controller.key, first);

    status = 404;
    await controller.submit();
    expect(controller.key, isNot(first));
  });
}
