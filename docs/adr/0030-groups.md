# 0030 — Groups

## Status

Accepted.

## Decision

- Its own database `revo-groups` (staging in Virginia, production in Europe): groups and
  members (role owner / moderator / member; status active / pending / invited / banned; mute).
- **Public** groups: anyone joins and reads. **Private**: people ask to join (or are invited);
  only active members see posts and members. Banned people can't read, post or rejoin.
- **Roles:** the owner manages moderators, changes public/private and hands the group over;
  moderators approve requests, invite, mute (24 h), remove and ban members, edit the
  description and rules, and delete posts and comments in the group. Moderators can't act on
  other moderators or the owner.
- **Group posts** are normal posts with `group_id`. Every way of reading a post (page, like,
  comment) goes through one visibility check, which now also asks the group. Group posts never
  appear in Everyone, Following, profiles or search; For you shows the newest from your groups.
- Same rules as everywhere: text and photos are checked (ADR 0016), blocked people are hidden.
- Same API for phone apps (ADR 0026), listed in `/api/v1/docs`.
