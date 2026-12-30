import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:revo/features/chats/data/photo_metadata.dart';

// The same photos the API tests use: a GPS place, a camera name, XMP, a comment, IPTC and data
// after the end of the JPEG.
Uint8List fixture(String name) => File('../api/tests/fixtures/$name').readAsBytesSync();

const secrets = ['SecretCam', 'GPSLatitude', 'GPS comment', 'GPSPLACE', 'GPSTRAILER', 'GPS 31.95N'];
bool hasSecret(Uint8List b) {
  final text = String.fromCharCodes(b);
  return secrets.any(text.contains);
}

bool hasGpsTag(Uint8List b) {
  for (var i = 0; i + 1 < b.length; i++) {
    if ((b[i] == 0x88 && b[i + 1] == 0x25) || (b[i] == 0x25 && b[i + 1] == 0x88)) return true;
  }
  return false;
}

void main() {
  test('a JPEG loses its GPS place and other hidden data, and keeps its orientation', () {
    final original = fixture('gps.jpg');
    expect(hasSecret(original), isTrue);
    expect(hasGpsTag(original), isTrue);
    final clean = stripPhotoMetadata(original);
    expect(hasSecret(clean), isFalse);
    expect(hasGpsTag(clean), isFalse);
    expect(clean.sublist(0, 2), [0xff, 0xd8]);
    expect(clean.sublist(clean.length - 2), [0xff, 0xd9]);
    expect(String.fromCharCodes(clean), contains('Exif\u0000\u0000MM\u0000*'));
    expect(String.fromCharCodes(clean), contains('\u0001\u0012\u0000\u0003\u0000\u0000\u0000\u0001\u0000\u0006'));
  });

  test('PNG and WebP lose their text, EXIF and XMP', () {
    for (final name in ['gps.png', 'gps.webp']) {
      final original = fixture(name);
      expect(hasSecret(original), isTrue, reason: name);
      final clean = stripPhotoMetadata(original);
      expect(hasSecret(clean), isFalse, reason: name);
      expect(hasGpsTag(clean), isFalse, reason: name);
    }
  });

  test('a broken file is sent as it is (the server strips or refuses it)', () {
    final broken = Uint8List.fromList(fixture('gps.jpg').sublist(0, 200));
    expect(stripPhotoMetadata(broken), same(broken));
  });
}
