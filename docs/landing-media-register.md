# Landing media register: "Inside the Hive" (section 05)

Each phone is an independent slot in
`client/public/landing/sections/05-inside-your-hive.html`. To swap a clip, change
that phone's `data-src` (video) and `img src` (poster). Checked 29 December 2026.

| Slot | What it shows | Source | License | Video | Poster |
| --- | --- | --- | --- | --- | --- |
| Upper left, social | Friends at a beach bonfire | Kindel Media, https://www.pexels.com/video/group-of-friends-enjoying-bonfire-on-beach-7147765/ | Pexels License: commercial use allowed, no attribution required | Pexels CDN, 540x960 | Pexels CDN |
| Lower left, activity | Three hikers | Alex Moliski, https://www.pexels.com/video/a-group-of-people-hiking-up-a-mountain-27393731/ | Pexels License, as above | Pexels CDN, 720x1280 | Pexels CDN |
| Center, product | Hive Home: opening a Hive and RSVPing to a plan | Recorded from the real client code | Own | `05-assets/hive-home.mp4` | `05-assets/hive-home.webp` |
| Right, chat | Hive Chat: typing, sending, replies | Recorded from the real client code | Own | `05-assets/hive-chat.mp4` | `05-assets/hive-chat.webp` |
| Watch Demo | The two recordings joined, 21 s, silent | Own | Own | `05-assets/demo.mp4` | `05-assets/hive-home.webp` |

- The recordings use the real app UI at phone width with made-up members, messages
  and plans. No real accounts or private data. The chat clip is cropped to the
  conversation.
- Pexels does not allow implying that people shown endorse a product. Never caption
  them as TrueHive members.
- Mixkit marks some clips "Restricted: personal use only". Check each clip's own page
  before using one.
- Globe land/sea grid: Natural Earth (public domain) via the `world-atlas` package (ISC),
  reduced to one bit per degree and embedded in the page.
