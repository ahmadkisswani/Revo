# 0041. Long-press menu on posts and Market listings

Date: 2026-12-24 · Status: accepted

## Decision

Press and hold a post or a Market card (450 ms; right-click on a computer) to open a menu like a phone's home-screen long press: a small vibration, the page dims and blurs, the item lifts out as a preview in the middle, and a short list of actions sits under it. Moving the finger (a scroll) cancels; the tap that ends a long press doesn't open the link under it; the phone's text and link pop-ups are turned off on these cards so they don't fight the menu.

- **Post:** Share, Copy link, Copy text, then Report, or Delete for your own (asks "Tap again to delete").
- **Listing:** Share, Message seller (opens the listing at the message box), Copy link, Report; for your own: Edit listing, Close listing ("Tap again to close it").
- Close with a tap outside, Escape, or the back gesture (the menu adds one history step; an action that changes page runs after that step is taken back, so it sticks).
- One component (`PeekMenu` + `usePeek`) for both, the same look as the chat message menu (ADR 0037). Everything it does uses existing API calls.
