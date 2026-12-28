# Project memory

## Product intent & audience

- Voting/election management app with a voter portal (ballot cards, voting booth, review selections screen) and an admin side including bulk voter import via file upload with a progress modal.
- Audience includes voters using the portal and admins managing voter imports; professional presentation matters to the user.

## Brand personality & voice

- User values a polished, professional, "finished" look; reacts against flat/raw gray styling.

## Visual design & UX direction

- A shared palette system exists; per-item rotating accent colors (indigo, cyan, orange, emerald, etc.) are the preferred approach for adding color variety.
- Established patterns to keep consistent:
  - Ballot position cards: colored gradient bar across top, colored status pill ("Open now", "Selected", "Closing soon", "Voted"), soft tinted background, color-matched avatar showing current pick.
  - Candidate cards in voting booth: matching colored accent bars, colorful gradient avatars (not flat gray), colored hover states.
  - Review screen rows: colored left rail matching ballot color, tinted avatars, party shown in matching colored badge, status pill per selection.
- Avoid hairline gray-only styling for interactive cards and lists.

## Decisions, constraints & rationale

- Import cancellation must work in every phase: during file upload it stops immediately; during processing it stops the worker after the current batch.
- Cancel requires visible feedback: status badge and button show "Cancelling…" while the cancel request is pending; previously only a request flag was set with no UI state, making it appear broken.
- Job serializer now exposes the cancel-request flag so UI can reflect cancelling state.
- Dropzone disabled during post-cancel polling (busy state includes cancelling).
- User prefers verifying UI behavior live in preview; assistant cannot click through the running app.

## Open questions & assumptions

- Not yet confirmed by the user: whether the new card/review colors and cancel behavior look and work as expected in a live import (small import suggested for testing).
- Exact palette tokens live in the shared palette system; specific hex values not recorded here.