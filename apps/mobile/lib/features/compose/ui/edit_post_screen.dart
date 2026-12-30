import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../../api/api_error.dart';
import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/tokens.g.dart';
import '../data/compose_repository.dart';

/// Change the words of my post (PATCH /posts/:id). Only the words can change, like the API
/// allows; photos and the car stay. The server checks it is mine and screens the new words.
class EditPostScreen extends StatefulWidget {
  const EditPostScreen({super.key, required this.post});

  final Post post;

  @override
  State<EditPostScreen> createState() => _EditPostScreenState();
}

class _EditPostScreenState extends State<EditPostScreen> {
  late final _body = TextEditingController(text: widget.post.body ?? '');
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _body.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    FocusScope.of(context).unfocus();
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final post = await AppScope.of(context).compose.edit(widget.post.id, _body.text);
      if (mounted) Navigator.of(context).pop(post);
    } on ApiException catch (failure) {
      final errors = formErrorsFrom(failure);
      if (mounted) setState(() => _error = errors.form ?? errors.fields.values.first);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final error = _error;
    return Scaffold(
      appBar: AppBar(
        leadingWidth: 96,
        leading: TextButton(onPressed: () => Navigator.of(context).maybePop(), child: Text(l.appCancel)),
        title: Text(l.mobileEditPost),
        centerTitle: true,
      ),
      body: ListView(
        padding: const EdgeInsets.all(RevoSpace.s4),
        children: [
          if (error != null) ...[
            FormMessage(messageFor(l, error), key: const Key('edit.error')),
            const SizedBox(height: RevoSpace.s4),
          ],
          TextField(
            key: const Key('edit.text'),
            controller: _body,
            minLines: 5,
            maxLines: 12,
            inputFormatters: [LengthLimitingTextInputFormatter(maxPostChars)],
            textCapitalization: TextCapitalization.sentences,
            decoration: InputDecoration(hintText: l.postsPrompt),
          ),
          const SizedBox(height: RevoSpace.s5),
          FilledButton(
            key: const Key('edit.save'),
            onPressed: _saving ? null : _save,
            child: Text(l.meSave),
          ),
        ],
      ),
    );
  }
}
