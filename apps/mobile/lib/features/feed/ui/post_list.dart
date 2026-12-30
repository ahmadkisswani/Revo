import 'package:material_ui/material_ui.dart';

import '../../../api/models.dart';
import '../../../l10n/messages.dart';
import '../../../shared/widgets.dart';
import '../../../theme/tokens.g.dart';
import '../../post/ui/post_screen.dart';
import '../data/post_list_controller.dart';
import 'post_card.dart';

/// Pull-to-refresh list of posts with a header and an empty state.
class PostList extends StatelessWidget {
  const PostList({super.key, required this.controller, required this.header, required this.empty});

  final PostListController controller;
  final List<Widget> header;
  final Widget empty;

  Future<void> _like(BuildContext context, Post post) async {
    try {
      await controller.toggleLike(post);
    } on Object catch (error) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorText(context.l, error))));
      }
    }
  }

  void _open(BuildContext context, Post post) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => PostScreen(postId: post.id, initial: post, onChanged: controller.replace, onDeleted: controller.remove),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final items = controller.items;
        final error = controller.error;
        final List<Widget> tail;
        if (!controller.loaded && controller.loading) {
          tail = const [
            Padding(padding: EdgeInsets.all(RevoSpace.s7), child: Center(child: CircularProgressIndicator())),
          ];
        } else if (items.isEmpty && error != null) {
          tail = [ErrorView(message: errorText(context.l, error), onRetry: controller.refresh)];
        } else if (items.isEmpty) {
          tail = [empty];
        } else {
          tail = const [];
        }
        final count = header.length + items.length + tail.length + (controller.hasMore ? 1 : 0);
        return RefreshIndicator.adaptive(
          onRefresh: controller.refresh,
          child: ListView.builder(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(RevoSpace.s4, RevoSpace.s4, RevoSpace.s4, RevoSpace.s6),
            itemCount: count,
            itemBuilder: (context, index) {
              if (index < header.length) return header[index];
              index -= header.length;
              if (index < items.length) {
                final post = items[index];
                return Padding(
                  padding: const EdgeInsets.only(bottom: RevoSpace.s4),
                  child: PostCard(
                    post: post,
                    liking: controller.liking.contains(post.id),
                    onLike: () => _like(context, post),
                    onOpen: () => _open(context, post),
                  ),
                );
              }
              index -= items.length;
              if (index < tail.length) return tail[index];
              // The last row loads the next page when it comes into view.
              WidgetsBinding.instance.addPostFrameCallback((_) => controller.more());
              return const Padding(
                padding: EdgeInsets.all(RevoSpace.s4),
                child: Center(child: CircularProgressIndicator()),
              );
            },
          ),
        );
      },
    );
  }
}
