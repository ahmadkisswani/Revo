// Hand-written models for the endpoints the app uses. Field names and meanings follow
// packages/contracts/src/index.ts (the API's one source of truth); keep them in step.

typedef Json = Map<String, dynamic>;

String _string(Object? value) => value is String ? value : '';
String? _stringOrNull(Object? value) => value is String ? value : null;
int _int(Object? value) => value is num ? value.toInt() : 0;
bool _bool(Object? value) => value == true;
List<Json> _list(Object? value) =>
    value is List ? value.whereType<Map<String, dynamic>>().toList() : const [];

/// `AppTokens`: access token (15 minutes) and refresh token (60 days, used once). ADR 0074.
class AppTokens {
  const AppTokens({
    required this.accessToken,
    required this.accessExpiresAt,
    required this.refreshToken,
    required this.refreshExpiresAt,
  });

  factory AppTokens.fromJson(Json json) => AppTokens(
        accessToken: _string(json['accessToken']),
        accessExpiresAt: DateTime.tryParse(_string(json['accessExpiresAt'])) ?? DateTime.now(),
        refreshToken: _string(json['refreshToken']),
        refreshExpiresAt: DateTime.tryParse(_string(json['refreshExpiresAt'])) ?? DateTime.now(),
      );

  final String accessToken;
  final DateTime accessExpiresAt;
  final String refreshToken;
  final DateTime refreshExpiresAt;

  bool get isValid => accessToken.isNotEmpty && refreshToken.isNotEmpty;

  Json toJson() => {
        'accessToken': accessToken,
        'accessExpiresAt': accessExpiresAt.toUtc().toIso8601String(),
        'refreshToken': refreshToken,
        'refreshExpiresAt': refreshExpiresAt.toUtc().toIso8601String(),
      };
}

/// `SessionUser`: the signed-in account.
class SessionUser {
  const SessionUser({
    required this.id,
    required this.username,
    required this.displayName,
    required this.email,
    required this.emailVerified,
    this.suspendedUntil,
  });

  factory SessionUser.fromJson(Json json) => SessionUser(
        id: _string(json['id']),
        username: _string(json['username']),
        displayName: _string(json['displayName']),
        email: _string(json['email']),
        emailVerified: _bool(json['emailVerified']),
        suspendedUntil: _stringOrNull(json['suspendedUntil']),
      );

  final String id;
  final String username;
  final String displayName;
  final String email;
  final bool emailVerified;
  final String? suspendedUntil;
}

/// `author` on posts and comments.
class Author {
  const Author({required this.id, required this.name, this.avatarUrl});

  factory Author.fromJson(Json json) => Author(
        id: _string(json['id']),
        name: _string(json['name']),
        avatarUrl: _stringOrNull(json['avatarUrl']),
      );

  final String id;
  final String name;
  final String? avatarUrl;
}

class PostCar {
  const PostCar({required this.id, required this.title, this.photoUrl});

  factory PostCar.fromJson(Json json) => PostCar(
        id: _string(json['id']),
        title: _string(json['title']),
        photoUrl: _stringOrNull(json['photoUrl']),
      );

  final String id;
  final String title;
  final String? photoUrl;
}

/// `Post` (only the fields the app shows).
class Post {
  const Post({
    required this.id,
    required this.kind,
    required this.author,
    required this.body,
    required this.photoUrls,
    required this.car,
    required this.likeCount,
    required this.commentCount,
    required this.likedByMe,
    required this.createdAt,
    required this.editedAt,
    this.mine = false,
    this.canEdit = false,
    this.canDelete = false,
    this.savedByMe = false,
    this.groupId,
    this.question = false,
    this.answered = false,
    this.topic,
  });

  factory Post.fromJson(Json json) => Post(
        id: _string(json['id']),
        kind: _string(json['kind']),
        author: Author.fromJson(json['author'] is Map<String, dynamic> ? json['author'] as Json : const {}),
        body: _stringOrNull(json['body']),
        photoUrls: json['photoUrls'] is List
            ? (json['photoUrls'] as List<dynamic>).whereType<String>().toList()
            : const [],
        car: json['car'] is Map<String, dynamic> ? PostCar.fromJson(json['car'] as Json) : null,
        likeCount: _int(json['likeCount']),
        commentCount: _int(json['commentCount']),
        likedByMe: _bool(json['likedByMe']),
        createdAt: DateTime.tryParse(_string(json['createdAt'])) ?? DateTime.now(),
        editedAt: _stringOrNull(json['editedAt']),
        mine: _bool(json['mine']),
        canEdit: _bool(json['canEdit']),
        canDelete: _bool(json['canDelete']),
        savedByMe: _bool(json['savedByMe']),
        groupId: _stringOrNull(json['groupId']),
        question: _bool(json['question']),
        answered: _stringOrNull(json['answerId']) != null,
        topic: _stringOrNull(json['topic']),
      );

  final String id;

  /// "post" or "car_added".
  final String kind;
  final Author author;
  final String? body;
  final List<String> photoUrls;
  final PostCar? car;
  final int likeCount;
  final int commentCount;
  final bool likedByMe;
  final DateTime createdAt;
  final String? editedAt;

  /// I wrote it (ADR 0054).
  final bool mine;

  /// The server says what I may do: only the author edits; the author or a group moderator deletes.
  final bool canEdit;
  final bool canDelete;

  /// Bookmarked by me (private to me).
  final bool savedByMe;

  /// The group it was posted in, or null.
  final String? groupId;

  /// Asked the community (ADR 0033); [answered] once the asker chose a best answer.
  final bool question;
  final bool answered;
  final String? topic;

  Post _copy({int? likeCount, int? commentCount, bool? likedByMe, bool? savedByMe}) => Post(
        id: id,
        kind: kind,
        author: author,
        body: body,
        photoUrls: photoUrls,
        car: car,
        likeCount: likeCount ?? this.likeCount,
        commentCount: commentCount ?? this.commentCount,
        likedByMe: likedByMe ?? this.likedByMe,
        createdAt: createdAt,
        editedAt: editedAt,
        mine: mine,
        canEdit: canEdit,
        canDelete: canDelete,
        savedByMe: savedByMe ?? this.savedByMe,
        groupId: groupId,
        question: question,
        answered: answered,
        topic: topic,
      );

  Post withSaved(bool saved) => _copy(savedByMe: saved);

  Post withLike(LikeState like) => _copy(likeCount: like.likeCount, likedByMe: like.likedByMe);

  Post withCommentCount(int count) => _copy(commentCount: count);
}

/// `PostPage`, `CommentPage`: a page of items and the cursor for the next one.
class ResultPage<T> {
  const ResultPage(this.items, this.nextCursor);

  final List<T> items;
  final String? nextCursor;
}

ResultPage<Post> postPageFromJson(Json json) =>
    ResultPage(_list(json['items']).map(Post.fromJson).toList(), _stringOrNull(json['nextCursor']));

/// `LikeState`.
class LikeState {
  const LikeState(this.likeCount, this.likedByMe);

  factory LikeState.fromJson(Json json) => LikeState(_int(json['likeCount']), _bool(json['likedByMe']));

  final int likeCount;
  final bool likedByMe;
}

/// `PostComment` (only the fields the app shows).
class PostComment {
  const PostComment({
    required this.id,
    required this.parentId,
    required this.author,
    required this.body,
    required this.createdAt,
    required this.editedAt,
    required this.replies,
  });

  factory PostComment.fromJson(Json json) => PostComment(
        id: _string(json['id']),
        parentId: _stringOrNull(json['parentId']),
        author: Author.fromJson(json['author'] is Map<String, dynamic> ? json['author'] as Json : const {}),
        body: _string(json['body']),
        createdAt: DateTime.tryParse(_string(json['createdAt'])) ?? DateTime.now(),
        editedAt: _stringOrNull(json['editedAt']),
        replies: _list(json['replies']).map(PostComment.fromJson).toList(),
      );

  final String id;
  final String? parentId;
  final Author author;
  final String body;
  final DateTime createdAt;
  final String? editedAt;
  final List<PostComment> replies;
}

ResultPage<PostComment> commentPageFromJson(Json json) =>
    ResultPage(_list(json['items']).map(PostComment.fromJson).toList(), _stringOrNull(json['nextCursor']));

/// `Profile` (GET /people/me).
class Profile {
  const Profile({
    required this.id,
    required this.username,
    required this.displayName,
    required this.bio,
    required this.followersCount,
    required this.followingCount,
    required this.postsCount,
    required this.avatarUrl,
    this.followedByMe = false,
    this.blockedByMe = false,
    this.isMe = false,
  });

  factory Profile.fromJson(Json json) => Profile(
        id: _string(json['id']),
        username: _string(json['username']),
        displayName: _string(json['displayName']),
        bio: _stringOrNull(json['bio']),
        followersCount: _int(json['followersCount']),
        followingCount: _int(json['followingCount']),
        postsCount: _int(json['postsCount']),
        avatarUrl: _stringOrNull(json['avatarUrl']),
        followedByMe: _bool(json['followedByMe']),
        blockedByMe: _bool(json['blockedByMe']),
        isMe: _bool(json['isMe']),
      );

  final String id;
  final String username;
  final String displayName;
  final String? bio;
  final int followersCount;
  final int followingCount;
  final int postsCount;
  final String? avatarUrl;

  /// GET /people/id/:id says if I follow them, blocked them, or this is me.
  final bool followedByMe;
  final bool blockedByMe;
  final bool isMe;

  Profile copyWith({int? followersCount, bool? followedByMe, bool? blockedByMe}) => Profile(
        id: id,
        username: username,
        displayName: displayName,
        bio: bio,
        followersCount: followersCount ?? this.followersCount,
        followingCount: followingCount,
        postsCount: postsCount,
        avatarUrl: avatarUrl,
        followedByMe: followedByMe ?? this.followedByMe,
        blockedByMe: blockedByMe ?? this.blockedByMe,
        isMe: isMe,
      );
}

/// `PersonSummary` (followers and following lists).
class PersonSummary {
  const PersonSummary({required this.id, required this.username, required this.displayName, this.avatarUrl});

  factory PersonSummary.fromJson(Json json) => PersonSummary(
        id: _string(json['id']),
        username: _string(json['username']),
        displayName: _string(json['displayName']),
        avatarUrl: _stringOrNull(json['avatarUrl']),
      );

  final String id;
  final String username;
  final String displayName;
  final String? avatarUrl;
}

ResultPage<PersonSummary> peoplePageFromJson(Json json) =>
    ResultPage(_list(json['items']).map(PersonSummary.fromJson).toList(), _stringOrNull(json['nextCursor']));

// ---------------------------------------------------------------- market

/// The car of a car listing, as it is now in the seller's garage (`Car`).
class ListingCar {
  const ListingCar({required this.make, required this.model, required this.year, this.nickname, this.photoUrl});

  factory ListingCar.fromJson(Json json) => ListingCar(
        make: _string(json['make']),
        model: _string(json['model']),
        year: _int(json['year']),
        nickname: _stringOrNull(json['nickname']),
        photoUrl: _stringOrNull(json['photoUrl']),
      );

  final String make;
  final String model;
  final int year;
  final String? nickname;
  final String? photoUrl;
}

/// The part of a part listing.
class ListingPart {
  const ListingPart({required this.type, required this.condition, this.fitsMake, this.fitsModel});

  factory ListingPart.fromJson(Json json) => ListingPart(
        type: _string(json['type']),
        condition: _string(json['condition']),
        fitsMake: _stringOrNull(json['fitsMake']),
        fitsModel: _stringOrNull(json['fitsModel']),
      );

  /// One of PART_TYPES (wheels, body, engine, ...).
  final String type;

  /// "new" or "used".
  final String condition;
  final String? fitsMake;
  final String? fitsModel;
}

/// `Listing` (packages/contracts): a car for sale or rent, or a part.
class Listing {
  const Listing({
    required this.id,
    required this.category,
    required this.kind,
    required this.title,
    required this.price,
    required this.currency,
    required this.rentPeriod,
    required this.city,
    required this.description,
    required this.phone,
    required this.whatsapp,
    required this.status,
    required this.seller,
    required this.car,
    required this.part,
    required this.photoUrls,
    required this.createdAt,
    required this.mine,
  });

  factory Listing.fromJson(Json json) => Listing(
        id: _string(json['id']),
        category: _string(json['category']),
        kind: _string(json['kind']),
        title: _string(json['title']),
        price: _int(json['price']),
        currency: _string(json['currency']),
        rentPeriod: _stringOrNull(json['rentPeriod']),
        city: _string(json['city']),
        description: _stringOrNull(json['description']),
        phone: _stringOrNull(json['phone']),
        whatsapp: _bool(json['whatsapp']),
        status: _string(json['status']),
        seller: Author.fromJson(json['seller'] is Map<String, dynamic> ? json['seller'] as Json : const {}),
        car: json['car'] is Map<String, dynamic> ? ListingCar.fromJson(json['car'] as Json) : null,
        part: json['part'] is Map<String, dynamic> ? ListingPart.fromJson(json['part'] as Json) : null,
        photoUrls: json['photoUrls'] is List
            ? (json['photoUrls'] as List<dynamic>).whereType<String>().toList()
            : const [],
        createdAt: DateTime.tryParse(_string(json['createdAt'])) ?? DateTime.now(),
        mine: _bool(json['mine']),
      );

  final String id;

  /// "car" or "part".
  final String category;

  /// "sale" or "rent".
  final String kind;
  final String title;
  final int price;
  final String currency;

  /// "day", "week" or "month" for rentals.
  final String? rentPeriod;
  final String city;
  final String? description;
  final String? phone;
  final bool whatsapp;

  /// "active" or "closed".
  final String status;
  final Author seller;
  final ListingCar? car;
  final ListingPart? part;

  /// The gallery in order; the first one is the cover.
  final List<String> photoUrls;
  final DateTime createdAt;

  /// The person asking is the seller.
  final bool mine;

  bool get closed => status == 'closed';

  /// The listing's own photos, else the car's garage photo.
  List<String> get gallery => photoUrls.isNotEmpty ? photoUrls : [if (car?.photoUrl != null) car!.photoUrl!];
}

ResultPage<Listing> listingPageFromJson(Json json) =>
    ResultPage(_list(json['items']).map(Listing.fromJson).toList(), _stringOrNull(json['nextCursor']));

List<Listing> listingsFromJson(Object? value) => _list(value).map(Listing.fromJson).toList();

/// `Conversation`: a buyer and a seller talking about one listing.
class Conversation {
  const Conversation({required this.id, required this.listingId, required this.listingTitle, required this.other});

  factory Conversation.fromJson(Json json) => Conversation(
        id: _string(json['id']),
        listingId: _string(json['listingId']),
        listingTitle: _string(json['listingTitle']),
        other: Author.fromJson(json['with'] is Map<String, dynamic> ? json['with'] as Json : const {}),
      );

  final String id;
  final String listingId;
  final String listingTitle;

  /// The other person.
  final Author other;
}

/// `Message` in a conversation.
class ChatMessage {
  const ChatMessage({required this.id, required this.fromMe, required this.body, required this.createdAt});

  factory ChatMessage.fromJson(Json json) => ChatMessage(
        id: _string(json['id']),
        fromMe: _bool(json['fromMe']),
        body: _string(json['body']),
        createdAt: DateTime.tryParse(_string(json['createdAt'])) ?? DateTime.now(),
      );

  final String id;
  final bool fromMe;
  final String body;
  final DateTime createdAt;
}

/// GET /market/conversations/:id/messages.
class Thread {
  const Thread(this.conversation, this.messages);

  factory Thread.fromJson(Json json) => Thread(
        Conversation.fromJson(json['conversation'] is Map<String, dynamic> ? json['conversation'] as Json : const {}),
        _list(json['messages']).map(ChatMessage.fromJson).toList(),
      );

  final Conversation conversation;
  final List<ChatMessage> messages;
}
