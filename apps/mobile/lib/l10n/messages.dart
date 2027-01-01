import 'package:intl/intl.dart';

import '../api/api_error.dart';
import 'gen/app_localizations.dart';

/// What went wrong on a form: a message code per field, and/or one for the whole form.
class FormErrors {
  const FormErrors({this.fields = const {}, this.form});

  final Map<String, String> fields;
  final String? form;

  static const none = FormErrors();
}

/// Same rules as the website (apps/web/src/pages/form-errors.ts): the server decides what is
/// wrong, the app only says it in the reader's language.
FormErrors formErrorsFrom(ApiException error, {String unauthenticated = 'generic'}) {
  // Moderation (ADR 0016, 0066): why it was refused and what happened, not which field.
  // "content.<action>.<reason>@<until>", like the website.
  if (error.code == 'content_blocked') {
    final action = error.fields['action'] ?? 'blocked';
    final reason = error.fields['reason'];
    final until = error.fields['until'];
    final code = reason == null ? 'content.$action' : 'content.$action.$reason';
    return FormErrors(form: until == null ? code : '$code@$until');
  }
  if (error.code == 'suspended') return const FormErrors(form: 'suspended');
  if (error.fields.isNotEmpty) return FormErrors(fields: error.fields);
  if (error.status == 0) return const FormErrors(form: 'offline');
  if (error.code == 'rate_limited') return const FormErrors(form: 'rate_limited');
  if (error.code == 'unauthenticated') return FormErrors(form: unauthenticated);
  return const FormErrors(form: 'generic');
}

/// A message code from the API (or [formErrorsFrom]) in words. Unknown codes say "something
/// went wrong" rather than showing a code.
String messageFor(AppLocalizations l, String code) =>
    code.startsWith('content.') ? contentBlockedText(l, code) : _plain(l, code);

String _plain(AppLocalizations l, String code) => switch (code) {
      'signIn.wrong' => l.signInWrong,
      'name.required' => l.errorNameRequired,
      'name.tooLong' => l.errorNameTooLong,
      'email.invalid' => l.errorEmailInvalid,
      'email.tooLong' => l.errorEmailTooLong,
      'email.taken' => l.errorEmailTaken,
      'password.required' => l.errorPasswordRequired,
      'password.tooShort' => l.errorPasswordTooShort,
      'password.tooLong' => l.errorPasswordTooLong,
      'code.invalid' => l.errorCodeInvalid,
      'code.wrong' => l.errorCodeWrong,
      'code.expired' => l.errorCodeExpired,
      'code.tooMany' => l.errorCodeTooMany,
      'code.wait' => l.errorCodeWait,
      'comment.required' => l.errorCommentRequired,
      'comment.tooLong' => l.errorCommentTooLong,
      'listing.closed' => l.errorListingClosed,
      'listing.ownListing' => l.errorListingOwnListing,
      'message.required' => l.errorMessageRequired,
      'message.tooLong' => l.errorMessageTooLong,
      'chat.empty' => l.errorChatEmpty,
      'chat.tooLong' => l.errorChatTooLong,
      'chat.tooManyPhotos' => l.errorChatTooManyPhotos,
      'chat.tooBig' => l.errorChatTooBig,
      'chat.minor' => l.errorChatMinor,
      'chat.voiceTooBig' => l.errorChatVoiceTooBig,
      'chat.voiceTooLong' => l.errorChatVoiceTooLong,
      'chat.voiceType' => l.errorChatVoiceType,
      'gif.unavailable' => l.errorGifUnavailable,
      'person.blocked' => l.errorPersonBlocked,
      'photo.type' => l.errorPhotoType,
      'photo.tooBig' => l.errorPhotoTooBig,
      'post.empty' => l.errorPostEmpty,
      'post.body.tooLong' => l.errorPostBodyTooLong,
      'post.photos.full' => l.errorPostPhotosFull,
      'post.car.notYours' => l.errorPostCarNotYours,
      'post.question.short' => l.errorPostQuestionShort,
      'post.question.group' => l.errorPostQuestionGroup,
      'post.topic.long' => l.errorPostTopicLong,
      'car.make.required' => l.errorCarMakeRequired,
      'car.make.tooLong' => l.errorCarMakeTooLong,
      'car.model.required' => l.errorCarModelRequired,
      'car.model.tooLong' => l.errorCarModelTooLong,
      'car.year.invalid' => l.errorCarYearInvalid,
      'car.nickname.tooLong' => l.errorCarNicknameTooLong,
      'garage.full' => l.errorGarageFull,
      'vin.invalid' => l.errorVinInvalid,
      'bio.tooLong' => l.errorBioTooLong,
      'posts.notFound' => l.postsNotFound,
      'rate_limited' => l.errorRateLimited,
      'offline' => l.errorOffline,
      'suspended' => l.errorSuspended,
      _ => l.errorGeneric,
    };

/// The server's moderation answer in words, exactly like the website's i18n `error()`:
/// the reason, then what happened to the account (and until when), then how to ask for a review.
/// Self-harm gets the caring message. The app decides nothing here.
String contentBlockedText(AppLocalizations l, String code) {
  final at = code.indexOf('@');
  final base = at < 0 ? code : code.substring(0, at);
  final until = at < 0 ? null : code.substring(at + 1);
  if (base == 'content.blocked.self-harm') return l.errorContentBlockedSelfHarm;
  final parts = base.split('.');
  final action = parts.length > 1 ? parts[1] : 'blocked';
  final reason = parts.length > 2 ? parts.sublist(2).join('.') : null;
  final general = switch (action) {
    'warning' => l.errorContentWarning,
    'suspended' => l.errorContentSuspended,
    'blocked' => l.errorContentBlocked,
    _ => null,
  };
  if (general == null) return l.errorGeneric;
  final why = switch (reason) {
    'words' => l.errorContentReasonWords,
    'hate' => l.errorContentReasonHate,
    'sexual' => l.errorContentReasonSexual,
    'child' => l.errorContentReasonChild,
    'violence' => l.errorContentReasonViolence,
    'harassment' => l.errorContentReasonHarassment,
    'threat' => l.errorContentReasonThreat,
    'self-harm' => l.errorContentReasonSelfHarm,
    _ => null,
  };
  if (why == null) return general;
  if (action == 'warning') return '$why ${l.errorContentNextWarning}';
  if (action == 'blocked') return '$why ${l.errorContentNextBlocked}';
  final end = until == null ? null : DateTime.tryParse(until);
  final next = end != null && end.toUtc().year >= 9999
      ? l.errorContentNextBanned
      : end != null
          ? l.errorContentNextSuspendedUntil(DateFormat.yMMMMd(l.localeName).format(end.toUtc()))
          : l.errorContentNextSuspended;
  return '$why $next ${l.errorContentNextAppeal}';
}

/// The message for a failed load or action (not a form).
String errorText(AppLocalizations l, Object error) {
  if (error is ApiException) {
    final form = formErrorsFrom(error);
    return messageFor(l, form.form ?? form.fields.values.firstOrNull ?? 'generic');
  }
  return l.errorGeneric;
}

/// "now", "5 min", "3 h", "2 d", then a date.
String timeAgo(AppLocalizations l, DateTime at, DateTime now) {
  final seconds = now.difference(at).inSeconds;
  if (seconds < 60) return l.mobileJustNow;
  if (seconds < 3600) return l.mobileMinutes('${seconds ~/ 60}');
  if (seconds < 86400) return l.mobileHours('${seconds ~/ 3600}');
  if (seconds < 7 * 86400) return l.mobileDays('${seconds ~/ 86400}');
  return DateFormat.yMMMd(l.localeName).format(at.toLocal());
}
