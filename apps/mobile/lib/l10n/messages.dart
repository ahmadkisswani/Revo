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
  if (error.code == 'suspended') return const FormErrors(form: 'suspended');
  if (error.fields.isNotEmpty) return FormErrors(fields: error.fields);
  if (error.status == 0) return const FormErrors(form: 'offline');
  if (error.code == 'rate_limited') return const FormErrors(form: 'rate_limited');
  if (error.code == 'unauthenticated') return FormErrors(form: unauthenticated);
  return const FormErrors(form: 'generic');
}

/// A message code from the API (or [formErrorsFrom]) in words. Unknown codes say "something
/// went wrong" rather than showing a code.
String messageFor(AppLocalizations l, String code) => switch (code) {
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
      'person.blocked' => l.errorPersonBlocked,
      'photo.type' => l.errorPhotoType,
      'photo.tooBig' => l.errorPhotoTooBig,
      'rate_limited' => l.errorRateLimited,
      'offline' => l.errorOffline,
      'suspended' => l.errorSuspended,
      _ => l.errorGeneric,
    };

/// The message for a failed load or action (not a form).
String errorText(AppLocalizations l, Object error) {
  if (error is ApiException) {
    final form = formErrorsFrom(error);
    return messageFor(l, form.form ?? form.fields.values.first);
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
