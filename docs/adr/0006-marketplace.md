# 0006 — Marketplace: listings, gallery and chat

Status: accepted, December 2026

## Context

People want to sell or rent their cars and sell parts to other enthusiasts, like a classifieds
site, but inside the community they already use. Revo does not take payments or bookings: it
only has to help a buyer and a seller find each other and talk.

## Decision

- **A `market` module with its own D1 database** (`revo-market`): `listings`, `listing_photos`,
  `conversations`, `messages`.
- **Two kinds of listing in one table.** `category = car` points at a car in the seller's
  garage (sale or rent, with a rent period). `category = part` stands alone (type, condition,
  the make and model it fits) and is always for sale. A table `CHECK` keeps the two shapes
  apart, and a partial unique index allows only one active listing per car.
- **The garage stays the owner of cars.** The market asks the garage module's public function
  `carsByIds()` for the car as it is now, and never reads the garage tables. The title, make,
  model and year are copied onto the listing so browsing and filters need one query. A listing
  whose car was removed from the garage stops showing.
- **Gallery:** up to 8 photos per listing, stored through the same `PhotoStore` as car photos
  (KV today, R2 later; see ADR 0005). Photos are resized and stripped of location data on the
  phone, and the server checks the real file type.
- **Contact:** chat inside Revo always works. One conversation per buyer per listing (unique
  index), the last message and both "last read" times are kept on the conversation, so the
  inbox and unread count are one indexed query each. Sellers can add a phone number; buyers
  then see Call and WhatsApp buttons (a normal `wa.me` link). Phone numbers are only sent to
  signed-in people.
- **New messages by polling** (every 5 seconds in an open chat, 30 seconds for the badge).
  Simple and cheap at this size; Durable Objects with WebSockets replace it in the alerts sprint.
- **Browsing** uses keyset pagination on `(created_at, id)` with indexes for category, kind,
  make and part type, so pages stay fast however many listings there are.

## Consequences

- No payment, escrow or booking code, and nothing to regulate there. The app shows a short
  safety tip in every chat instead.
- Word search is a simple `LIKE` on titles. It is enough for the beta; D1 full-text search or a
  search service comes with the Discovery sprint.
- Polling costs one small request per open chat every few seconds. Watch it on the dashboard
  and move to WebSockets before it matters.
