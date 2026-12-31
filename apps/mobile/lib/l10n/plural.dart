import 'package:intl/intl.dart';

import 'gen/app_localizations.dart';

/// The website's `tn()`: the right form for a number in the reader's language (Arabic has six).
String _pick(AppLocalizations l, int n,
        {required String zero,
        required String one,
        required String two,
        required String few,
        required String many,
        required String other}) =>
    Intl.pluralLogic(n, locale: l.localeName, zero: zero, one: one, two: two, few: few, many: many, other: other);

String membersCount(AppLocalizations l, int n) {
  final s = '$n';
  return _pick(l, n,
      zero: l.countMembersZero,
      one: l.countMembersOne(s),
      two: l.countMembersTwo(s),
      few: l.countMembersFew(s),
      many: l.countMembersMany(s),
      other: l.countMembersOther(s));
}

String tagPeople(AppLocalizations l, int n) {
  final s = '$n';
  return _pick(l, n,
      zero: l.tagsPeopleZero,
      one: l.tagsPeopleOne,
      two: l.tagsPeopleTwo,
      few: l.tagsPeopleFew(s),
      many: l.tagsPeopleMany(s),
      other: l.tagsPeopleOther(s));
}

String exploreOpen(AppLocalizations l, int n) {
  final s = '$n';
  return _pick(l, n,
      zero: l.exploreOpenZero,
      one: l.exploreOpenOne,
      two: l.exploreOpenTwo,
      few: l.exploreOpenFew(s),
      many: l.exploreOpenMany(s),
      other: l.exploreOpenOther(s));
}

/// "post" / "posts" after a number (the website's tn("count.posts")).
String postsWord(AppLocalizations l, int n) => _pick(l, n,
    zero: l.countPostsZero,
    one: l.countPostsOne,
    two: l.countPostsTwo,
    few: l.countPostsFew,
    many: l.countPostsMany,
    other: l.countPostsOther);

/// "follower" / "followers" after a number (tn("count.followers")).
String followersWord(AppLocalizations l, int n) => _pick(l, n,
    zero: l.countFollowersZero,
    one: l.countFollowersOne,
    two: l.countFollowersTwo,
    few: l.countFollowersFew,
    many: l.countFollowersMany,
    other: l.countFollowersOther);
