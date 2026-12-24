# 0049. Car notes

Status: accepted

## Context

People want a light way to say what they're up to ("At the Dead Sea road tonight"), like the
notes at the top of Instagram's inbox, without making a post.

## Decision

- One note per person, up to 60 characters, gone after 24 hours. A new note replaces the old one.
- Shown at the top of the Inbox: mine first, then people I follow and people I have an open
  chat with. Blocked people (either way) and hidden accounts are left out. At most 50.
- Checked by moderation like any text (strikes apply).
- API: `GET /api/v1/people/notes`, `PUT /api/v1/people/me/note {text}`, `DELETE /api/v1/people/me/note`.
- New table `notes` in PEOPLE_DB (additive). The nightly clean-up deletes expired notes; deleting
  an account deletes its note.
- Tapping someone's note opens their profile. Replying to a note by message can come later.
