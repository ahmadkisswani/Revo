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

  Post withLike(LikeState like) => Post(
        id: id,
        kind: kind,
        author: author,
        body: body,
        photoUrls: photoUrls,
        car: car,
        likeCount: like.likeCount,
        commentCount: commentCount,
        likedByMe: like.likedByMe,
        createdAt: createdAt,
        editedAt: editedAt,
      );

  Post withCommentCount(int count) => Post(
        id: id,
        kind: kind,
        author: author,
        body: body,
        photoUrls: photoUrls,
        car: car,
        likeCount: likeCount,
        commentCount: count,
        likedByMe: likedByMe,
        createdAt: createdAt,
        editedAt: editedAt,
      );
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
      );

  final String id;
  final String username;
  final String displayName;
  final String? bio;
  final int followersCount;
  final int followingCount;
  final int postsCount;
  final String? avatarUrl;
}
