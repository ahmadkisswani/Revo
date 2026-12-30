# 0081. Website: Edit post, like the phone app

Date: 2026-12-31. Status: accepted.

## Context

The phone app can change the words of my post (Edit post). The website could not. Web and app
must stay the same (clone rule).

## Decision

- Same call as the phone: `PATCH /api/v1/posts/:id` with `{ body }`. No API change. The server
  checks it is mine, screens the new words exactly like a new post, and returns the post.
- "Edit post" shows only when the server says `canEdit`: in the post page's "⋯" menu and in the
  post card's long-press menu, before Delete (same order as the phone).
- `/posts/:id/edit` is the phone's screen: Cancel, "Edit post", one text box with the post
  placeholder, and Save. Only the words change; photos and the car stay. No tab bar on it.
- Errors come from the server and use the composer's texts, so a blocked post, a warning, a
  suspension or the caring self-harm message read the same as when posting.
- The server's answer replaces the post in every cached list; the card shows "edited" from
  `editedAt`, as before (the phone shows the same word).

## Follow-up

- Phone: the post card's long-press menu has no "Edit post" yet (only the post screen has it).
