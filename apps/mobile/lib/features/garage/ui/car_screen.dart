import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../data/garage_repository.dart';
import 'car_card.dart';

/// A car's page (CarPage.tsx): big photo, nickname and name. The owner (the server's `mine`)
/// can add or change the photo and remove the car (asked first). The list it came from reloads.
class CarScreen extends StatefulWidget {
  const CarScreen({super.key, required this.carId, this.initial, this.photoFailed = false});

  final String carId;
  final Car? initial;

  /// The car was saved but its photo did not upload (from Add your car).
  final bool photoFailed;

  @override
  State<CarScreen> createState() => _CarScreenState();
}

class _CarScreenState extends State<CarScreen> {
  late Car? _car = widget.initial;
  late bool _photoFailed = widget.photoFailed;
  bool _failed = false;
  bool _uploading = false;
  bool _confirming = false;
  bool _removing = false;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _load();
  }

  Future<void> _load() async {
    try {
      final car = await AppScope.of(context).garage.car(widget.carId);
      if (mounted) setState(() => _car = car);
    } on Object {
      if (mounted) setState(() => _failed = true);
    }
  }

  Future<void> _photo() async {
    final services = AppScope.of(context);
    final photos = await services.pickPhotos(1);
    if (photos.isEmpty || !mounted) return;
    setState(() {
      _uploading = true;
      _photoFailed = false;
    });
    try {
      final car = await services.garage.uploadPhoto(widget.carId, photos.first.bytes);
      if (mounted) {
        setState(() => _car = car);
      }
    } on Object {
      if (mounted) setState(() => _photoFailed = true);
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  Future<void> _remove() async {
    setState(() => _removing = true);
    try {
      await AppScope.of(context).garage.remove(widget.carId);
      if (mounted) await Navigator.of(context).maybePop(true);
    } on Object catch (error) {
      if (mounted) {
        setState(() => _removing = false);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorText(context.l, error))));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final car = _car;
    Widget body;
    if (car == null && _failed) {
      body = EmptyView(title: l.garageNotFound, icon: Icons.directions_car_outlined);
    } else if (car == null) {
      body = const Center(child: CircularProgressIndicator());
    } else {
      final nickname = car.nickname;
      body = ListView(
        children: [
          CarPhoto(url: car.photoUrl, iconSize: 64, aspectRatio: 4 / 3),
          Container(height: RevoSpace.s1, color: c.signal),
          Padding(
            padding: const EdgeInsets.all(RevoSpace.s4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (nickname != null) UserText(nickname, style: theme.textTheme.bodyMedium?.copyWith(color: c.muted)),
                Text(car.title, key: const Key('car.title'), style: theme.textTheme.headlineMedium),
                if (_photoFailed) ...[
                  const SizedBox(height: RevoSpace.s4),
                  FormMessage(l.garagePhotoFailed, key: const Key('car.photoFailed')),
                ],
                if (car.mine) ...[
                  const SizedBox(height: RevoSpace.s5),
                  OutlinedButton(
                    key: const Key('car.changePhoto'),
                    onPressed: _uploading ? null : _photo,
                    child: Text(_uploading ? l.meSaving : car.photoUrl != null ? l.garageChangePhoto : l.garageAddPhoto),
                  ),
                  const SizedBox(height: RevoSpace.s3),
                  if (!_confirming)
                    TextButton(
                      key: const Key('car.remove'),
                      onPressed: () => setState(() => _confirming = true),
                      child: Text(l.garageRemove),
                    )
                  else
                    RevoCard(
                      padding: const EdgeInsets.all(RevoSpace.s4),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text(l.garageRemoveConfirm),
                          const SizedBox(height: RevoSpace.s3),
                          Row(
                            children: [
                              FilledButton(
                                key: const Key('car.removeYes'),
                                style: FilledButton.styleFrom(backgroundColor: c.danger, foregroundColor: c.onDanger),
                                onPressed: _removing ? null : _remove,
                                child: Text(l.garageRemoveYes),
                              ),
                              const SizedBox(width: RevoSpace.s3),
                              OutlinedButton(
                                onPressed: () => setState(() => _confirming = false),
                                child: Text(l.appCancel),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                ],
              ],
            ),
          ),
        ],
      );
    }
    return Scaffold(appBar: AppBar(), body: body);
  }
}
