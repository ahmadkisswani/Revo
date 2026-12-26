import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:revo/features/market/ui/listing_screen.dart';
import 'package:revo/features/market/ui/market_screen.dart';
import 'package:revo/features/market/ui/thread_screen.dart';

import '../support/fake_api.dart';
import '../support/market_fixtures.dart';
import '../support/test_app.dart';

/// A 390x844 phone, like the screenshots.
void phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(780, 1688);
  tester.view.devicePixelRatio = 2;
  addTearDown(tester.view.reset);
}

void main() {
  testWidgets('the feed shows listings and each chip asks the server with the same filters as the web', (tester) async {
    final api = FakeApi(marketRoutes());
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const MarketScreen());

    expect(find.text('1998 Toyota Supra'), findsOneWidget);
    expect(find.text('For rent'), findsOneWidget);

    await tester.tap(find.text('Cars for rent'));
    await settle(tester);
    final rent = api.requests.last.uri.queryParameters;
    expect(rent['category'], 'car');
    expect(rent['kind'], 'rent');

    await tester.tap(find.text('Parts'));
    await settle(tester);
    expect(api.requests.last.uri.queryParameters, {'category': 'part'});
  });

  testWidgets('search sends the words to the server', (tester) async {
    final api = FakeApi(marketRoutes());
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const MarketScreen());

    await tester.enterText(find.byKey(const Key('market.search')), '  rims 18 ');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await settle(tester);

    final query = api.requests.where((r) => r.uri.path.endsWith('/market/listings')).last.uri.queryParameters;
    expect(query['q'], 'rims 18');
  });

  testWidgets('a listing the server hides (gone or blocked: 404) says it is not available', (tester) async {
    final api = FakeApi({
      ...marketRoutes(),
      'GET /market/listings/l9': (_, __) => FakeResponse(404, problem(404, 'not_found')),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ListingScreen(listingId: 'l9'));

    expect(find.text('This listing is not here any more.'), findsOneWidget);
    expect(find.byKey(const Key('listing.message')), findsNothing);
    expect(find.byKey(const Key('listing.save')), findsNothing);
  });

  testWidgets('save and unsave follow the server answer', (tester) async {
    var saved = false;
    final api = FakeApi({
      ...marketRoutes(),
      'GET /market/saved': (_, __) => const FakeResponse(200, {'listings': <Object>[]}),
      'PUT /market/listings/l1/save': (_, __) {
        saved = true;
        return const FakeResponse(200, {'savedByMe': true});
      },
      'DELETE /market/listings/l1/save': (_, __) {
        saved = false;
        return const FakeResponse(200, {'savedByMe': false});
      },
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ListingScreen(listingId: 'l1'));

    expect(find.byTooltip('Save'), findsOneWidget);
    await tester.tap(find.byKey(const Key('listing.save')));
    await settle(tester);
    expect(saved, isTrue);
    expect(find.byTooltip('Unsave'), findsOneWidget);

    await tester.tap(find.byKey(const Key('listing.save')));
    await settle(tester);
    expect(saved, isFalse);
    expect(find.byTooltip('Save'), findsOneWidget);
  });

  testWidgets('Message seller sends the first message and opens the conversation', (tester) async {
    Object? sent;
    final api = FakeApi({
      ...marketRoutes(),
      'POST /market/listings/l1/messages': (_, body) {
        sent = body;
        return const FakeResponse(201, {
          'id': 'cv1',
          'listingId': 'l1',
          'listingTitle': '1998 Toyota Supra',
          'with': {'id': 'u-laith', 'name': 'Laith Haddad'},
          'myRole': 'buyer',
          'lastMessage': {'body': 'Hi, is it still available?', 'fromMe': true, 'at': '2026-12-26T12:00:00Z'},
          'unread': false,
        });
      },
      'GET /market/conversations/cv1/messages': (_, __) => const FakeResponse(200, {
            'conversation': {
              'id': 'cv1',
              'listingId': 'l1',
              'listingTitle': '1998 Toyota Supra',
              'with': {'id': 'u-laith', 'name': 'Laith Haddad'},
            },
            'messages': [
              {'id': 'm1', 'fromMe': true, 'body': 'Hi, is it still available?', 'createdAt': '2026-12-26T11:59:00Z'},
            ],
          }),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ListingScreen(listingId: 'l1'));

    await tester.tap(find.byKey(const Key('listing.message')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('listing.send')));
    await settle(tester);
    await settle(tester);

    expect(sent, {'body': 'Hi, is it still available?'});
    expect(find.byType(ThreadScreen), findsOneWidget);
    expect(find.text('Hi, is it still available?'), findsOneWidget);
  });

  testWidgets('a closed listing says so and has no Message seller button', (tester) async {
    phone(tester);
    final api = FakeApi({
      ...marketRoutes(),
      'GET /market/listings/l5': (_, __) => FakeResponse(200, listingJson('l5', status: 'closed')),
    });
    final services = await makeServices(api);
    await pumpApp(tester, services, home: const ListingScreen(listingId: 'l5'));

    expect(find.text('This listing is closed'), findsOneWidget);
    expect(find.text('Closed'), findsOneWidget);
    expect(find.byKey(const Key('listing.message')), findsNothing);
  });

  testWidgets('the gallery swipes to the next photo', (tester) async {
    final services = await makeServices(FakeApi(marketRoutes()));
    await pumpApp(tester, services, home: const ListingScreen(listingId: 'l1'));

    expect(find.text('1 of 3'), findsOneWidget);
    await tester.drag(find.byKey(const Key('listing.gallery')), const Offset(-500, 0));
    await settle(tester);
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('2 of 3'), findsOneWidget);
  });
}
