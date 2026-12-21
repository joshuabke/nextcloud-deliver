---
status: proposed
---

# An Excerpt shows the Comments of its Source, and the Source the Excerpt's

A concert is one Asset in Deliver, and the pianist has commented on it. Later one piece of it is delivered on its own, cut from the same recording session. Its Comments belong to the concert's Version (ADR 0002), so the piece starts with none, and copying them would split every thread in two. Both files carry their place on the session's timeline (ADR 0012), so Deliver can tell where the piece lies in the concert without being told.

A Version can now be an Excerpt of one Version of another Asset, its Source. The link is stored on the Excerpt's Version and names the Source's Version. The delivering tool sets it as it delivers the Excerpt, to the Source's Version that is the newest at that moment; delivering the Excerpt again, as a new Version or in place, links it anew, and older Versions keep the Source they had (decided 2026-12-21, Joshua). A Member with Manage on both sets and removes it in the Review view as well. reaper-deliver suggests the link when a region lies wholly inside another (decided 2026-12-21, Joshua).

Where an Excerpt and its Source overlap on the session's timeline, each shows the other's Comments that lie in that span, in both directions: the same Comments, one row each, at their place in its own Frames, with a hint naming the Asset and Version they belong to. Replies and Reactions go into that one thread, on whichever side they are written (decided 2026-12-21, Joshua).

How far apart the two lie is never stored. It follows from each file's start and frame rate: Frame f of Version A lies at (start_A + f) / fps_A seconds of the session, which on Version B is Frame floor(t × fps_B) − start_B, both in exact fractions. Audio counts in milliseconds (ADR 0007), so video and audio line up alike, and a file written again with another start moves the places on the other side with it. A Version whose file carries no start (its start Frame stays null once read) places nothing: the link stays, and the Review view says why the other side's Comments are missing.

Only Members see across, and only where they can open the other Version as the Review view decides it (ADR 0009, 0016); whoever cannot sees nothing of it, not its Comments, not a count, not its name in a hint. On a Review Link, Reviewers, and a Member previewing it, see each Asset's own Comments alone (decided 2026-12-21, Joshua). The other side's Comments come only to a client that asks for them, as Deliver's own pages do, so a tool written before Excerpts gets a Version's own Comments, as it always did.

Resolved stays a check set without picking a Version and never ahead of an upload (decided 2026-12-21, Joshua), but it is now set on each Asset that shows the Comment, apart: a Comment can be resolved on the piece and on the concert, on either alone, or on neither. Resolving it on one side never changes the other; there it stays open, with "Resolved in <Asset> v<n>" for each other side it was resolved on that the Member may open (decided 2026-12-21, Joshua; resolved per Asset apart, decided 2026-12-21 by the run's coordinator in the sense of that decision). Each check remembers the Version it was set at, for that hint. So the engineer ticks off the pianist's note on the piece once the cut is made, while on the concert it waits for whoever handles it there.

## Considered Options

- Copying the Source's Comments onto the Excerpt: two threads that drift apart, the Replies on one side never seen on the other (Joshua: not duplicated).
- Storing the offset on the link, in seconds or Frames: a second truth beside the files, wrong once either is delivered again with another start. The files say where they lie.
- Linking Assets rather than Versions: a new Version of the concert would move every piece's Comments onto other material, unseen. The piece was cut from one Version.
- Resolved per Version, chosen by whoever resolves, also for a Version not yet uploaded: decided against (Q7), one check without a choice.
- One Resolved for both sides: the pianist's note on the concert would turn green the moment the piece was fixed.
- One check that moves to whichever side resolved it last: resolving on the piece would reopen the concert's note, by someone with rights on the piece alone.
- Sending the other side's Comments to every client: reaper-deliver as it is would reply through the wrong Version, resolve without saying where, and set two markers at one Session Time.
- Showing them on Review Links as well: the client of one piece would read what was said about the whole concert.

## Consequences

- A Version is the Excerpt of at most one Source, and a Source has any number of Excerpts. There are no chains: a Source is no Excerpt, an Excerpt no Source. The two are Versions of different Assets, neither a Still (no timeline) nor a Take (ADR 0008). They may lie in different Projects: linking takes Manage in both, removing the link Manage in either. Stacking two linked Versions into one Asset removes their link.
- A Version delivered without the tool, in the browser or by a sync client, has no Source until a Member sets one; a new Version does not take its predecessor's.
- A Range shows on the other side where it overlaps the span, clipped to that Version's ends. A Comment about the whole Asset (story 195) belongs to its Asset and never shows across. A Drawing goes with its Comment.
- Replying and reacting to a Comment shown across take the rights on the Version shown: whoever may comment there may answer and react to the other side's Comments shown there, however old their own Version is and whatever its Project says about Comments on older Versions (story 41) (decided 2026-12-21, Joshua). The Reply still goes into the Comment's one thread on its own Version and notifies as any Reply there. Editing, deleting and attaching take the rights on the Comment's own Version, as today. An Archived Project on either side closes all of them.
- Resolving and unresolving take Manage on the Version shown and act on its Asset alone; a Member who manages only one side cannot touch the other's check. Resolving again on another Version of the same Asset moves that Asset's check to it.
- Resolved is read per Asset shown: green where it is resolved on the Asset shown, open elsewhere, with a hint for each other Asset it is resolved on that the Member may open. A Review Link, which shows each Asset's own Comments, gets whether the Comment is resolved on its own Asset and no hint. The Comment list's filter, the unresolved-only switch of every Export, a resolved marker's colour or completed to-do, the CSV's column, the Review Record and a search hit (on its own Asset) all read it so. A check whose Version is removed or purged goes with it.
- Exports and the Review Record of a Version take in the other side's Comments shown there, at their place in its Frames, clipped to its ends, each noting the Asset and Version it belongs to; they are Members' alone anyway. A delivering tool that fetches both sides, such as reaper-deliver, places each Comment once, by its own Version.
- Asset cards, Project tiles, a Review Link's counts, notifications and mails count and tell of a Version's own Comments only, as before. In the Review view, Unseen follows the Version shown.
- The other side's Asset or Project deleted (ADR 0015, 0025): nobody opens it, so nothing shows across, and restored it shows again. Archived (ADR 0024): it shows, read only. A Version purged or removed takes its links along.
- The checks are rows of their own, one per Comment and Asset, each with its Version, replacing the resolved flag. A migration gives every resolved Comment its check at its own Version; the flag goes.
- Reading across costs one more query per request, not one per Comment: the Versions on the other side are found once from the Version Stack shown, a Member's access to each is checked once, and their Comments come in one query. The Review view polls changes every few seconds, so this holds for changes too.
- ADR 0002 stands: a Comment still belongs to one Version and is shown at another, never moved or copied. ADR 0012's start gains a second use. Nothing is superseded.
