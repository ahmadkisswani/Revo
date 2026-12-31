import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../data/garage_repository.dart';
import 'car_screen.dart';

/// The car's photo (or a car icon), like `.car-card__photo` / `.car-hero` on the website.
class CarPhoto extends StatelessWidget {
  const CarPhoto({super.key, required this.url, this.iconSize = 44, this.aspectRatio = 16 / 9});

  final String? url;
  final double iconSize;
  final double aspectRatio;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    final path = url;
    final icon = Center(child: Icon(Icons.directions_car_outlined, size: iconSize, color: c.muted));
    return AspectRatio(
      aspectRatio: aspectRatio,
      child: ColoredBox(
        color: c.paperHigh,
        child: path == null
            ? icon
            : Image.network(
                AppScope.of(context).client.resolve(path),
                fit: BoxFit.cover,
                errorBuilder: (_, __, ___) => icon,
              ),
      ),
    );
  }
}

/// One car in a garage list (CarCard on the website): photo, nickname, "1998 Toyota Supra".
/// Opens the car page.
class CarCard extends StatelessWidget {
  const CarCard({super.key, required this.car, this.onChanged});

  final Car car;

  /// Called when the car page closes (the list reloads: the photo may be new, or the car gone).
  final VoidCallback? onChanged;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final c = context.revo;
    final nickname = car.nickname;
    return RevoCard(
      child: InkWell(
        key: Key('car.${car.id}'),
        onTap: () async {
          await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => CarScreen(carId: car.id, initial: car)));
          // A new photo or a removed car: the list shows it.
          onChanged?.call();
        },
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            CarPhoto(url: car.photoUrl),
            Padding(
              padding: const EdgeInsets.all(RevoSpace.s3),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (nickname != null)
                    UserText(nickname, style: theme.textTheme.bodySmall?.copyWith(color: c.muted), maxLines: 1),
                  Text(car.title, style: theme.textTheme.titleMedium),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
