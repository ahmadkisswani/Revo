-- The posts module's own copy of who follows whom, kept up to date from person.followed events,
-- so the "Following" feed never reads the people database. Adds a table only.
CREATE TABLE followings (
  follower_id  TEXT NOT NULL,
  followee_id  TEXT NOT NULL,
  following    INTEGER NOT NULL,
  -- When the follow or unfollow happened; an older event never overwrites a newer one.
  changed_at   TEXT NOT NULL,
  PRIMARY KEY (follower_id, followee_id)
);
