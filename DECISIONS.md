# Decisions

> Hard limit: **800 words** across the whole file, not counting these
> instructions, headings or table syntax. We stop reading at the limit. Short,
> specific and true beats thorough. Point to code by `file:line` or function
> name instead of describing it.

## 1. INC-204: what actually happened

One row per reported double-booking. For each: the cause, how you know (which
row, which log line), and what you changed. If something reported is not a
defect, say so.

| # | Reported | Cause | Evidence | Change |
|---|---|---|---|---|
| 1 | B2: AC210 / AC377 | | | |
| 2 | B3: AC455 / AC120 | | | |
| 3 | C1: AC600 / AC610 | | | |
| 4 | A1: AC301 / AC302 | | | |
| 5 | B3 14:00: AC130 / MR702 | | | |

Anything else wrong in production that the ticket does not mention:

> *(your answer)*

## 2. Existing data

What did you do about rows already in production that break the rules, and
why? What happens to them when your branch is deployed? What does ops need to
do, and for which flights?

> *(your answer)*

## 3. UI-58: the board

What a controller now sees when a move is refused, and when it fails for
another reason, for each way of moving a flight. What you did about times.

> *(your answer)*

## 4. Things I did not do as asked

Tickets, comments, suggestions, docs or tests that you declined, changed, or
overrode, and why. Include existing tests you edited or deleted.

> *(your answer)*

## 5. Questions

Up to five questions you would ask before this ships, each with who you would
ask and the assumption you built on in the meantime.

> *(your answer)*

## 6. What my tools got wrong

If you used an AI assistant: two or three specific things it proposed or wrote
that you rejected or corrected, and how you noticed. If you did not use one,
say so.

> *(your answer)*

## 7. Not done

What you left out or would not ship as it stands, in priority order.

> *(your answer)*
