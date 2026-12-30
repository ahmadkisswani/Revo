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

  test('hostile sizes and data after the end: sent as they are or cleaned, never a loop', () {
    List<int> le(int n) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff];
    Uint8List webp(int riff, List<int> chunks) =>
        Uint8List.fromList([...'RIFF'.codeUnits, ...le(riff), ...'WEBP'.codeUnits, ...chunks]);
    for (final size in [0x80000000, 0xffffffff, 1000]) {
      final bad = webp(12, [...'VP8 '.codeUnits, ...le(size)]);
      expect(stripPhotoMetadata(bad), same(bad));
    }
    final original = fixture('gps.webp');
    final withTail = Uint8List.fromList([...original, ...'EXIFGPSTRAILER'.codeUnits]);
    final clean = stripPhotoMetadata(withTail);
    expect(hasSecret(clean), isFalse);
    expect(ByteData.sublistView(clean).getUint32(4, Endian.little), clean.length - 8);

    final jfxx = Uint8List.fromList([0xff, 0xd8, 0xff, 0xe0, 0, 11, ...'JFXX'.codeUnits, 0, 0x10, 1, 2, 3, 0xff, 0xd9]);
    expect(stripPhotoMetadata(jfxx), [0xff, 0xd8, 0xff, 0xd9]);

    // Damaged copies of all three kinds finish fast.
    var seed = 12345;
    int next(int max) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % max;
    final watch = Stopwatch()..start();
    for (final name in ['gps.jpg', 'gps.png', 'gps.webp']) {
      final base = fixture(name);
      for (var n = 0; n < 500; n++) {
        final bytes = Uint8List.fromList(base);
        for (var k = 0; k <= next(4); k++) {
          bytes[2 + next(bytes.length - 2)] = next(2) == 0 ? 0xff : next(256);
        }
        expect(stripPhotoMetadata(bytes).length, lessThanOrEqualTo(bytes.length + 64));
      }
    }
    expect(watch.elapsed, lessThan(const Duration(seconds: 10)));
  });
}
