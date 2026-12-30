import 'package:flutter_test/flutter_test.dart';
import 'package:revo/features/groups/data/group_controller.dart';

import '../support/fake_api.dart';
import '../support/groups_fixtures.dart';
import '../support/test_app.dart';

void main() {
  test('join a public group: active member; leave: not in it again', () async {
    final api = FakeApi(groupRoutes());
    final services = await makeServices(api);
    final group = GroupController(services.groups, 'g1');

    await group.load();
    expect(group.group!.me, isNull);
    expect(group.group!.canRead, isTrue);

    await group.join();
    expect(group.group!.me!.status, 'active');
    expect(group.group!.memberCount, 231);
    expect(api.count('POST /groups/g1/join'), 1);

    await group.leave();
    expect(group.group!.me, isNull);
    expect(api.count('POST /groups/g1/leave'), 1);
  });

  test('ask to join a private group: request sent, posts stay locked; cancel takes it back', () async {
    final api = FakeApi(groupRoutes());
    final services = await makeServices(api);
    final group = GroupController(services.groups, 'g3');

    await group.load();
    expect(group.group!.canRead, isFalse);

    await group.join();
    expect(group.group!.me!.status, 'pending');
    expect(group.group!.canRead, isFalse);

    await group.leave();
    expect(group.group!.me, isNull);
  });

  test('a group the server hides (gone or blocked: 404) keeps the error, no group', () async {
    final services = await makeServices(FakeApi(groupRoutes()));
    final group = GroupController(services.groups, 'g9');
    await group.load();
    expect(group.group, isNull);
    expect(group.error, isNotNull);
  });
}
