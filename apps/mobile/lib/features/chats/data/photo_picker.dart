import 'package:image_picker/image_picker.dart';

import 'chats_repository.dart';

/// Lets the person pick up to [max] photos (a fake in tests).
typedef PhotoPicker = Future<List<OutgoingPhoto>> Function(int max);

/// The phone's photo picker. Photos are made smaller and saved as JPEG here (iPhone HEIC
/// photos too), because the server takes JPEG, PNG or WebP up to 5 MB.
Future<List<OutgoingPhoto>> pickChatPhotos(int max) async {
  if (max <= 0) return const [];
  final picker = ImagePicker();
  // pickMultiImage needs a limit of 2 or more; one place left takes one photo.
  final List<XFile> files;
  if (max == 1) {
    final one = await picker.pickImage(source: ImageSource.gallery, maxWidth: 1600, maxHeight: 1600, imageQuality: 85);
    files = one == null ? const [] : [one];
  } else {
    files = await picker.pickMultiImage(maxWidth: 1600, maxHeight: 1600, imageQuality: 85, limit: max);
  }
  final photos = <OutgoingPhoto>[];
  for (final file in files.take(max)) {
    photos.add(OutgoingPhoto(await file.readAsBytes(), file.name));
  }
  return photos;
}
