# QueueFlow — Stage 3F.1 Live YouTube Runtime Verification Report

**Environment:** `http://localhost:3000` (`next start` production build) via Chrome DevTools MCP (existing signed-in host session `team.aerwnyx`)  
**Temporary Test Event:**
- **Title:** `[TEST] QueueFlow YouTube Embed Verification`
- **Event ID:** `jdx157enPb5sltKWSAbw`
- **Host Redirect URL:** `/host/jdx157enPb5sltKWSAbw`
- **Public Detail URL:** `/events/jdx157enPb5sltKWSAbw`
- **Host Edit URL:** `/host/jdx157enPb5sltKWSAbw/edit`
- **Test Video URL:** `https://www.youtube.com/watch?v=aqz-KE-bpKQ`
- **Cleanup Status:** Left in Firebase per explicit authorization boundary (`"Do not delete the temporary event"`).

---

## 1. Screenshots Collected (`docs/assessment-evidence/stage-3f-1/youtube-runtime/`)

| Screenshot | Viewport | What Was Captured |
| :--- | :--- | :--- |
| `01-host-create-youtube-preview.png` | Desktop (`1280x800`) | `/host/new` showing `[data-testid="youtube-url-input"]`, `"Remove"` button, and live `"Video preview"` embed for `aqz-KE-bpKQ` |
| `02-public-event-detail-embed-desktop.png` | Desktop (`1280x800`) | `/events/jdx157enPb5sltKWSAbw` showing `"Event preview"` section, `"Watch on YouTube"` link, and responsive 16:9 embed |
| `03-public-event-detail-playback-active.png` | Desktop (`1280x800`) | `/events/jdx157enPb5sltKWSAbw` during active playback after clicking Play (opening Big Buck Bunny scene playing cleanly) |
| `04-public-event-detail-embed-mobile.png` | Mobile (`390x844`) | `/events/jdx157enPb5sltKWSAbw` responsive mobile embed, zero horizontal overflow, bottom navigation visible |
| `05-host-edit-persisted-youtube.png` | Desktop (`1280x800`) | `/host/jdx157enPb5sltKWSAbw/edit` pre-populated with persisted `youtubeVideoUrl` and live `"Video preview"` embed (no changes saved) |

---

## 2. Verification Outcomes by Category

### Verified Successfully (Visual + Interactive Runtime)
1. **Host Event Creation Page (`/host/new`):**
   - Authenticated host session rendered `#hostDisplayName` (`"team.aerwnyx"`) and `[data-testid="youtube-url-input"]` (`"Event video (optional)"`).
   - Invalid URL test (`https://vimeo.com/123456`) triggered inline alert `[data-testid="youtube-url-error"]`: `"Enter a valid YouTube URL (youtube.com/watch?v=..., youtu.be/..., /embed/..., or /shorts/...)."`.
   - Clicking `[data-testid="clear-youtube-url"]` (`"Remove"`) cleared the field and dismissed the error/preview.
   - Entering `https://www.youtube.com/watch?v=aqz-KE-bpKQ` rendered `[data-testid="host-video-preview"]` with iframe `src="https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?rel=0"`.
   - Single UI submission created event `jdx157enPb5sltKWSAbw` and redirected to `/host/jdx157enPb5sltKWSAbw`.
2. **Public Event Detail Embed (`/events/jdx157enPb5sltKWSAbw`):**
   - Video section `[data-testid="event-video-embed-section"]` rendered on desktop (`1280x800`) and mobile (`390x844`).
   - Responsive 16:9 sizing verified visually and via bounding-box measurements (see Section 3).
   - **Real playback confirmed:** Clicking Play inside the embedded player started Big Buck Bunny video playback (`03-public-event-detail-playback-active.png` shows the live forest burrow scene playing without overlay), corroborated by active `googlevideo.com/videoplayback` and YouTube watchtime network telemetry.
3. **Host Edit Page (`/host/jdx157enPb5sltKWSAbw/edit`):**
   - Form loaded with `[data-testid="youtube-url-input"]` pre-populated as `https://www.youtube.com/watch?v=aqz-KE-bpKQ` and `[data-testid="host-video-preview"]` rendered cleanly.

### Verified Through Application Data & DOM Inspection
- **Normal App Read Path (`GET /api/v1/events/jdx157enPb5sltKWSAbw`):** HTTP `200`, returned `id: "jdx157enPb5sltKWSAbw"`, `title: "[TEST] QueueFlow YouTube Embed Verification"`, `supportedModes: ["LIVE_QUEUE"]` (`mode: null`), and persisted `youtubeVideoUrl: "https://www.youtube.com/watch?v=aqz-KE-bpKQ"`.
- **Iframe Attributes & Layout Measurements:**
  - `src`: `https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?rel=0` (privacy-enhanced domain + expected video ID `aqz-KE-bpKQ`)
  - `title`: `Event preview: [TEST] QueueFlow YouTube Embed Verification`
  - `loading`: `lazy`
  - Desktop bounding box (`1280x800`): `502.66 x 281.86` (aspect ratio `1.783` ≈ `16:9`)
  - Mobile bounding box (`390x844`): `298 x 166.75` (aspect ratio `1.787` ≈ `16:9`), `document.documentElement.scrollWidth === window.innerWidth === 390` (no horizontal overflow).
- **Network Playback Telemetry:**
  - `GET https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?rel=0` -> `200`
  - `POST https://rr1---sn-vg5obxcq-jb2s.googlevideo.com/videoplayback?...` -> `200`
  - `POST https://www.youtube-nocookie.com/api/stats/watchtime?...` -> `204` (`state=playing`)

### Blocked / Limitations Observed
- **No Auth, Browser, Network, or YouTube Playback Blocks** occurred once remote debugging and host login were active.
- **Minor Console Warnings / Issues (0 Console Errors):**
  - `0` console errors across the verification session.
  - `[warn] Unrecognized feature: 'web-share'.` (from iframe `allow` attribute).
  - `[warn] [WindowMode] detectAndStoreWindowModeAvailability [object Object]`.
  - `[warn] Google Maps JavaScript API has been loaded directly without loading=async...` on host edit page.
  - DevTools form accessibility notices (`count: 1` missing `id`/`name`, `count: 2` unassociated label).
- **Minor Visual Note:** Translucent sticky top bar (`< Back to Events`) slightly overlaps scrolled body text behind it when scrolling down `/events/[eventId]` (visible in screenshots `02`–`04`).

### Not Attempted (By Scope / Safety Rules)
- Saving an edit or removing the video URL on `/host/jdx157enPb5sltKWSAbw/edit` (per `"Do not save any changes unless necessary"`).
- Creating/testing short `youtu.be/...` or `/shorts/...` URL normalization via a second Firebase event (only one test event using `https://www.youtube.com/watch?v=aqz-KE-bpKQ` was authorized; short-link normalization remains covered by unit tests).
- Creating tickets, queue sessions, appointments, comments, or notifications on `jdx157enPb5sltKWSAbw`, or deleting the temporary event.
