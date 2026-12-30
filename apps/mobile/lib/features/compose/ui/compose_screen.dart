import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../auth/data/session_controller.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../../post/ui/post_screen.dart';
import '../data/compose_controller.dart';
import '../data/compose_repository.dart';

/// A new post or question, like the website's NewPost page (/post/new): Post or Question, the car
/// make for a question, the words, up to 4 photos and which of my cars it is about. When it is
/// posted, the post opens (like the website). What is typed stays on the phone until it is sent.
class ComposeScreen extends StatefulWidget {
  const ComposeScreen({super.key, this.groupId, this.question = false, this.tag});

  /// Posting inside a group (from the group's page).
  final String? groupId;

  /// Starts as a question (the website's ?question=1).
  final bool question;

  /// From a tag's page: starts with "#tag ".
  final String? tag;

  @override
  State<ComposeScreen> createState() => _ComposeScreenState();
}

class _ComposeScreenState extends State<ComposeScreen> {
  final _body = TextEditingController();
  final _topic = TextEditingController();
  ComposeController? _controller;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_controller != null) return;
    final services = AppScope.of(context);
    final tag = widget.tag;
    final controller = ComposeController(
      repository: services.compose,
      drafts: services.drafts,
      groupId: widget.groupId,
      question: widget.question,
      initialBody: tag == null ? '' : '#$tag ',
      accountId: services.session.user?.id,
      signedIn: () => services.session.status != SessionStatus.signedOut,
    );
    _controller = controller;
    _body.text = controller.body;
    controller.start().then((_) {
      if (!mounted || !controller.restored) return;
      _body.text = controller.body;
      _topic.text = controller.topic;
    });
  }

  @override
  void dispose() {
    _controller?.dispose();
    _body.dispose();
    _topic.dispose();
    super.dispose();
  }

  Future<void> _pick() async {
    final controller = _controller!;
    if (controller.photoRoom <= 0) return;
    final picked = await AppScope.of(context).pickPhotos(controller.photoRoom);
    if (mounted && picked.isNotEmpty) controller.addPhotos(picked);
  }

  Future<void> _share() async {
    FocusScope.of(context).unfocus();
    final post = await _controller!.submit();
    if (post == null || !mounted) return;
    unawaited(HapticFeedback.lightImpact());
    await Navigator.of(context).pushReplacement(
      MaterialPageRoute<void>(builder: (_) => PostScreen(postId: post.id, initial: post)),
      result: post,
    );
  }

  @override
  Widget build(BuildContext context) {
    final controller = _controller!;
    return ListenableBuilder(listenable: controller, builder: (context, _) => _build(context, controller));
  }

  Widget _build(BuildContext context, ComposeController controller) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final question = controller.question;
    final error = controller.error;
    final sending = controller.sending;
    final progress = controller.progress;
    return Scaffold(
      appBar: AppBar(
        leadingWidth: 96,
        leading: TextButton(
          key: const Key('compose.cancel'),
          onPressed: () => Navigator.of(context).maybePop(),
          child: Text(l.appCancel),
        ),
        title: Text(question ? l.askNew : l.postsNew),
        centerTitle: true,
      ),
      body: ListView(
        padding: const EdgeInsets.all(RevoSpace.s4),
        children: [
          if (error != null) ...[
            FormMessage(controller.canRetry ? '${messageFor(l, error)} ${l.mobilePostFailed}' : messageFor(l, error),
                key: const Key('compose.error')),
            const SizedBox(height: RevoSpace.s4),
          ],
          if (controller.groupId == null) ...[
            Semantics(
              label: l.askKind,
              container: true,
              child: Row(
                children: [
                  _KindChip(label: l.askPost, selected: !question, onTap: () => controller.setQuestion(false)),
                  const SizedBox(width: RevoSpace.s2),
                  _KindChip(
                    key: const Key('compose.question'),
                    label: l.askQuestion,
                    selected: question,
                    onTap: () => controller.setQuestion(true),
                  ),
                ],
              ),
            ),
            const SizedBox(height: RevoSpace.s4),
          ],
          if (question) ...[
            Text(l.askMake, style: theme.textTheme.labelLarge),
            const SizedBox(height: RevoSpace.s2),
            _MakeField(controller: _topic, hint: l.askMakeHint, onChanged: controller.setTopic),
            const SizedBox(height: RevoSpace.s4),
          ],
          TextField(
            key: const Key('compose.text'),
            controller: _body,
            minLines: 5,
            maxLines: 12,
            inputFormatters: [LengthLimitingTextInputFormatter(maxPostChars)],
            textCapitalization: TextCapitalization.sentences,
            onChanged: controller.setBody,
            decoration: InputDecoration(hintText: question ? l.askPrompt : l.postsPrompt),
          ),
          const SizedBox(height: RevoSpace.s4),
          Text(l.newListingPhotos, style: theme.textTheme.labelLarge),
          const SizedBox(height: RevoSpace.s2),
          Wrap(
            spacing: RevoSpace.s2,
            runSpacing: RevoSpace.s2,
            children: [
              for (final (i, photo) in controller.photos.indexed)
                Stack(
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(RevoRadius.m),
                      child: Image.memory(
                        photo.bytes,
                        width: 80,
                        height: 80,
                        fit: BoxFit.cover,
                        errorBuilder: (_, __, ___) => SizedBox.square(
                          dimension: 80,
                          child: ColoredBox(color: c.paperHigh, child: Icon(Icons.photo_outlined, color: c.muted)),
                        ),
                      ),
                    ),
                    PositionedDirectional(
                      top: 0,
                      end: 0,
                      child: IconButton(
                        visualDensity: VisualDensity.compact,
                        tooltip: l.mobileRemovePhoto,
                        onPressed: sending ? null : () => controller.removePhoto(i),
                        icon: Icon(Icons.cancel, color: c.onPhoto),
                      ),
                    ),
                  ],
                ),
              if (controller.photoRoom > 0)
                Tooltip(
                  message: l.marketAddPhotos,
                  child: InkWell(
                    key: const Key('compose.photos'),
                    borderRadius: BorderRadius.circular(RevoRadius.m),
                    onTap: sending ? null : _pick,
                    child: Container(
                      width: 80,
                      height: 80,
                      decoration: BoxDecoration(
                        color: c.paperRaised,
                        border: Border.all(color: c.lineStrong),
                        borderRadius: BorderRadius.circular(RevoRadius.m),
                      ),
                      child: Icon(Icons.add, color: c.inkSoft, semanticLabel: l.marketAddPhotos),
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: RevoSpace.s2),
          Text('${l.postsPhotosHint} (${controller.photos.length}/$maxPostPhotos)', style: theme.textTheme.bodySmall),
          if (controller.cars.isNotEmpty) ...[
            const SizedBox(height: RevoSpace.s4),
            Text(l.postsAboutCar, style: theme.textTheme.labelLarge),
            const SizedBox(height: RevoSpace.s2),
            DropdownButtonFormField<String>(
              // Rebuilt when a kept draft or the car list arrives.
              key: ValueKey('compose.car.${controller.carId}.${controller.cars.length}'),
              initialValue: controller.carId,
              isExpanded: true,
              onChanged: sending ? null : (value) => controller.setCar(value ?? ''),
              items: [
                DropdownMenuItem(value: '', child: Text(l.postsNoCar)),
                for (final car in controller.cars)
                  DropdownMenuItem(value: car.id, child: Text(car.label, overflow: TextOverflow.ellipsis)),
              ],
            ),
          ],
          if (controller.restored) ...[
            const SizedBox(height: RevoSpace.s3),
            Text(l.mobileDraftSaved, style: theme.textTheme.bodySmall),
          ],
          const SizedBox(height: RevoSpace.s5),
          if (sending && progress != null) ...[
            LinearProgressIndicator(key: const Key('compose.progress'), value: progress, color: c.signal),
            const SizedBox(height: RevoSpace.s2),
            Text(l.mobileUploading('${(progress * 100).round()}'), style: theme.textTheme.bodySmall),
            const SizedBox(height: RevoSpace.s3),
          ],
          FilledButton(
            key: const Key('compose.share'),
            onPressed: sending ? null : _share,
            child: Text(sending ? l.postsPosting : (controller.canRetry ? l.appRetry : l.postsShare)),
          ),
        ],
      ),
    );
  }
}

/// The car make for a question, with the website's suggestions (POPULAR_MAKES).
class _MakeField extends StatefulWidget {
  const _MakeField({required this.controller, required this.hint, required this.onChanged});

  final TextEditingController controller;
  final String hint;
  final ValueChanged<String> onChanged;

  @override
  State<_MakeField> createState() => _MakeFieldState();
}

class _MakeFieldState extends State<_MakeField> {
  final _focus = FocusNode();

  @override
  void dispose() {
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final onChanged = widget.onChanged;
    return RawAutocomplete<String>(
        textEditingController: widget.controller,
        focusNode: _focus,
        optionsBuilder: (value) {
          final typed = value.text.trim().toLowerCase();
          if (typed.isEmpty) return const [];
          return popularMakes.where((make) => make.toLowerCase().startsWith(typed));
        },
        onSelected: onChanged,
        fieldViewBuilder: (context, textController, focusNode, onSubmit) => TextField(
          key: const Key('compose.topic'),
          controller: textController,
          focusNode: focusNode,
          inputFormatters: [LengthLimitingTextInputFormatter(maxTopicChars)],
          onChanged: onChanged,
          decoration: InputDecoration(hintText: widget.hint),
        ),
        optionsViewBuilder: (context, onSelect, options) => Align(
          alignment: AlignmentDirectional.topStart,
          child: Material(
            elevation: 4,
            color: context.revo.paperHigh,
            borderRadius: BorderRadius.circular(RevoRadius.m),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 240, maxWidth: 320),
              child: ListView(
                padding: EdgeInsets.zero,
                shrinkWrap: true,
                children: [for (final make in options) ListTile(title: Text(make), onTap: () => onSelect(make))],
              ),
            ),
          ),
        ),
      );
  }
}

class _KindChip extends StatelessWidget {
  const _KindChip({super.key, required this.label, required this.selected, required this.onTap});

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.revo;
    return Semantics(
      selected: selected,
      button: true,
      child: Material(
        color: selected ? c.signal : c.paperRaised,
        shape: StadiumBorder(side: BorderSide(color: selected ? c.signal : c.line)),
        child: InkWell(
          customBorder: const StadiumBorder(),
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: revoTap),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s4),
              child: Center(
                widthFactor: 1,
                child: Text(
                  label,
                  style: Theme.of(context).textTheme.labelLarge?.copyWith(color: selected ? c.onSignal : c.ink),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
