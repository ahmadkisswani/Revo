import 'package:intl/intl.dart';

import '../../../api/models.dart';
import '../../../l10n/gen/app_localizations.dart';

// Only words and number formats for what the server sent; no rules here.

/// "JOD 12,000" or "JOD 35 / day" (Arabic: "12,000 JOD"), Latin digits like the website.
String priceText(AppLocalizations l, Listing listing) {
  final number = NumberFormat.decimalPattern('en').format(listing.price);
  final amount = l.localeName.startsWith('ar') ? '$number ${listing.currency}' : '${listing.currency} $number';
  if (listing.kind != 'rent') return amount;
  final per = switch (listing.rentPeriod) {
    'day' => l.marketPerDay,
    'week' => l.marketPerWeek,
    'month' => l.marketPerMonth,
    _ => null,
  };
  return per == null ? amount : '$amount $per';
}

/// "For sale", "For rent" or "Part".
String badgeText(AppLocalizations l, Listing listing) {
  if (listing.category == 'part') return l.marketPart;
  return listing.kind == 'rent' ? l.marketForRent : l.marketForSale;
}

String partTypeText(AppLocalizations l, String type) => switch (type) {
      'wheels' => l.partWheels,
      'body' => l.partBody,
      'engine' => l.partEngine,
      'gearbox' => l.partGearbox,
      'interior' => l.partInterior,
      'electronics' => l.partElectronics,
      'lights' => l.partLights,
      _ => l.partOther,
    };

String conditionText(AppLocalizations l, String condition) => condition == 'new' ? l.marketNew : l.marketUsed;
