import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/tokens.g.dart';
import '../data/garage_repository.dart';
import 'add_car_screen.dart';
import 'car_card.dart';

/// My garage (Garage.tsx): my cars, "Add a car" while there is room, the empty state.
class GarageScreen extends StatefulWidget {
  const GarageScreen({super.key});

  @override
  State<GarageScreen> createState() => _GarageScreenState();
}

class _GarageScreenState extends State<GarageScreen> {
  List<Car>? _cars;
  Object? _error;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final cars = await AppScope.of(context).garage.myCars();
      if (mounted) setState(() => _cars = cars);
    } on Object catch (error) {
      if (mounted) setState(() => _error = error);
    }
  }

  Future<void> _add() async {
    final added = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => const AddCarScreen()));
    if (added == true && mounted) await _load();
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final cars = _cars;
    final error = _error;
    Widget body;
    if (cars == null && error != null) {
      body = ErrorView(message: errorText(l, error), onRetry: _load);
    } else if (cars == null) {
      body = const Center(child: CircularProgressIndicator());
    } else if (cars.isEmpty) {
      body = ListView(
        padding: const EdgeInsets.all(RevoSpace.s4),
        children: [
          EmptyView(title: l.homeTitle, text: l.garageEmptyText, icon: Icons.directions_car_outlined),
          Center(
            child: FilledButton(key: const Key('garage.add'), onPressed: _add, child: Text(l.garageAdd)),
          ),
        ],
      );
    } else {
      body = RefreshIndicator.adaptive(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(RevoSpace.s4),
          children: [
            if (cars.length < maxCarsPerGarage)
              Align(
                alignment: AlignmentDirectional.centerEnd,
                child: OutlinedButton(key: const Key('garage.addShort'), onPressed: _add, child: Text(l.garageAddShort)),
              ),
            const SizedBox(height: RevoSpace.s3),
            for (final car in cars)
              Padding(
                padding: const EdgeInsets.only(bottom: RevoSpace.s4),
                child: CarCard(car: car, onChanged: _load),
              ),
          ],
        ),
      );
    }
    return Scaffold(
      appBar: AppBar(title: Text(l.garageTitle), centerTitle: true),
      body: body,
    );
  }
}
