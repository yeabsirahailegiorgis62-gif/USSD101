# REFERENCE FIDELITY SPECIFICATION

**Project:** CBE USSD Banking Simulator (`DEMO`)  
**Repository:** `/home/yeabsira-hailegiorgis/Documents/USSD`  
**Primary Reference Media Directly Inspected:**
1. **Video 1 (USSD Session Flow):** `media_1798309932367_35839e94.mp4` (`video_2026-12-26_21-10-58.mp4`, `00:00`–`01:25`, ~85.7s; identical duplicate `media_1798364867034_3a9a142b.mp4`)
2. **Video 2 (Messages Thread & Detail Flow):** `media_1798364840943_8438c31c.mp4` (`video_2026-12-26_21-11-39.mp4`, `00:00`–`00:22`, ~23s)
3. **Reference Screenshot (Dialer + USSD Loading Pill):** `media_1798364852260_4f478dce.png` (`459 × 1024` px PNG)

> **Non-Invention Principle:** Every layout, timestamp, wording, and transition in Sections 1–4 is transcribed directly from the reference media above. Items not visible in the recordings are listed explicitly in Section 5 and follow the agreed project specification without inventing real CBE behavior.

---

## 1. Visual Measurements & Device Styling Observed

Measured directly from the reference PNG (`459 × 1024` px) and frame-by-frame inspection of Videos 1 and 2:

| UI Surface | Observed Reference Visual & Spatial Characteristics |
|---|---|
| **Canvas / Shell Background** | Pure `#000000` black across dialer, status bar, bottom bar, and Messages background. |
| **Android Status Bar** | Left: 24-hour clock (`21:02`–`21:04` in Video 1, `01:22` in PNG) + compact notification icons. Right: cellular signal bars + data arrows (no Wi-Fi icon in Video 1; PNG shows Wi-Fi + dual signal), percentage (`16%`/`15%` in Video 1, `22%` in PNG), compact vertical battery outline. |
| **Dialer Header Actions** | Top-right minimal icon row. Empty dialer: Search magnifier + 3-dot vertical overflow (`⋮`). When digits entered (`00:01`–`00:03`): `+` (Add contact) appears left of Search + `⋮`. Below header when typing `*8`, matching contact suggestion row appears (`A Abula - habesh`). |
| **Dialed Number Display** | Large centered pure-white tabular number (`*889#`), ~`36–40px` rendered weight on compact portrait phone viewport, thin vertical caret at right end (`*889\|`), generous black top margin above keypad. |
| **Numeric Keypad Grid (`3×4`)** | Floating transparent keys over `#000000` (zero visible button borders/fills at rest). Circular gray ripple highlight (`~#2a2a2c`) appears momentarily only during press. Key `1` displays a small voicemail infinity loop symbol `∞` below `1`; keys `2`–`9` show spaced uppercase sub-letters (`ABC`..`WXYZ`); `0` shows `+`; `*` and `#` sit vertically centered with slightly softer size. |
| **Call & Delete Action Row** | Centered circular teal-green Call button (`#349e84` / dims to `#224443` when bottom USSD pill overlays) ~`64px` diameter on standard mobile width. Empty state (`00:00`): only Call button visible. With digits (`00:01`–`00:03`): amber Video-call square icon left of Call, white rounded-pentagon Backspace `×` right of Call. |
| **USSD Loading Overlay (`4f478dce.png`, `00:05`–`00:08`, `00:21`–`00:23`, `00:46`, `01:10`)** | Bottom-anchored floating pill (`~16–20px` above bottom navigation bar, horizontal margins ~`12–16px`, dark charcoal `#252527`, `border-radius: ~26px`, ~`78–84px` tall). Contains a **2×2 grid of 4 rotating blue/mint dots** (`#4079e9`, `#467ce5`, `#14cb92`, `#38a8f4`) on the left followed by crisp light-gray text `"USSD code running..."`. Dialer backdrop behind dims subtly. Duration ~`3.0–3.5s` per hop. |
| **USSD Dialog Box (`00:24`–`01:25`)** | Rounded dark-gray surface (`#252527`), `border-radius: ~28px`, subtle elevation without heavy outline or separate header bar. Positioned vertically centered in the space **above the soft Android keyboard** (~`16px` horizontal viewport margins). |
| **USSD Body Typography** | Left-aligned pure-white plain text (~`15px`), natural tight line spacing (`1.4`–`1.45`), menu options formatted strictly as `{Key}:{Label}` with colon and no trailing space (`1:My Account`, `9:CBEBirr`, `1:Back`). |
| **USSD Text Input & Buttons** | Single crisp horizontal bottom underline (`1px`–`1.5px` light gray focusing brighter white), placed directly below body text (`~12–16px` spacing), native Android keyboard visible below dialog during text/PIN/numeric input. Bottom action row splits 50/50 with centered hairline vertical divider: left `Cancel` \| right `Send`. Invalid MMI overlay (`00:09`–`00:10`) uses centered `OK` at bottom of the pill. |
| **Top Heads-Up Notification (`01:20`)** | Top dark floating rounded pill (`#222224`) showing circular blue `CBE` badge, bold `CBE` title, single-line truncated SMS preview (`"Dear Yabsira H/gorgis Tesema You have success..."`), and small chevron/dismiss control. |
| **Messages Inbox & Thread (Video 2)** | Pure `#000000` background. Top hero block: large `"N unread messages"` + rounded pill button `"View"`. Conversation list row with blue `CBE` avatar, preview, right timestamp, unread badge count. Inside `CBE` thread: `<` back, `CBE` header, centered date divider (`Saturday, 26 December`), rounded `#222222` left-aligned cards containing SMS body + horizontal rule + `"View all >"` row, timestamp bottom-right of card. Full detail view: `< CBE` + timestamp header, full unobstructed black scrollable text body, fixed bottom action bar (`Copy text`, ...). |

---

## 2. Exact Screens, Prompts & State Transitions Observed in Video 1

| Timestamp | State / Screen | Exact Transcribed Text | Next Input / Transition |
|---|---|---|---|
| `00:00`–`00:03` | Dialer | Displays `*889#` | Tap Call button (`SIM 1 / SIM 2` prompt in video -> direct dial on web) -> Loading (`USSD code running...`) |
| `00:09`–`00:10` | Invalid MMI Error (from incomplete code `*889#` misread / `*88` cancel) | `Connection problem or invalid MMI code.` + `OK` | Tap `OK` -> Dismiss to Dialer |
| `00:24` | Initial USSD Auth Prompt | `Welcome to CBE Mobile Banking.`<br>`Please enter your PIN to login:` | Enter 4-digit PIN (native keyboard, masked) -> Send -> Loading |
| `00:28` | Main Menu | `1:My Account`<br>`2:Transfer to CBE Account`<br>`3:Beneficiary`<br>`4:Own Account Transfer`<br>`5:CBE Fast Loan`<br>`6:ATM Cash Out`<br>`7:Airtime`<br>`8:Other Transfers`<br>`9:CBEBirr`<br>`10:Next` | Enter menu key -> Send -> Loading (video demonstrates pressing transfer flow into `Transfer from CBE Account`) |
| `00:32` | Source Account Selection | `Transfer from CBE Account`<br>`1:Saving Account-4798`<br>`2:Saving Account-5979`<br>`3:Back` | Enter `2` -> Send -> Loading |
| `00:37` | Recipient Input Prompt | `Please enter Phone OR account you want to transfer` | Enter `1000533764798` -> Send -> Loading |
| `00:48` | Amount Prompt | `Yabsira H/gorgis Tesema ETB Saving Account-5979 to`<br>`Yabsira H/gorgis Tesema ETB Saving Account-4798`<br>`Enter Amount` | Enter `5` -> Send -> (Loading / transition) |
| `00:56` | Reason Prompt | `Yabsira H/gorgis Tesema ETB Saving Account-5979 to`<br>`Yabsira H/gorgis Tesema ETB Saving Account-4798`<br>`Amount:5`<br>`Enter Reason` | Enter `bgv` -> Send -> PIN Confirmation |
| `01:05` | PIN Payment Prompt | `Yabsira H/gorgis Tesema ETB Saving Account-5979 to`<br>`Yabsira H/gorgis Tesema ETB Saving Account-4798`<br>`Amount:5`<br>`Remark:bgv`<br><br>`Enter PIN to pay` | Enter 4-digit PIN (`4767` shown briefly per Android char reveal then masked) -> Send -> Loading |
| `01:11` | Transfer Completion | `Completed ETB5.00 transfer From Yabsira H/gorgis Tesema to Yabsira H/gorgis Tesema-4798, To bgv on 26/12/2026 FT2636180TWK Service Charge 0.0 VAT (15%)0.0`<br>`1:Back` | Enter `1` -> Send -> Returns to Main Menu (`01:21`) + Top SMS notification slides down (`01:20`) |

---

## 3. Exact Message Text Transcribed from Video 2

- **Unread Summary:** `140 unread messages` + `View` pill
- **CBE Thread Row (`00:00`–`00:02`):** `Dear Yabsira, H/gorgis Tesema You have received ETB 5.00 from account 1********5979 (Yabsira H/gorgis Tesema...`
- **Debit SMS Example (`00:09`):**
  ```text
  Dear Yabsira H/gorgis Tesema, You have successfully transferred ETB 5.00 from account 1*********4798 to account 1*********5979 (Yabsira H/gorgis Tesema). Service charge of ETB 0.00 and VAT (15%) of ETB 0.00 and Disaster Recovery(5%) of 0.00 with total of ETB 5.00. Your current balance is ETB 0.39. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/...
  ```
- **Action Row:** `View all >` -> opens detail screen with `Copy text` bottom action.

---

## 4. Current Differences vs. Reference & Planned Fidelity Alignments

| Element | Current Simulator Behavior | Reference Behavior | Action Planned (Step 5 / Phase 09) |
|---|---|---|---|
| **USSD Dialog Positioning vs Keyboard** | Fixed centered (`flex items-center justify-center`), lacks `visualViewport` keyboard adaptation | Sits cleanly centered **above the open native keyboard** | Adapt `USSDDialog` height/alignment using `window.visualViewport` resize events so native soft keyboards never obscure `Cancel \| Send` or input underline |
| **USSD Loading Colors & Pill Sizing** | `rounded-[24px]`, generic emerald/blue dot hexes | `#252527`, `rounded-[26px]`, spacious `~78px` pill, blue (`#4079e9`, `#5089f0`, `#38a8f4`) + mint (`#14cb92`) dots | Match `#252527` pill dimensions and exact PNG dot palette |
| **USSD Action Divider & Input Underline** | Full-button-height `border-r`, `border-neutral-400` | Centered compact vertical hairline divider between `Cancel` and `Send`; bright thin underline | Refine divider height & crisp underline spacing in `USSDInput` and `USSDActionButtons` |
| **Dialer Call Button Color & Header `+`** | `#2ca06c` bright emerald; header always shows only Search + `⋮` | Muted teal-green Call circle (`#349e84`), `+` icon visible next to Search & `⋮` when digits entered, subtle press ripple on transparent keys | Align `cbe.callGreen` / dialer action polish and show `+` contact hint icon alongside Search + `⋮` when digits are entered |
| **In-App Top Notification Banner & Sender** | Shows clean `CBE` sender name only (no circular CBE logo badge) + CBE transfer message format matching Video 2 | Single bold sender label (`CBE`) + message preview (`"Dear ... You have..."`) without circular logo inside banner/messages | Aligned: `'CBE'` name only, no circular logo badges, offline-safe local link handling for receipt preview |
| **Transfer Sequence & Prompts** | `TRANSFER_RECIPIENT_INPUT` -> `TRANSFER_RECIPIENT_NAME_INPUT` (`Enter recipient full name:`) -> `TRANSFER_AMOUNT_INPUT` (`Saving Account-XXXX`, showing entered receiver name) -> `TRANSFER_REASON_INPUT` (`Saving Account XXXX`) -> `TRANSFER_PIN_INPUT` (`Remark:... \n\nEnter PIN to pay`, `Cancel \| Send` only) -> `TRANSFER_SUCCESS` (`Service Charge 0.0\nVAT(15%)0.0`) | Matches 4 reference photographs (`b17a0eb3.jpg` .. `d4813886.jpg`) & explicit recipient-name entry step | Exact reference prompts, entered receiver name visibility, and caret `#5e97f6` aligned |
| **Bottom Navigation Tabs** | `Phone` \| `Messages` | `Keypad` \| `Recents` \| `Contacts` | Preserved `Phone` \| `Messages` per customer-facing app architecture |

---

## 5. Behaviors Not Observable in Supplied Videos (Governed by Project Requirements)

The following workflows do not appear in Video 1, Video 2, or Screenshot `4f478dce.png` and strictly follow the project specification:
- **Three-dot dropdown contents:** `Settings`, `Account information`, `Lock application`, `Logout`.
- **Installation Activation, PIN Setup, and PIN Unlock screens:** Backend-driven single-use activation code flow, 4-digit PIN setup, and failed-attempt lockout.
- **Customer Settings & Account Information overlays:** Account holder name editing (`PATCH /api/users/me`), ledger-safe target balance configuration (`PATCH /api/accounts/:id/demo-balance`), and PIN change (`POST /api/auth/pin/change`).
- **USSD Options `1`, `3`, `4`–`10` internal screens:** Preserved existing backend `1:My Account` (Balance Inquiry, Mini Statement, Account Details), `3:Beneficiary` (read-only list), `4`–`9` unavailable demo placeholders (`1:Back`), and `10:Next` (`Other Services`).
- **Receipt Detail Card & Admin Dashboard (`/admin`):** Implemented per Phases 05–09 backend/admin requirements without exposing admin tools on customer screens.

