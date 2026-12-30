import 'package:material_ui/material_ui.dart';

import '../../../api/api_error.dart';
import '../../../api/models.dart';
import '../../../app_scope.dart';
import '../../../shared/widgets.dart';
import '../../../theme/tokens.g.dart';
import '../../compose/ui/compose_screen.dart';
import '../../feed/data/post_list_controller.dart';
import '../../feed/ui/post_list.dart';

/// Everyone's public posts with one hashtag, newest first (ADR 0038), and "Post with #tag".
class TagScreen extends StatefulWidget {
  const TagScreen({super.key, required this.tag});

  final String tag;

  @override
  State<TagScreen> createState() => _TagScreenState();
}

class _TagScreenState extends State<TagScreen> {
  PostListController? _posts;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_posts != null) return;
    final services = AppScope.of(context);
    _posts = PostListController((cursor) => services.explore.tagPosts(widget.tag, cursor: cursor), services.feed)
      ..refresh();
  }

  @override
  void dispose() {
    _posts?.dispose();
    super.dispose();
  }

  Future<void> _write() async {
    final posted = await Navigator.of(context).push<Object?>(
      MaterialPageRoute(builder: (_) => ComposeScreen(tag: widget.tag)),
    );
    if (posted is Post && mounted) await _posts?.refresh();
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final posts = _posts!;
    return Scaffold(
      appBar: AppBar(title: UserText('#${widget.tag}')),
      body: ListenableBuilder(
        listenable: posts,
        builder: (context, _) {
          final error = posts.error;
          // The server refuses a word that isn't a hashtag.
          final invalid = error is ApiException && error.status == 400;
          return PostList(
            controller: posts,
            header: [
              Padding(
                padding: const EdgeInsets.only(bottom: RevoSpace.s4),
                child: OutlinedButton(
                  key: const Key('tag.write'),
                  onPressed: _write,
                  child: Text(l.tagsPostWith('#${widget.tag}')),
                ),
              ),
              if (invalid) FormMessage(l.errorTagInvalid),
            ],
            empty: invalid ? const SizedBox.shrink() : EmptyView(title: l.tagsNone, icon: Icons.tag),
          );
        },
      ),
    );
  }
}
