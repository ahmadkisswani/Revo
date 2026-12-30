import 'package:material_ui/material_ui.dart';

import '../../../api/api_error.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../../chats/data/chats_repository.dart';
import '../../compose/data/compose_repository.dart' show popularMakes;
import '../data/garage_repository.dart';
import 'car_screen.dart';

enum _Vin { idle, loading, found, notFound }

/// Add your car (AddCar.tsx): a photo, "Have the VIN?", make (with suggestions), model, year,
/// nickname. Only make, model and year are needed; the server checks everything.
class AddCarScreen extends StatefulWidget {
  const AddCarScreen({super.key});

  @override
  State<AddCarScreen> createState() => _AddCarScreenState();
}

class _AddCarScreenState extends State<AddCarScreen> {
  TextEditingController? _make;
  String _makeText = '';
  final _model = TextEditingController();
  final _nickname = TextEditingController();
  final _vin = TextEditingController();
  String _year = '';
  OutgoingPhoto? _photo;
  _Vin _vinState = _Vin.idle;
  bool _saving = false;
  FormErrors _errors = FormErrors.none;

  @override
  void dispose() {
    _model.dispose();
    _nickname.dispose();
    _vin.dispose();
    super.dispose();
  }

  Future<void> _pickPhoto() async {
    final photos = await AppScope.of(context).pickPhotos(1);
    if (photos.isNotEmpty && mounted) setState(() => _photo = photos.first);
  }

  Future<void> _fillFromVin() async {
    setState(() => _vinState = _Vin.loading);
    try {
      final details = await AppScope.of(context).garage.vin(_vin.text);
      if (!mounted) return;
      if (details.empty) {
        setState(() => _vinState = _Vin.notFound);
        return;
      }
      setState(() {
        if (details.make != null) {
          _make?.text = details.make!;
          _makeText = details.make!;
        }
        if (details.model != null) _model.text = details.model!;
        if (details.year != null) _year = '${details.year}';
        _vinState = _Vin.found;
      });
    } on ApiException catch (failure) {
      if (mounted) {
        setState(() {
          _vinState = _Vin.idle;
          _errors = formErrorsFrom(failure);
        });
      }
    }
  }

  Future<void> _save() async {
    FocusScope.of(context).unfocus();
    final services = AppScope.of(context);
    setState(() {
      _saving = true;
      _errors = FormErrors.none;
    });
    try {
      final car = await services.garage.add(
        CarInput(make: _makeText, model: _model.text, year: _year, nickname: _nickname.text),
      );
      final photo = _photo;
      if (photo != null) {
        try {
          await services.garage.uploadPhoto(car.id, photo.bytes);
        } on Object {
          // The car is saved; the photo can be added again from the car page.
          if (!mounted) return;
          await Navigator.of(context).pushReplacement(
            MaterialPageRoute<bool>(builder: (_) => CarScreen(carId: car.id, initial: car, photoFailed: true)),
            result: true,
          );
          return;
        }
      }
      if (mounted) await Navigator.of(context).maybePop(true);
    } on ApiException catch (failure) {
      if (mounted) setState(() => _errors = formErrorsFrom(failure));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  String? _fieldError(String name) {
    final code = _errors.fields[name];
    return code == null ? null : messageFor(context.l, code);
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final formCode = _errors.fields['garage'] ?? _errors.form;
    final lastYear = AppScope.of(context).now().year + 1;
    final photo = _photo;
    return Scaffold(
      appBar: AppBar(title: Text(l.garageAdd), centerTitle: true),
      body: ListView(
        padding: const EdgeInsets.all(RevoSpace.s4),
        children: [
          if (formCode != null) ...[
            FormMessage(messageFor(l, formCode), key: const Key('car.error')),
            const SizedBox(height: RevoSpace.s4),
          ],
          Semantics(
            button: true,
            label: photo == null ? l.garageAddPhoto : l.garagePhotoPreview,
            child: InkWell(
              key: const Key('car.photo'),
              onTap: _pickPhoto,
              borderRadius: BorderRadius.circular(RevoRadius.l),
              child: Container(
                clipBehavior: Clip.antiAlias,
                decoration: BoxDecoration(
                  color: c.paperRaised,
                  border: Border.all(color: c.lineStrong),
                  borderRadius: BorderRadius.circular(RevoRadius.l),
                ),
                child: AspectRatio(
                  aspectRatio: 16 / 9,
                  child: photo == null
                      ? Center(child: Text(l.garageAddPhoto, style: theme.textTheme.titleSmall?.copyWith(color: c.muted)))
                      : Image.memory(photo.bytes, fit: BoxFit.cover),
                ),
              ),
            ),
          ),
          if (_fieldError('photo') case final error?)
            Padding(
              padding: const EdgeInsets.only(top: RevoSpace.s2),
              child: Text(error, style: TextStyle(color: c.danger)),
            ),
          const SizedBox(height: RevoSpace.s3),
          ExpansionTile(
            key: const Key('car.vinOpen'),
            tilePadding: EdgeInsets.zero,
            title: Text(l.garageVinSummary),
            childrenPadding: const EdgeInsets.only(bottom: RevoSpace.s3),
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: TextField(
                      key: const Key('car.vin'),
                      controller: _vin,
                      maxLength: 17,
                      textDirection: TextDirection.ltr,
                      textCapitalization: TextCapitalization.characters,
                      onChanged: (_) => setState(() {}),
                      decoration: InputDecoration(labelText: l.garageVin, errorText: _fieldError('vin')),
                    ),
                  ),
                  const SizedBox(width: RevoSpace.s2),
                  Padding(
                    padding: const EdgeInsets.only(top: RevoSpace.s2),
                    child: OutlinedButton(
                      key: const Key('car.vinFill'),
                      onPressed: _vinState == _Vin.loading || _vin.text.isEmpty ? null : _fillFromVin,
                      child: Text(_vinState == _Vin.loading ? l.appLoading : l.garageVinFill),
                    ),
                  ),
                ],
              ),
              if (_vinState == _Vin.found)
                Text(l.garageVinFound, key: const Key('car.vinFound'), style: theme.textTheme.bodySmall),
              if (_vinState == _Vin.notFound)
                Text(l.garageVinNotFound, key: const Key('car.vinNotFound'), style: theme.textTheme.bodySmall),
            ],
          ),
          const SizedBox(height: RevoSpace.s3),
          Autocomplete<String>(
            optionsBuilder: (value) {
              final typed = value.text.trim().toLowerCase();
              if (typed.isEmpty) return const Iterable<String>.empty();
              return popularMakes.where((make) => make.toLowerCase().startsWith(typed));
            },
            onSelected: (make) => _makeText = make,
            fieldViewBuilder: (context, controller, focusNode, onSubmitted) {
              _make = controller;
              return TextField(
                key: const Key('car.make'),
                controller: controller,
                focusNode: focusNode,
                onChanged: (value) => _makeText = value,
                onSubmitted: (_) => onSubmitted(),
                decoration: InputDecoration(labelText: l.garageMake, errorText: _fieldError('make')),
              );
            },
          ),
          const SizedBox(height: RevoSpace.s4),
          TextField(
            key: const Key('car.model'),
            controller: _model,
            decoration: InputDecoration(labelText: l.garageModel, errorText: _fieldError('model')),
          ),
          const SizedBox(height: RevoSpace.s4),
          // Keyed by the year, so "Fill in" from the VIN shows the new one.
          DropdownButtonFormField<String>(
            key: Key('car.year.$_year'),
            initialValue: _year,
            decoration: InputDecoration(labelText: l.garageYear, errorText: _fieldError('year')),
            items: [
              DropdownMenuItem(value: '', child: Text(l.garagePickYear)),
              for (var year = lastYear; year >= 1950; year--)
                DropdownMenuItem(value: '$year', child: Text('$year', textDirection: TextDirection.ltr)),
            ],
            onChanged: (value) => setState(() => _year = value ?? ''),
          ),
          const SizedBox(height: RevoSpace.s4),
          TextField(
            key: const Key('car.nickname'),
            controller: _nickname,
            decoration: InputDecoration(
              labelText: l.garageNickname,
              helperText: l.garageNicknameHint,
              errorText: _fieldError('nickname'),
            ),
          ),
          const SizedBox(height: RevoSpace.s5),
          FilledButton(
            key: const Key('car.save'),
            onPressed: _saving ? null : _save,
            child: Text(_saving ? l.meSaving : l.garageSave),
          ),
        ],
      ),
    );
  }
}
