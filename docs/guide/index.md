# Getting started

Deliver reviews the video, audio and pictures in your Nextcloud where they lie in Files. These steps take a cut from Files to a client's Approval; the pages after this one go into each part.

The words in bold are the ones Deliver uses in its interface; the [glossary](../../CONTEXT.md) defines them.

![A Project in Deliver: its Assets as cards with their Versions, Comments and Due Dates](../screenshots/project.png "A Project: each card is an Asset, with its newest Version.")

## Make a Project

A **Project** gathers the Assets that are reviewed together. In Deliver's Project list, **New Project** makes one by name, with a folder of its own in Files unless you switch that off, and **Project from a folder** makes a folder you have a **Folder Project**. In Files, the Deliver tab of a folder's sidebar offers **Make this folder a Project** as well. A Folder Project takes in every media file in its folder, those that arrive later too (**Auto Intake**).

## Bring in your cuts

Drop files onto the Project in Deliver, or press **Upload**. A file that is in Files already joins through Auto Intake, or from the Deliver tab of its sidebar in Files. Without ffmpeg on the server, upload through Deliver: your browser then makes what the server cannot ([derived media from your browser](./files.md#derived-media-from-your-browser)).

## Stack Versions

A new cut of the same piece is a new **Version** of its Asset. Files named `…_v1`, `…_v2` stack by themselves; **Upload a new Version** in an Asset's menu stacks one by hand. [Compare](./compare.md) plays two Versions side by side.

## Comment

Open an Asset to review it. Pause on a Frame and write in **Leave a Comment…**: <kbd>C</kbd> comments on the Frame, <kbd>I</kbd> and <kbd>O</kbd> set a Range, and you can draw on the picture to point at something. Members are notified of new Comments and Replies. With **Internal** switched on, a Comment stays among the Members ([Internal Comments](./internal-comments.md)).

## Share with a client

**Create Review Link** makes a [Review Link](./review-links.md): the whole Project or the Assets you pick, with a password, an expiry date, a Watermark and downloads as you set them. Reviewers open it in their browser without an account. **Invite a Reviewer** gives one person a Personal Link of their own.

## Approve and take it back into the edit

Members with **Approve**, and Reviewers whose link lets them comment, approve a Version or request changes. A **Due Date** reminds the Members the day before and on the day. **Export** takes the Comments into your editing or audio software as markers, and **Print Review Record** prints them with a picture of each Frame. A finished Project can be [archived](./deleting.md#archived-projects).
