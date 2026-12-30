import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:revo/features/garage/data/garage_repository.dart';

/// "Add a car" hides at the same number of cars as on the website (MAX_CARS_PER_GARAGE).
void main() {
  test('garage limit matches packages/contracts', () {
    final contracts = File('../../packages/contracts/src/index.ts').readAsStringSync();
    final match = RegExp(r'export const MAX_CARS_PER_GARAGE = (\d+);').firstMatch(contracts);
    expect(match, isNotNull);
    expect(maxCarsPerGarage, int.parse(match!.group(1)!));
  });
}
