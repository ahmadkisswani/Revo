import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:revo/shared/widgets.dart';

void main() {
  test('people\'s words take their direction from the first letter', () {
    expect(autoDirection('تغيير زيت 5W-30'), TextDirection.rtl);
    expect(autoDirection('5W-30 oil change'), TextDirection.ltr);
    expect(autoDirection('1998 Toyota Supra'), TextDirection.ltr);
    expect(autoDirection('123 !'), isNull);
  });
}
