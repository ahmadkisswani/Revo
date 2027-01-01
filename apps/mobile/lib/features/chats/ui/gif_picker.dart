import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../../app_scope.dart';
import '../../../shared/widgets.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/tokens.g.dart';
import '../data/chat_models.dart';

/// GIFs and stickers through Revo's own /gifs (the GIPHY key stays on the server, ADR 0034),
/// like the website's ExpressionSheet: search on top, trending when empty, more as you scroll.
/// Emoji come from the phone's keyboard.
Future<Gif?> showGifPicker(BuildContext context) => showModalBottomSheet<Gif>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => const FractionallySizedBox(heightFactor: 0.8, child: GifPicker()),
    );

class GifPicker extends StatefulWidget {
  const GifPicker({super.key});

  @override
  State<GifPicker> createState() => _GifPickerState();
}

class _GifPickerState extends State<GifPicker> {
  final _query = TextEditingController();
  final _scroll = ScrollController();
  Timer? _debounce;
  bool _stickers = false;
  bool _started = false;
  bool _loading = false;
  bool _enabled = true;
  bool _failed = false;
  List<Gif> _items = const [];
  int? _next;
  int _ask = 0;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    _scroll.addListener(() {
      if (_scroll.position.pixels > _scroll.position.maxScrollExtent - 400) unawaited(_load(more: true));
    });
    unawaited(_load());
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _query.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load({bool more = false}) async {
    if (more && (_loading || _next == null)) return;
    final ask = ++_ask;
    setState(() {
      _loading = true;
      _failed = false;
      if (!more) {
        _items = const [];
        _next = null;
      }
    });
    try {
      final page = await AppScope.of(context).chats.gifs(
            q: _query.text,
            offset: more ? _next! : 0,
            lang: context.l.localeName == 'ar' ? 'ar' : 'en',
            stickers: _stickers,
          );
      if (!mounted || ask != _ask) return;
      setState(() {
        _enabled = page.enabled;
        _items = [..._items, ...page.items];
        _next = page.next;
      });
    } on Object {
      if (mounted && ask == _ask) setState(() => _failed = true);
    } finally {
      if (mounted && ask == _ask) setState(() => _loading = false);
    }
  }

  void _search(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () => unawaited(_load()));
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l;
    final c = context.revo;
    final theme = Theme.of(context);
    final hint = _stickers ? l.xsSearchStickers : l.xsSearchGifs;
    Widget body;
    if (!_enabled) {
      body = Center(child: Text(l.gifOff, key: const Key('gif.off'), style: theme.textTheme.bodyMedium?.copyWith(color: c.muted)));
    } else if (_failed && _items.isEmpty) {
      body = ErrorView(message: l.gifFailed, onRetry: _load);
    } else if (_items.isEmpty && _loading) {
      body = const Center(child: CircularProgressIndicator());
    } else if (_items.isEmpty) {
      body = Center(child: Text(l.gifNone, key: const Key('gif.none'), style: theme.textTheme.bodyMedium?.copyWith(color: c.muted)));
    } else {
      body = GridView.builder(
        key: const Key('gif.grid'),
        controller: _scroll,
        padding: const EdgeInsets.all(RevoSpace.s2),
        gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
          crossAxisCount: 3,
          mainAxisSpacing: RevoSpace.s1,
          crossAxisSpacing: RevoSpace.s1,
        ),
        itemCount: _items.length,
        itemBuilder: (context, i) {
          final gif = _items[i];
          return Semantics(
            button: true,
            label: gif.title.isNotEmpty ? gif.title : (_stickers ? l.xsStickers : l.gifTitle),
            child: InkWell(
              key: Key('gif.item.${gif.id}'),
              borderRadius: BorderRadius.circular(RevoRadius.m),
              onTap: () => Navigator.of(context).pop(gif),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(RevoRadius.m),
                child: ColoredBox(
                  color: _stickers ? Colors.transparent : c.paperHigh,
                  child: Image.network(
                    gif.previewUrl,
                    fit: _stickers ? BoxFit.contain : BoxFit.cover,
                    errorBuilder: (_, __, ___) => Center(child: Icon(Icons.gif_box_outlined, color: c.muted)),
                  ),
                ),
              ),
            ),
          );
        },
      );
    }
    return Column(
      key: const Key('gif.picker'),
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: RevoSpace.s4),
          child: TextField(
            key: const Key('gif.search'),
            controller: _query,
            onChanged: _search,
            textInputAction: TextInputAction.search,
            decoration: InputDecoration(hintText: hint, prefixIcon: const Icon(Icons.search_rounded)),
          ),
        ),
        const SizedBox(height: RevoSpace.s2),
        Expanded(child: body),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.all(RevoSpace.s2),
            child: SegmentedButton<bool>(
              key: const Key('gif.tabs'),
              showSelectedIcon: false,
              segments: [
                ButtonSegment(value: false, label: Text(l.xsGifs), icon: const Icon(Icons.gif_box_outlined)),
                ButtonSegment(value: true, label: Text(l.xsStickers), icon: const Icon(Icons.sticky_note_2_outlined)),
              ],
              selected: {_stickers},
              onSelectionChanged: (v) {
                setState(() => _stickers = v.first);
                unawaited(_load());
              },
            ),
          ),
        ),
      ],
    );
  }
}
