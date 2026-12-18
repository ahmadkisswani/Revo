# 0013 — Better comments

Status: accepted, December 2026

## Decision

- **Replies, one level deep** (`comments.parent_id`). Answering a reply files it under the same
  top-level comment, so threads never get hard to read on a phone. Deleting a comment deletes its
  replies.
- **@mentions** are picked from suggestions (`GET /people/search`), so the app sends the people's
  ids with the comment. Only ids whose `@username` is still in the text are sent; at most 10.
- **Edit** (writer only, marked "edited"), **delete** (writer or post author), **like** (one per
  person, count recounted in the same batch) and **pin** (the post's author pins one top-level
  comment; it shows first).
- **Alerts:** a comment event now says who wrote the comment being answered and who was
  mentioned. Each person gets one alert per comment: "mentioned you", else "replied to your
  comment", else "commented on your post". The alerts table is rebuilt once to allow the new kinds
  (same rows, same indexes).
- Listing comments stays a fixed number of queries per page: the page, its replies, and
  "which did I like".
