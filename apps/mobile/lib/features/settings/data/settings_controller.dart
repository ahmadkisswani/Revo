import 'package:material_ui/material_ui.dart';

import '../../../api/storage.dart';

/// Appearance (dark by default, light, or the phone's choice) and language (English or Arabic).
class SettingsController extends ChangeNotifier {
  SettingsController(this._store, {String? deviceLanguage}) : _language = deviceLanguage == 'ar' ? 'ar' : 'en';

  static const _themeKey = 'revo.theme';
  static const _languageKey = 'revo.language';
  final KeyValueStore _store;

  ThemeMode _themeMode = ThemeMode.dark;
  String _language;

  ThemeMode get themeMode => _themeMode;
  String get language => _language;
  Locale get locale => Locale(_language);
  bool get isArabic => _language == 'ar';

  Future<void> load() async {
    _themeMode = switch (await _store.read(_themeKey)) {
      'light' => ThemeMode.light,
      'system' => ThemeMode.system,
      _ => ThemeMode.dark,
    };
    final saved = await _store.read(_languageKey);
    if (saved == 'ar' || saved == 'en') _language = saved!;
    notifyListeners();
  }

  Future<void> setThemeMode(ThemeMode mode) async {
    _themeMode = mode;
    notifyListeners();
    await _store.write(_themeKey, switch (mode) {
      ThemeMode.light => 'light',
      ThemeMode.system => 'system',
      ThemeMode.dark => 'dark',
    });
  }

  Future<void> setLanguage(String language) async {
    _language = language == 'ar' ? 'ar' : 'en';
    notifyListeners();
    await _store.write(_languageKey, _language);
  }
}
