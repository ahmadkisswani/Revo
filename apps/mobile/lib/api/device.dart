import 'dart:convert';
import 'dart:io' show Platform;
import 'dart:math';

import 'storage.dart';

/// What the phone tells the API it is (ADR 0074): a random id made once and kept, and a name
/// people see in "Where I'm signed in".
class DeviceIdentity {
  const DeviceIdentity({required this.id, required this.name});

  final String id;
  final String name;
}

final _validId = RegExp(r'^[A-Za-z0-9_-]{8,100}$');

/// 24 random bytes as base64url: 32 characters, no padding, matches the API's check.
String newDeviceId([Random? random]) {
  final source = random ?? Random.secure();
  return base64Url.encode(List<int>.generate(24, (_) => source.nextInt(256)));
}

String defaultDeviceName() {
  if (Platform.isIOS) return 'iPhone';
  if (Platform.isAndroid) return 'Android phone';
  return 'Phone';
}

Future<DeviceIdentity> loadDevice(KeyValueStore store) async {
  const key = 'revo.deviceId';
  var id = await store.read(key);
  if (id == null || !_validId.hasMatch(id)) {
    id = newDeviceId();
    await store.write(key, id);
  }
  return DeviceIdentity(id: id, name: defaultDeviceName());
}
