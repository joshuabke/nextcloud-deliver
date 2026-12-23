# Permissions and team access

Nextcloud Files decides **who** can reach a file; Deliver decides **what** they can do with its review.

## Members vs. Reviewers

Deliver distinguishes two kinds of participants:

| Who | Account needed? | How they enter | Where rights are managed |
| --- | --- | --- | --- |
| **Members** | Yes (Nextcloud account) | Automatic for anyone who can open the file in Files | *Project settings → Members* |
| **Reviewers** | No | Through a [Review Link](./review-links.md) in their browser | Per Review Link (with optional per-Reviewer overrides) |

## How Files permissions map to Deliver

You never maintain a separate user list for a Project:

- **Automatic membership:** Anyone with access to a file in Nextcloud Files is automatically a **Member** of its Project.
- **Starting Access levels:** Read access in Files starts as **Comment**; write access in Files starts as **Manage**.
- **Project owner:** The folder's owner (for a Folder Project) or the person who created the Project always keeps **Manage**, **Share**, and **Approve**. If you turn a folder shared with you into a Project, it belongs to the folder's owner; you are a Member like any other, for as long as the folder is shared with you.
- **Projects without an owner:** A Folder Project inside a Team folder (group folder) or on external storage has no owner. Any Member with **Manage** can switch on **Share** and **Approve** there, for themselves too, and use **Reset**, and the last Member with **Manage** cannot be lowered. If you made Review Links there before Deliver 0.26, you get **Share** after the update, as long as you still have **Manage**.

## Project Access levels

A Member with **Manage** can raise or lower any person's or group's rights per Project:

1. Open the Project and click the gear icon (**Project settings**).
2. Choose the **Members** tab (it shows how many there are).
3. Pick an **Access level** and toggle **Share** or **Approve** for any person or group; **Search Members** narrows a long list. You can only give what you have yourself.
4. **Reset** goes back to what Files gives. It needs **Approve** of your own, because Files may give it, and **Share** while another group here has it; without them, set a level and the switches instead. If the Project's folder now belongs to someone set below **Manage**, only the Project's owner can reset them or give them **Manage**.

![Members tab of the Project settings](../screenshots/guide/access-levels.png "Members tab of the Project settings")

The Project settings have three tabs:

| Tab | What's in it |
| --- | --- |
| **General** | Name, [Mute notifications](./notifications.md#muting-a-project), Auto Intake, frame rate, time display, Comments on older Versions, file locks; **Delete Project**, **Archive Project** and **Open in Files** at the foot |
| **Members** | Who starts with what, and every Member's Access level, Share and Approve |
| **Branding** | How the Project's [Review Links](./review-links.md#branding) look |

Members without **Manage** see no tabs, only **Mute notifications** and **Open in Files**.

| Level / Switch | Default from Files | What it allows |
| --- | --- | --- |
| **None** | — | Hides the Project completely (not listed, no notifications, cannot be `@`mentioned) |
| **View** | — | Watch Versions and read Comments |
| **Comment** | Read access | View, plus write Comments, Replies and Reactions |
| **Manage** | Write access | Comment, plus stack/number Versions, resolve or delete any Comment, export markers, and change Project settings & Members |
| **Share** *(switch)* | Project owner only (nobody in a Team folder or on external storage until a Member with **Manage** switches it on) | Create and manage Review Links and Reviewers (requires reshare permission in Files) |
| **Approve** *(switch)* | Manage only | Approve Versions or request changes (available from Comment up) |

## Groups, overrides and newcomers

- **Individual overrides win:** A setting on a specific person always overrides their group settings.
- **Multiple groups:** If someone belongs to several groups, the highest Access level and every enabled switch apply.
- **Newcomers:** Under *Someone newly given access in Files starts with*, choose **As in Files**, **View**, or **None**. Changing this affects only people who gain access afterwards — existing Members keep their current level. While Deliver cannot reach an external storage with files of the Project, because it is offline, was removed or opens only with somebody's own login, it cannot tell who its Members are, so the setting stays as it is until Deliver reaches those files or the Project no longer holds them. Nor can it be changed while the Project's folder is in the trash, was taken away by someone without **Manage**, or its owner's account is disabled.
- **Projects without a folder:** Project settings and Members stay with the creator and anyone granted **Manage**. Write access to an individual file in Files still lets a Member manage that Asset.

## File writes and sharing limits

Deliver never bypasses Nextcloud Files permissions:

- **Editing actual files:** Uploading, renaming or deleting a file in Deliver always requires **write access in Files**, even if a Member has **Manage**.
- **Files already in review:** Moving a file onto another Asset, or out of its Version Stack, requires **Manage** in the Project it is in. That includes a file you upload into a folder where another Project's Auto Intake picks it up first.
- **Files you cannot share externally:** A Review Link only shows files its creator is allowed to share in Files. Files shared with you **without resharing** — or stored on external storage without **Enable sharing** — stay visible in your Project but never appear on your Review Links. Affected cards show **Not on your Review Links**.
