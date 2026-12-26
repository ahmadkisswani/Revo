import 'fake_api.dart';
import 'test_app.dart';

Map<String, Object?> listingJson(
  String id, {
  String category = 'car',
  String kind = 'sale',
  String title = '1998 Toyota Supra',
  int price = 42000,
  String currency = 'JOD',
  String? rentPeriod,
  String city = 'Amman',
  String? description,
  String status = 'active',
  String seller = 'Laith Haddad',
  int photos = 0,
  bool mine = false,
  Map<String, Object?>? part,
}) =>
    {
      'id': id,
      'category': category,
      'kind': kind,
      'title': title,
      'price': price,
      'currency': currency,
      'rentPeriod': rentPeriod,
      'city': city,
      'description': description,
      'phone': null,
      'whatsapp': false,
      'status': status,
      'seller': {'id': 'u-${seller.split(' ').first.toLowerCase()}', 'name': seller},
      'car': category == 'car'
          ? {'id': 'c-$id', 'ownerId': 'u-x', 'make': 'Toyota', 'model': 'Supra', 'year': 1998, 'nickname': null, 'photoUrl': null, 'createdAt': '2026-01-01T00:00:00Z'}
          : null,
      'part': part,
      'photoUrls': [for (var i = 0; i < photos; i++) '/api/v1/photos/$id-$i'],
      'createdAt': testNow.subtract(const Duration(hours: 3)).toIso8601String(),
      'mine': mine,
    };

final marketItems = [
  listingJson('l1',
      photos: 3,
      description: 'Manual, 2JZ-GTE, full service history. Second owner. No accidents.'),
  listingJson('l2', kind: 'rent', title: '2022 Toyota GR86', price: 35, rentPeriod: 'day', seller: 'Dana Farouk', city: 'Irbid'),
  listingJson('l3',
      category: 'part',
      title: 'جنوط BBS مقاس 18 مع إطارات',
      price: 650,
      city: 'الزرقاء',
      seller: 'Omar Saleh',
      photos: 2,
      part: {'type': 'wheels', 'condition': 'used', 'fitsMake': 'BMW', 'fitsModel': 'E46'}),
  listingJson('l4', title: '2016 Honda Civic Si', price: 13500, seller: 'Rami Nasser', city: 'Aqaba'),
];

/// /market answers for widget tests and screenshots.
Map<String, FakeHandler> marketRoutes() => {
      'GET /market/listings': (_, __) => FakeResponse(200, {'items': marketItems, 'nextCursor': null}),
      'GET /market/listings/l1': (_, __) => FakeResponse(200, marketItems.first),
      'GET /market/listings/l3': (_, __) => FakeResponse(200, marketItems[2]),
      'GET /market/saved': (_, __) => FakeResponse(200, {'listings': [marketItems[2]]}),
    };
