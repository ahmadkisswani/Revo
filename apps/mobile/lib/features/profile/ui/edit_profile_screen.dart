import 'package:material_ui/material_ui.dart';

import '../../../api/api_error.dart';
import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';

/// Settings › Your profile (EditProfile + ProfileForm on the website): the Google photo offer,
/// the picture (change, remove), name and bio, Save → "Saved".
class EditProfileScreen extends StatefulWidget {
  const EditProfileScreen({super.key});

  @override
  State<EditProfileScreen> createState() => _EditProfileScreenState();
}

class _EditProfileScreenState extends State<EditProfileScreen> {
  final _name = TextEditingController();
  final _bio = TextEditingController();
  Profile? _profile;
  Object? _loadError;
  bool _saving = false;
  bool _saved = false;
  FormErrors _errors = FormErrors.none;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _load();
  }

  @override
  void dispose() {
    _name.dispose();
    _bio.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loadError = null);
    try {
      final profile = await AppScope.of(context).profile.me();
      if (!mounted) return;
      _name.text = profile.displayName;
      _bio.text = profile.bio ?? '';
      setState(() => _profile = profile);
    } on Object catch (error) {
      if (mounted) setState(() => _loadError = error);
    }
  }

  Future<void> _save() async {
    FocusScope.of(context).unfocus();
    setState(() {
      _saving = true;
      _saved = false;
      _errors = FormErrors.none;
    });
    try {
      final profile = await AppScope.of(context).people.updateMe(displayName: _name.text.trim(), bio: _bio.text.trim());
      if (mounted) {
        setState(() {
          _profile = profile;
          _saved = true;
        });
      }
    } on ApiException catch (failure) {
      if (mounted) setState(() => _errors = formErrorsFrom(failure));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final profile = _profile;
    final loadError = _loadError;
    final form = _errors.form;
    String? field(String name) => _errors.fields[name] == null ? null : messageFor(l, _errors.fields[name]!);
    Widget body;
    if (profile == null && loadError != null) {
      body = loadError is ApiException && loadError.status == 404
          ? EmptyView(title: l.meSettingUp)
          : ErrorView(message: errorText(l, loadError), onRetry: _load);
    } else if (profile == null) {
      body = Center(child: Text(l.appLoading));
    } else {
      body = ListView(
        padding: const EdgeInsets.all(RevoSpace.s4),
        children: [
          GooglePhotoOffer(profile: profile, onChanged: (p) => setState(() => _profile = p)),
          Center(child: AvatarEditor(profile: profile, onChanged: (p) => setState(() => _profile = p), canRemove: true)),
          const SizedBox(height: RevoSpace.s5),
          if (form != null) ...[
            FormMessage(messageFor(l, form), key: const Key('profile.error')),
            const SizedBox(height: RevoSpace.s4),
          ],
          TextField(
            key: const Key('profile.name'),
            controller: _name,
            autofillHints: const [AutofillHints.name],
            decoration: InputDecoration(labelText: l.meName, errorText: field('displayName')),
          ),
          const SizedBox(height: RevoSpace.s4),
          TextField(
            key: const Key('profile.bioField'),
            controller: _bio,
            minLines: 3,
            maxLines: 6,
            maxLength: 280,
            textCapitalization: TextCapitalization.sentences,
            decoration: InputDecoration(labelText: l.meBio, helperText: l.meBioHint, errorText: field('bio')),
          ),
          const SizedBox(height: RevoSpace.s4),
          Row(
            children: [
              FilledButton(
                key: const Key('profile.save'),
                onPressed: _saving ? null : _save,
                child: Text(_saving ? l.meSaving : l.meSave),
              ),
              if (_saved) ...[
                const SizedBox(width: RevoSpace.s3),
                Semantics(
                  liveRegion: true,
                  child: Text(l.meSaved, key: const Key('profile.saved'), style: TextStyle(color: c.success)),
                ),
              ],
            ],
          ),
        ],
      );
    }
    return Scaffold(appBar: AppBar(title: Text(l.meEditProfile), centerTitle: true), body: body);
  }
}

/// My picture with the edit badge: tap to pick a new one (made smaller and cleaned on the phone,
/// ADR 0076); "Remove" when there is one and [canRemove].
class AvatarEditor extends StatefulWidget {
  const AvatarEditor({super.key, required this.profile, required this.onChanged, this.canRemove = false, this.size = 80});

  final Profile profile;
  final ValueChanged<Profile> onChanged;
  final bool canRemove;
  final double size;

  @override
  State<AvatarEditor> createState() => _AvatarEditorState();
}

class _AvatarEditorState extends State<AvatarEditor> {
  bool _busy = false;
  Object? _error;

  Future<void> _run(Future<Profile> Function() change) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      widget.onChanged(await change());
    } on Object catch (error) {
      if (mounted) setState(() => _error = error);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pick() async {
    final services = AppScope.of(context);
    final photos = await services.pickPhotos(1);
    if (photos.isEmpty || !mounted) return;
    await _run(() => services.people.setAvatar(photos.first.bytes));
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final profile = widget.profile;
    final error = _error;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Semantics(
          button: true,
          label: profile.avatarUrl != null ? l.meChangePhoto : l.meAddPhoto,
          child: InkWell(
            key: const Key('profile.avatar'),
            customBorder: const CircleBorder(),
            onTap: _busy ? null : _pick,
            child: Stack(
              children: [
                Avatar(name: profile.displayName, url: profile.avatarUrl, size: widget.size),
                PositionedDirectional(
                  end: 0,
                  bottom: 0,
                  child: Container(
                    padding: const EdgeInsets.all(RevoSpace.s1),
                    decoration: BoxDecoration(
                      color: c.paperRaised,
                      shape: BoxShape.circle,
                      border: Border.all(color: c.line),
                    ),
                    child: Icon(Icons.edit, size: RevoText.base, color: c.ink),
                  ),
                ),
              ],
            ),
          ),
        ),
        if (_busy) Text(l.meSaving, style: Theme.of(context).textTheme.bodySmall),
        if (error != null)
          Text(errorText(l, error), key: const Key('profile.avatarError'), style: TextStyle(color: c.danger)),
        if (widget.canRemove && profile.avatarUrl != null)
          TextButton(
            key: const Key('profile.removePhoto'),
            onPressed: _busy ? null : () => _run(AppScope.of(context).people.removeAvatar),
            child: Text(l.meRemovePhoto),
          ),
      ],
    );
  }
}

/// "Use your Google photo" (GooglePhotoOffer.tsx): only when I have no picture and the server
/// says Google has one.
class GooglePhotoOffer extends StatefulWidget {
  const GooglePhotoOffer({super.key, required this.profile, required this.onChanged});

  final Profile profile;
  final ValueChanged<Profile> onChanged;

  @override
  State<GooglePhotoOffer> createState() => _GooglePhotoOfferState();
}

class _GooglePhotoOfferState extends State<GooglePhotoOffer> {
  bool _available = false;
  bool _busy = false;
  bool _failed = false;
  bool _asked = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_asked || widget.profile.avatarUrl != null) return;
    _asked = true;
    AppScope.of(context).people.googlePhotoAvailable().then((available) {
      if (mounted) setState(() => _available = available);
    }, onError: (Object _) {});
  }

  Future<void> _use() async {
    setState(() {
      _busy = true;
      _failed = false;
    });
    try {
      widget.onChanged(await AppScope.of(context).people.useGooglePhoto());
    } on Object {
      if (mounted) setState(() => _failed = true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!_available || widget.profile.avatarUrl != null) return const SizedBox.shrink();
    final l = context.l;
    return Padding(
      padding: const EdgeInsets.only(bottom: RevoSpace.s4),
      child: RevoCard(
        padding: const EdgeInsets.all(RevoSpace.s4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(l.detailsGooglePhoto),
            const SizedBox(height: RevoSpace.s3),
            FilledButton(
              key: const Key('profile.googlePhoto'),
              onPressed: _busy ? null : _use,
              child: Text(l.detailsGooglePhotoUse),
            ),
            if (_failed) Text(l.errorGeneric, style: TextStyle(color: context.revo.danger)),
          ],
        ),
      ),
    );
  }
}
