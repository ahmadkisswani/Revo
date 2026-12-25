/**
 * Where the phone tab bar is hidden (ADR 0072): inside a conversation (the message box gets the
 * whole bottom) and on form screens (new post, new listing, add car, new or edit group, edit
 * profile), so the form gets the whole screen and nothing covers its buttons.
 */
const NO_TABS = [/^\/(chats|inbox)\/[^/]+$/, /\/new$/, /\/edit$/, /^\/settings\/(profile|about)$/];

export function showsTabs(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return !NO_TABS.some((rule) => rule.test(path));
}
