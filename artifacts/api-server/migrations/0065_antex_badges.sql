-- A printed sign-in badge for each person (E2). It works like the PIN: it says who did the work, it is not account security. A lost badge is replaced by printing a new one.
ALTER TABLE ax_people ADD COLUMN IF NOT EXISTS badge TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS ax_people_badge_idx ON ax_people (badge) WHERE badge <> '';
