---
status: accepted
---

# The uploading browser makes a video's Thumbnail Strip and Waveform also where there is ffmpeg

With ffmpeg, a video's derived media wait for Nextcloud's background jobs (ADR 0003): on a plain install the next cron run, every five minutes, and then behind every Proxy queued before. A video uploaded and opened right away had no Thumbnail Strip and no Waveform. The uploading browser holds the file anyway, and without ffmpeg it already makes all of them in one pass while the file uploads (ADR 0019, #168). So it makes the Thumbnail Strip and the Waveform with ffmpeg too, in the same pass and handed in the same way, for an upload in Deliver and one in the Files app that Auto Intake takes into a Folder Project. The Scrub Proxy and the Proxy stay with ffmpeg, which makes them to the server's rules without keeping the tab busy.

What the browser handed in stays. Taking it withdraws ffmpeg's job for it: a queued one never runs, a running one finds itself withdrawn before it writes, as for a Proxy by hand (ADR 0020), and none is queued again over it, also not on a retry of failed jobs. A Waveform handed in without its loudness has ffmpeg measure that alone (A5). Where ffmpeg finished first, the hand-in is refused (409) and the browser drops it quietly.

## Considered options

- Priority for these jobs in the queue: still up to five minutes until the next cron run.
- Making them in the upload request, as for audio (ADR 0022): a video's Thumbnail Strip decodes the whole picture, too long for a request.
- ffmpeg's replacing the browser's later: the same media twice, and a Thumbnail Strip or Waveform that changes under a reviewer's eyes.

## Consequences

- Only a Member with Manage hands in a Thumbnail Strip, as before; a Waveform takes the place of ffmpeg's only from whoever may write the file.
- The Asset card's "Make missing derived media in this browser" stays without ffmpeg (`derivedFromBrowser`).
- Audio keeps ADR 0022: with ffmpeg its Waveform comes from the request, not from the browser.
- A browser that cannot decode the video (DNxHD) makes nothing, and ffmpeg makes both.
- A delivering tool that may write the file and hands in a video's peaks with ffmpeg also takes the place of ffmpeg's Waveform, which it got 409 for before.
- A hand-in that comes while ffmpeg's job is storing its own gets 409, as does one for a Proxy by hand (ADR 0020): ffmpeg finishes first.
- This supersedes ADR 0019's "Only without ffmpeg" for the Thumbnail Strip and the Waveform of a video, and ADR 0012's "one the server makes later replaces theirs" for a video's Waveform.
