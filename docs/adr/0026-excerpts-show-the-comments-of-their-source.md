---
status: proposed
---

# An Excerpt shows the Comments of its Source, and the Source the Excerpt's

A concert is one Asset in Deliver, and the pianist has commented on it. Later one piece of it is delivered on its own, cut from the same recording session. Its Comments belong to the concert's Version (ADR 0002), so the piece starts with none, and copying them would split every thread in two. Both files carry their place on the session's timeline (ADR 0012), so Deliver can tell where the piece lies in the concert without being told.

A Version can now be an Excerpt of one Version of another Asset, its Source. The link is stored on the Excerpt's Version and names the Source's Version. The delivering tool sets it as it delivers the Excerpt, to the Source's Version that is the newest at that moment; delivering the Excerpt again, as a new Version or in place, links it anew, and older Versions keep the Source they had (decided 2026-12-21, Joshua). A Member with Manage on both sets and removes it in the Review view as well. reaper-deliver suggests the link when a region lies wholly inside another (decided 2026-12-21, Joshua).

Where an Excerpt and its Source overlap on the session's timeline, each shows the other's Comments that lie in that span, in both directions: the same Comments, one row each, at their place in its own Frames, with a hint naming the Asset and Version they belong to. Replies and Reactions go into that one thread, on whichever side they are written (decided 2026-12-21, Joshua).

How far apart the two lie is never stored. It follows from each file's start and frame rate: Frame f of Version A lies at (start_A + f) / fps_A seconds of the session, which on Version B is Frame floor(t × fps_B) − start_B, both in exact fractions. Audio counts in milliseconds (ADR 0007), so video and audio line up alike, and a file written again with another start moves the places on the other side with it. A Version whose file carries no start (its start Frame stays null once read) places nothing: the link stays, and the Review view says why the other side's Comments are missing.

Only Members see across, and only where they can open the other Version as the Review view decides it (ADR 0009, 0016); whoever cannot sees nothing of it, not even a count. On a Review Link, Reviewers, and a Member previewing it, see each Asset's own Comments alone (decided 2026-12-21, Joshua).

Resolved stays one check per Comment, set without picking a Version and never ahead of an upload, but it now remembers the Version it was set at. The Comment counts as resolved on that Version's Asset; on the other side it stays open, with "Resolved in <Asset> v<n>" (decided 2026-12-21, Joshua). Resolving it there moves the check over. So the engineer ticks off the pianist's note on the piece once the cut is made, while on the concert it waits for whoever handles it there.

## Considered Options

- Copying the Source's Comments onto the Excerpt: two threads that drift apart, the Replies on one side never seen on the other (Joshua: not duplicated).
- Storing the offset on the link, in seconds or Frames: a second truth beside the files, wrong once either is delivered again with another start. The files say where they lie.
- Linking Assets rather than Versions: a new Version of the concert would move every piece's Comments onto other material, unseen. The piece was cut from one Version.
- Resolved per Version, chosen by whoever resolves, also for a Version not yet uploaded: decided against (Q7), one check without a choice.
- One Resolved for both sides: the pianist's note on the concert would turn green the moment the piece was fixed.
- Showing them on Review Links as well: the client of one piece would read what was said about the whole concert.

## Consequences

- A Version is the Excerpt of at most one Source, and a Source has any number of Excerpts. There are no chains: a Source is no Excerpt, an Excerpt no Source. The two are Versions of different Assets, neither a Still (no timeline) nor a Take (ADR 0008). They may lie in different Projects: linking takes Manage in both, removing the link Manage in either. Stacking two linked Versions into one Asset removes their link.
- A Version delivered without the tool, in the browser or by a sync client, has no Source until a Member sets one; a new Version does not take its predecessor's.
- A Range shows on the other side where it overlaps the span, clipped to that Version's ends. A Comment about the whole Asset (story 195) belongs to its Asset and never shows across. A Drawing goes with its Comment.
- Replying, reacting, editing, deleting and attaching take the rights the person has on the Comment's own Version, as today: an older Version closed for Comments (story 41) or an Archived Project closes them on either side. Resolving takes Manage on the Version it is resolved at, unresolving Manage on the Asset it is resolved on.
- Resolved is read per Version shown: green on the Versions of the Asset it was resolved on, open elsewhere. The Comment list's filter, the unresolved-only switch of every Export, a resolved marker's colour or completed to-do, the CSV's column and the Review Record all read it so. A Comment whose Version of resolving is removed or purged is open again.
- Exports and the Review Record of a Version take in the other side's Comments shown there, at their place in its Frames, clipped to its ends, each noting the Asset and Version it belongs to; they are Members' alone anyway. A delivering tool that fetches both sides, such as reaper-deliver, places each Comment once, by its own Version.
- Asset cards, Project tiles, a Review Link's counts, notifications and mails count and tell of a Version's own Comments only, as before. In the Review view, Unseen follows the Version shown.
- The other side's Asset or Project deleted (ADR 0015, 0025): nobody opens it, so nothing shows across, and restored it shows again. Archived (ADR 0024): it shows, read only. A Version purged or removed takes its links along.
- A migration sets every resolved Comment as resolved at its own Version; the flag goes.
- ADR 0002 stands: a Comment still belongs to one Version and is shown at another, never moved or copied. ADR 0012's start gains a second use. Nothing is superseded.
