import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../data/countries.g.dart';
import '../data/settings_repository.dart';
import 'settings_parts.dart';

/// The website's GENDERS and MIN_AGE (packages/contracts details.ts).
const _genders = ['male', 'female', 'unsaid'];
const _minAge = 13;

/// Settings › About you (ADR 0039), like the website's AboutYou: private details, all optional.
/// Empty items start with Revo's suggestion (network location), marked as suggestions; nothing is
/// saved until Save.
class AboutYouScreen extends StatelessWidget {
  const AboutYouScreen({super.key});

  @override
  Widget build(BuildContext context) => SettingsPartScreen(
        title: context.l.detailsTitle,
        child: LoadView<AboutYouDetails>(
          load: (s) => s.account.details(),
          builder: (context, data, _) => _AboutYouForm(data: data),
        ),
      );
}

class _AboutYouForm extends StatefulWidget {
  const _AboutYouForm({required this.data});

  final AboutYouDetails data;

  @override
  State<_AboutYouForm> createState() => _AboutYouFormState();
}

class _AboutYouFormState extends State<_AboutYouForm> {
  late AboutYouDetails _data = widget.data;
  late String _country = _data.country ?? _data.suggestedCountry ?? '';
  late final _city = TextEditingController(text: _data.city ?? _data.suggestedCity ?? '');
  late String _year = _data.birthYear?.toString() ?? '';
  late String _gender = _data.gender ?? '';
  bool _saving = false;
  bool _saved = false;
  String? _problem;

  @override
  void dispose() {
    _city.dispose();
    super.dispose();
  }

  Future<void> _put(Map<String, dynamic> input, {bool form = false}) async {
    final l = context.l;
    setState(() {
      _saving = true;
      _saved = false;
      _problem = null;
    });
    try {
      final next = await AppScope.of(context).account.saveDetails(input);
      if (mounted) {
        setState(() {
          _data = next;
          _saved = form;
        });
      }
    } on Object catch (error) {
      if (mounted) setState(() => _problem = errorText(l, error));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  void _save() {
    final settings = AppScope.of(context).settings;
    final timeZone = _data.timeZone ?? _data.suggestedTimeZone;
    _put({
      'country': _country.isEmpty ? null : _country,
      'city': _city.text.trim().isEmpty ? null : _city.text.trim(),
      'birthYear': _year.isEmpty ? null : int.parse(_year),
      'gender': _gender.isEmpty ? null : _gender,
      'language': settings.language,
      if (timeZone != null) 'timeZone': timeZone,
    }, form: true);
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final theme = Theme.of(context);
    final services = AppScope.of(context);
    final list = countries(services.settings.language);
    final guessedCountry = _data.country == null && _data.suggestedCountry != null && _country == _data.suggestedCountry;
    final guessedCity = _data.city == null && _data.suggestedCity != null && _city.text == _data.suggestedCity;
    final lastYear = services.now().year - _minAge;
    final years = [for (var y = lastYear; y > 1929; y--) '$y'];
    Widget guess() => Padding(
          padding: const EdgeInsets.only(top: RevoSpace.s1),
          child: Text(l.detailsGuessed, style: theme.textTheme.bodySmall?.copyWith(color: context.revo.signalInk)),
        );
    return ListView(
      padding: partPadding,
      children: [
        Hint(l.detailsIntro),
        const SizedBox(height: RevoSpace.s4),
        DropdownButtonFormField<String>(
          key: const Key('details.country'),
          initialValue: list.any((c) => c.$1 == _country) ? _country : '',
          isExpanded: true,
          decoration: InputDecoration(labelText: l.detailsCountryLabel),
          items: [
            DropdownMenuItem(value: '', child: Text(l.detailsNotSay)),
            for (final (code, name) in list) DropdownMenuItem(value: code, child: Text(name, overflow: TextOverflow.ellipsis)),
          ],
          onChanged: (value) => setState(() => _country = value ?? ''),
        ),
        if (guessedCountry) guess(),
        const SizedBox(height: RevoSpace.s4),
        TextField(
          key: const Key('details.city'),
          controller: _city,
          maxLength: 60,
          autofillHints: const [AutofillHints.addressCity],
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(labelText: l.detailsCityLabel, counterText: ''),
        ),
        if (guessedCity) guess(),
        const SizedBox(height: RevoSpace.s4),
        DropdownButtonFormField<String>(
          key: const Key('details.year'),
          initialValue: years.contains(_year) ? _year : '',
          decoration: InputDecoration(labelText: l.detailsBirthYearLabel),
          items: [
            DropdownMenuItem(value: '', child: Text(l.detailsNotSay)),
            for (final y in years) DropdownMenuItem(value: y, child: Text(y)),
          ],
          onChanged: (value) => setState(() => _year = value ?? ''),
        ),
        const SizedBox(height: RevoSpace.s1),
        Hint(l.detailsBirthYearWhy),
        const SizedBox(height: RevoSpace.s4),
        Text(l.detailsGenderLabel, style: theme.textTheme.titleSmall),
        const SizedBox(height: RevoSpace.s2),
        Wrap(
          spacing: RevoSpace.s2,
          children: [
            for (final g in _genders)
              ChoiceChip(
                key: Key('details.gender.$g'),
                label: Text(switch (g) {
                  'male' => l.detailsGenderMale,
                  'female' => l.detailsGenderFemale,
                  _ => l.detailsGenderUnsaid,
                }),
                selected: _gender == g,
                onSelected: (_) => setState(() => _gender = _gender == g ? '' : g),
              ),
          ],
        ),
        const SizedBox(height: RevoSpace.s4),
        if (_problem != null) ...[FormMessage(_problem!), const SizedBox(height: RevoSpace.s3)],
        FilledButton(key: const Key('details.save'), onPressed: _saving ? null : _save, child: Text(l.detailsSave)),
        if (_saved) ...[const SizedBox(height: RevoSpace.s2), Hint(l.detailsSaved)],
        const SizedBox(height: RevoSpace.s5),
        Text(l.detailsPrivacy, style: theme.textTheme.titleSmall),
        const SizedBox(height: RevoSpace.s2),
        RevoCard(
          child: Column(
            children: [
              SwitchListTile(
                key: const Key('details.suggestions'),
                title: Text(l.detailsSuggestions),
                subtitle: Text(l.detailsSuggestionsText),
                value: _data.suggestions,
                onChanged: _saving ? null : (v) => _put({'suggestions': v}),
              ),
              SwitchListTile(
                key: const Key('details.partners'),
                title: Text(l.detailsPartners),
                subtitle: Text(l.detailsPartnersText),
                value: _data.partners,
                onChanged: _saving ? null : (v) => _put({'partners': v}),
              ),
            ],
          ),
        ),
        const SizedBox(height: RevoSpace.s3),
        Hint(l.detailsPrivate),
      ],
    );
  }
}
