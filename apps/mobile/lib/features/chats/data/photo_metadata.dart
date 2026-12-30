import 'dart:math' as math;
import 'dart:typed_data';

/// Removes hidden data from a photo before it leaves the phone: EXIF (GPS place, camera, time),
/// XMP, IPTC, comments and data after the picture (ADR 0076). The same as the server's
/// apps/api/src/lib/photo-metadata.ts, which strips again, so other apps are covered too.
///
/// The picture is not re-encoded. A JPEG keeps only its EXIF orientation (so it is not shown on
/// its side). A file that cannot be read is returned as it is: the server strips or refuses it.
Uint8List stripPhotoMetadata(Uint8List bytes) {
  try {
    if (bytes.length > 2 && bytes[0] == 0xff && bytes[1] == 0xd8) return _jpeg(bytes);
    if (bytes.length > 8 && bytes[0] == 0x89 && bytes[1] == 0x50) return _png(bytes);
    if (bytes.length > 12 && _ascii(bytes, 0, 4) == 'RIFF' && _ascii(bytes, 8, 4) == 'WEBP') return _webp(bytes);
  } on FormatException {
    return bytes;
  } on RangeError {
    return bytes;
  }
  return bytes;
}

String _ascii(Uint8List b, int at, int length) =>
    at + length > b.length ? '' : String.fromCharCodes(b.sublist(at, at + length));

void _need(bool ok) {
  if (!ok) throw const FormatException('broken photo');
}

Uint8List _join(List<Uint8List> parts) {
  final out = BytesBuilder(copy: false);
  for (final p in parts) {
    out.add(p);
  }
  return out.takeBytes();
}

/// APP2 ICC colour profile and APP14 (Adobe colours) stay. APP0 JFIF is written again without
/// its thumbnail; APP0 JFXX (a thumbnail) goes.
bool _keepJpegSegment(int marker, Uint8List data) {
  if (marker == 0xee) return true;
  if (marker == 0xe2) return _ascii(data, 0, 12) == 'ICC_PROFILE\u0000'; // colour profile
  return !((marker >= 0xe1 && marker <= 0xef) || marker == 0xfe);
}

Uint8List _jpeg(Uint8List b) {
  final parts = <Uint8List>[b.sublist(0, 2)];
  var at = 2;
  while (true) {
    _need(at + 1 < b.length && b[at] == 0xff);
    while (at + 1 < b.length && b[at + 1] == 0xff) {
      at++;
    }
    _need(at + 1 < b.length);
    final marker = b[at + 1];
    if (marker == 0xd9) {
      parts.add(b.sublist(at, at + 2));
      return _join(parts);
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker == 0x01) {
      parts.add(b.sublist(at, at + 2));
      at += 2;
      continue;
    }
    _need(at + 3 < b.length);
    final length = (b[at + 2] << 8) | b[at + 3];
    _need(length >= 2 && at + 2 + length <= b.length);
    final end = at + 2 + length;
    final data = b.sublist(at + 4, end);
    if (marker == 0xe0) {
      if (_ascii(data, 0, 5) == 'JFIF\u0000' && data.length >= 12) {
        parts.add(Uint8List.fromList([0xff, 0xe0, 0, 16, ...data.sublist(0, 12), 0, 0]));
      }
    } else if (_keepJpegSegment(marker, data)) {
      parts.add(b.sublist(at, end));
    } else if (marker == 0xe1 && _ascii(data, 0, 6) == 'Exif\u0000\u0000') {
      final orientation = _orientation(data.sublist(6));
      if (orientation > 1 && orientation <= 8) parts.add(_orientationOnlyExif(orientation));
    }
    at = end;
    if (marker == 0xda) {
      final start = at;
      while (at + 1 < b.length) {
        if (b[at] == 0xff) {
          final next = b[at + 1];
          if (next != 0x00 && !(next >= 0xd0 && next <= 0xd7) && next != 0xff) break;
        }
        at++;
      }
      _need(at + 1 < b.length);
      parts.add(b.sublist(start, at));
    }
  }
}

int _orientation(Uint8List tiff) {
  if (tiff.length < 8) return 0;
  final view = ByteData.sublistView(tiff);
  final endian = tiff[0] == 0x49 ? Endian.little : Endian.big;
  final ifd = view.getUint32(4, endian);
  if (ifd + 2 > tiff.length) return 0;
  final count = view.getUint16(ifd, endian);
  for (var n = 0; n < count; n++) {
    final entry = ifd + 2 + n * 12;
    if (entry + 12 > tiff.length) return 0;
    if (view.getUint16(entry, endian) == 0x0112) return view.getUint16(entry + 8, endian);
  }
  return 0;
}

Uint8List _orientationOnlyExif(int orientation) {
  final body = <int>[
    0x45, 0x78, 0x69, 0x66, 0, 0, // "Exif\0\0"
    0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, // big-endian TIFF, first IFD at 8
    0, 1, // one entry
    0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, // Orientation, SHORT, 1 value
    0, 0, 0, 0, // no next IFD
  ];
  final length = body.length + 2;
  return Uint8List.fromList([0xff, 0xe1, length >> 8, length & 0xff, ...body]);
}

const _pngDrop = {'tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME'};

Uint8List _png(Uint8List b) {
  final parts = <Uint8List>[b.sublist(0, 8)];
  final view = ByteData.sublistView(b);
  var at = 8;
  while (true) {
    _need(at + 12 <= b.length);
    final length = view.getUint32(at);
    final name = _ascii(b, at + 4, 4);
    final end = at + 12 + length;
    _need(end > at && end <= b.length);
    if (!_pngDrop.contains(name)) parts.add(b.sublist(at, end));
    at = end;
    if (name == 'IEND') return _join(parts);
  }
}

Uint8List _webp(Uint8List b) {
  final view = ByteData.sublistView(b);
  // Only the bytes the RIFF header counts; anything after them is dropped.
  final riffEnd = 8 + view.getUint32(4, Endian.little);
  _need(riffEnd >= 12 && riffEnd <= b.length);
  final parts = <Uint8List>[];
  var at = 12;
  while (at < riffEnd) {
    _need(at + 8 <= riffEnd);
    final name = _ascii(b, at, 4);
    final size = view.getUint32(at + 4, Endian.little);
    final dataEnd = at + 8 + size;
    _need(dataEnd <= riffEnd);
    final end = math.min(dataEnd + size % 2, riffEnd);
    _need(end > at);
    if (name != 'EXIF' && name != 'XMP ') {
      final chunk = Uint8List.fromList(b.sublist(at, end));
      if (name == 'VP8X' && chunk.length > 8) chunk[8] &= ~0x0c;
      parts.add(chunk);
    }
    at = end;
  }
  final header = Uint8List.fromList(b.sublist(0, 12));
  final total = parts.fold<int>(4, (sum, p) => sum + p.length);
  ByteData.sublistView(header).setUint32(4, total, Endian.little);
  return _join([header, ...parts]);
}
