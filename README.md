<div align="center">

<img src="docs/images/banner.webp" alt="IITJ ERP Autopilot: signs in, reads the OTP, watches the mess portal, and picks No Mess before the seats run out" width="100%" />

<br /><br />

![Version](https://img.shields.io/badge/version-1.3.3-ff4fa3?style=for-the-badge&labelColor=160c2a)
![Manifest V3](https://img.shields.io/badge/manifest-v3-9b5cff?style=for-the-badge&labelColor=160c2a)
![Chrome 116+](https://img.shields.io/badge/chrome-116%2B-3ff0ff?style=for-the-badge&logo=googlechrome&logoColor=white&labelColor=160c2a)
![No dependencies](https://img.shields.io/badge/dependencies-none-4dffb0?style=for-the-badge&labelColor=160c2a)

**A Chrome extension that signs in to the IIT Jodhpur ERP for you and claims No Mess at month end.**

[Install](#install) · [Setup](#setup) · [How it works](#how-it-works) · [Privacy](#privacy-and-security) · [Troubleshooting](#troubleshooting)

</div>

---

## Why this exists

Opting out of the mess means catching a window that opens for only a few days near the end of the month. No Mess seats are capped and can run out. Every look at the portal costs a password, a random security question and an emailed OTP.

Autopilot does all of that for you, and only bothers you when something happens.

<table>
<tr>
<td width="42%" align="center">
<img src="docs/images/popup-demo.webp" alt="Animated popup showing the open portal, the seat meter and the mess QR code" width="330" />
</td>
<td valign="top">

### What you get

🔐 **One-click ERP login**<br />
Login ID, password, whichever security question appears, and the Gmail OTP.

🍙 **Automatic No Mess**<br />
Finds the open window, picks No Mess, submits it, then checks that ERP saved it.

⚡ **Rush mode**<br />
Checks every 15, 30 or 60 minutes during the window, because seats are limited.

📡 **Mess radar**<br />
Window dates, seats left, your mess history and your mess QR code.

📱 **Phone alerts**<br />
Optional pings through the free ntfy app.

🚀 **Shortcuts**<br />
Sign in and jump straight to Attendance, Grades, Fees, Mess Bill and more.

</td>
</tr>
</table>

> [!IMPORTANT]
> **Auto-select is on by default.** When the portal opens, Autopilot submits No Mess for you. If you want mess this month, press **Skip auto-select this month** in the popup. To always decide yourself, turn off **Select No Mess for me** in Settings.

## Install

1. Download the code: **Code > Download ZIP** and unzip it, or clone it:

   ```bash
   git clone https://github.com/bhavishy2801/iitj-erp-autopilot.git
   ```

2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `iitj-erp-autopilot` folder.
4. The setup page opens by itself.

Keep the folder where it is, because Chrome runs the extension from there. To update, pull or replace the files, then press the reload icon on `chrome://extensions`.

## Setup

<img src="docs/images/settings.webp" alt="The Autopilot settings page" width="100%" />

| Step | What to do |
|:---:|---|
| **1** | Enter your ERP **login ID** and **password**. Your Gmail address fills in by itself. |
| **2** | Press **Fetch my 3 questions from ERP**, then type your three answers. |
| **3** | Stay signed in to your IITJ Gmail in the same Chrome profile, then press **Test Gmail access**. |
| **4** | Press **Save + test login** and watch it sign in once. |

<details>
<summary><b>Make OTP reading more reliable with the Gmail API (optional)</b></summary>
<br />

By default, Autopilot reads the OTP from Gmail's inbox feed using your existing Google sign-in. If that is unreliable for you, connect the Gmail API with **read-only** access:

1. Open **Gmail API setup** under *OTP from Gmail* in Settings and follow the steps to create a Google OAuth client ID.
2. Add the redirect address shown there to that client ID. It is unique to your copy of the extension and changes if you move the folder.
3. Paste the client ID and press **Connect Gmail**.

</details>

<details>
<summary><b>Let it run with every Chrome window closed</b></summary>
<br />

Open `chrome://settings/system` and turn on **Continue running background apps when Google Chrome is closed**. Chrome then stays in the system tray and the checks run there.

The computer still has to be on, awake and online. If it was off at check time, Autopilot catches up after Chrome starts again, as long as the window is still open.

</details>

<details>
<summary><b>Get alerts on your phone</b></summary>
<br />

1. Install the free [ntfy](https://ntfy.sh) app.
2. In Settings, press **Make a topic**, then subscribe to that topic in the app.
3. Press **Send test ping** to check it.

ntfy topics are public to anyone who knows the name, so keep the long random one.

</details>

## How it works

```mermaid
flowchart TD
    A([Month-end check is due]) --> B{Signed in to ERP?}
    B -- No --> C[Login ID, password and security answer]
    C --> D[Send OTP and read it from Gmail]
    D --> E
    B -- Yes --> E[Open Student Mess Selection]
    E --> F{Is No Mess open?}
    F -- Not yet --> G[Check again later]
    F -- Full or not offered --> H[Notify you]
    F -- Locked for vacation --> I[Stop until next month]
    F -- Open --> J{Auto-select on?}
    J -- No --> H
    J -- Yes --> K[Pick No Mess and submit]
    K --> L{Saved in ERP?}
    L -- Yes --> M([Done for the month])
    L -- Unclear --> N[Ask you to double-check]

    classDef good fill:#123d2e,stroke:#4dffb0,color:#ffffff
    classDef warn fill:#4a2338,stroke:#ff4fa3,color:#ffffff
    class M good
    class H,N warn
```

**When it checks**

- From day 24 to the last day of the month by default. You can change the start day.
- With rush mode on (the default), every 30 minutes from 06:00 to midnight. If ERP has already announced the next window, rush waits for its opening day.
- With rush mode off, 1 to 4 times a day.
- It stops for the month once No Mess is submitted.

Between rush checks it keeps one pinned ERP tab open to reuse your session, so it doesn't need a new OTP every time.

## A closer look

### Mess radar

Read from ERP's own Student Mess Selection data on every check. The QR code is saved, so you can open it offline.

<img src="docs/images/radar.webp" alt="Mess radar with window dates, seat meter, mess history and QR code" width="100%" />

### Shortcuts

Add buttons to the popup from your ERP menu with one tap, or type any menu path.

<img src="docs/images/shortcuts.webp" alt="Shortcut editor with quick-add buttons for ERP pages" width="100%" />

### History

Every run is logged, so you can see what it did and why.

<img src="docs/images/history.webp" alt="Run history with success rate, timeline and activity log" width="100%" />

<details>
<summary><b>See the Autopilot settings, the QR view and the finished state</b></summary>
<br />

<img src="docs/images/autopilot.webp" alt="Autopilot schedule and rush mode settings" width="100%" />

<p align="center">
<img src="docs/images/popup-qr.webp" alt="Mess QR code opened from the popup" width="300" />
&nbsp;&nbsp;
<img src="docs/images/popup-done.webp" alt="Popup after No Mess has been selected" width="300" />
</p>

</details>

### Meet Oni-chan

Your rice ball co-pilot. Its face tells you the status at a glance.

<img src="docs/images/moods.webp" alt="Oni-chan in five moods: sleepy, thinking, happy, worried and idle" width="100%" />

<sub>All screenshots use made-up data. The QR code is not a real one.</sub>

## Privacy and security

There is no Autopilot server, no analytics and no tracking. Your details stay in your Chrome profile and are not synced.

| Data | Where it goes |
|---|---|
| ERP login ID, password and security answers | `erp.iitj.ac.in`, only to sign in |
| OTP email | Read from Gmail by your own browser |
| Gmail API token, if you connect it | Google only, with read-only access |
| Phone alerts, if you turn them on | `ntfy.sh`: short status messages such as window dates, seats left or an error. Never your password, answers or OTP |
| Fonts | The Settings page and popup load their fonts from Google Fonts |

**What to know before you use it**

- Your saved details are **not encrypted**. Anyone who can use your computer account and Chrome profile could read them, so don't install this on a shared computer.
- Your **Google password is never asked for or stored**.
- Websites can't read your saved details. Neither can the extension's own scripts that run inside web pages.
- **Delete all saved data** in Settings erases everything.

**Built to avoid mistakes**

- If ERP rejects your details, or shows a question you haven't saved, scheduled checks pause until you press Save again. This avoids repeated wrong attempts on your account.
- If the choice in ERP's form isn't clearly No Mess, nothing is submitted and you get a notification.
- ERP pop-ups are silenced only in tabs Autopilot is driving.

<details>
<summary><b>Why it needs each permission</b></summary>
<br />

| Permission | Used for |
|---|---|
| `storage` | Saving your settings and history in this Chrome profile |
| `alarms` | Starting scheduled checks |
| `notifications` | Desktop alerts |
| `tabs`, `scripting`, `webNavigation` | Opening ERP, filling in the login and reading the mess page inside its frame |
| `identity` | Connecting the Gmail API, if you choose to |
| `background` | Running with every Chrome window closed |
| `*.iitj.ac.in` | Signing in and reading ERP pages |
| `mail.google.com`, `gmail.googleapis.com` | Reading the OTP email |
| `ntfy.sh` | Phone alerts, if you turn them on |

</details>

## Troubleshooting

| Problem | Try this |
|---|---|
| **The OTP isn't found** | Open Gmail in the same Chrome profile and check you're signed in, then press **Test Gmail access**. You can also type the OTP yourself when the ERP tab comes to the front, and the run continues. |
| **Autopilot is paused** | ERP rejected a detail or showed a question you haven't saved. Fix it in Settings and press **Save**. |
| **A run is stuck or not needed** | Press **Stop this run** in the popup or Settings. Closing the ERP tab also ends it. Stop is refused only for the few seconds while No Mess is being submitted. |
| **A check didn't run** | The computer must be on, awake and online with Chrome running. See the background setting under [Setup](#setup). |
| **It can't find a menu item** | ERP may have renamed it. The activity log lists what was on the page. Update the path under **Shortcuts** or **Advanced**. |
| **"Mess change locked this month"** | ERP blocks mess changes for some roll numbers in vacation months. |

Still stuck? [Open an issue](https://github.com/bhavishy2801/iitj-erp-autopilot/issues) with the relevant activity log lines. **Remove your login ID, email and anything personal first.**

## For developers

Plain JavaScript with no build step and no dependencies. Edit a file, then reload the extension.

```text
background.js            Scheduler, login flow, mess check, notifications
content/
  erp-agent.js           Reads and fills ERP pages when asked
  alert-guard.js         Silences ERP pop-ups in tabs Autopilot is driving
  login-helper.js        "Auto sign-in" button on the ERP login page
lib/
  mess.js                Decides what ERP's mess data means
  gmail.js               Finds the OTP through the Gmail API or inbox feed
  util.js                Schedule, question matching, OTP extraction
  storage.js             Settings, state and activity log
  push.js                Phone alerts
ui/                      Popup, Settings, mascot and visual effects
docs/images/             Images used in this README
```

Issues and pull requests are welcome. Never commit real credentials, OTPs, ERP session links or your mess QR code.

## Status and disclaimer

Login, menu navigation and reading mess data work on the live ERP. The final No Mess submission has so far been tested only on a copy of ERP's form, so **check ERP yourself after the first automatic submission**.

This is an unofficial student project, not affiliated with or endorsed by IIT Jodhpur. ERP can change at any time, and you remain responsible for your account and your mess choice. Check that automated access is acceptable under the institute's rules before using it.

<div align="center">
<br />
<img src="icons/icon128.png" alt="IITJ ERP Autopilot icon" width="72" />
<br /><br />
<b>May your No Mess always go through. 🍙</b>
</div>
