# Captions

Attach timed text (SRT or WebVTT, one file per language) to any video Version.

## Adding Captions

Members with **Manage** can add or remove Captions on an Asset's newest Version:

1. Open the Asset card's menu (**⋯**) and click **Add Captions…**.
2. Pick an `.srt` or `.vtt` file (up to 1 MB).
3. Check the language — names like `cut_v3.de.srt` or `cut_v3.en.vtt` prefill it automatically; otherwise pick from the list.

- Uploading a file for a language the Version already has replaces the old one.
- Open the same dialog to see attached languages or remove them.

![Add Captions in the Asset menu](../screenshots/guide/asset-menu.png "Add Captions in the Asset menu")

## Watching with Captions

- Click the **Captions** (`CC`) button in the player controls (on a phone: inside the **⋯** menu) to pick a language or turn Captions off (they start off by default).
- Available to Members and Reviewers on Review Links; not shown in Compare.

![Captions menu in the player](../screenshots/guide/captions-player.png "Captions in the player")

## Start timecode

> [!TIP]
> Captions exported from a timeline starting at `01:00:00:00` (such as DaVinci Resolve or Premiere Pro) align automatically: if no cue starts before the Version's start timecode, Deliver shifts every cue back to match (including 23.976 fps, where `01:00:00:00` sits at 3603.6 s).

## What Deliver does not do with them

- Captions are display-only: Deliver does not edit them, burn them into video, or export them.
- They survive **Process again** and overwriting the Version's file under the same name, and are deleted only when the Version is deleted.
