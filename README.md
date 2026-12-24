# IITJ ERP Autopilot (Chrome extension)

Signs in to `erp.iitj.ac.in` for you (login ID → password → random security question → **Send OTP** → reads the OTP from your IITJ Gmail → **Sign In**). From the 24th to the last day of every month it then checks once a day whether **HMC → HMC Information → Student Mess Selection** lets you opt for **No Mess**, and notifies you.

## Install

1. Open `chrome://extensions`, turn on **Developer mode** (top right).
2. Click **Load unpacked** and choose this folder (`iitj-erp-autopilot`).
3. The setup page opens automatically (or right-click the icon → *Options*).

> Keep the folder where it is: Chrome loads the extension from it, and the extension's ID (used by the optional Gmail API redirect URI) depends on the folder path.

## One-time setup

1. **ERP account**: login ID and password. The Gmail address fills in as `<loginid>@iitj.ac.in`.
2. **Security questions**: press *Fetch my 3 questions from ERP* to copy the exact question texts (ERP returns one at random each time, so it asks several times), then type your three answers. You can also type the questions yourself.
3. **Gmail (for the OTP)**: pick one:
   - **Inbox feed (no setup)**: stay signed in to your IITJ Google account in this Chrome profile (open `mail.google.com` once). Press *Test Gmail access* to confirm.
   - **Gmail API (most reliable)**: follow the steps under *Gmail API setup* (create an OAuth client ID of type *Web application*, add the redirect URI shown there), paste the client ID, press **Connect Gmail**. The extension gets read-only access.
   - *Automatic* (default) uses the API if a client ID is set and falls back to the feed.
4. **Save**, then press **Save & test login now** once to watch it work end to end.

Your **Google password is not stored or used**. Google blocks scripted password sign-in, and 2-step verification would break it anyway, so access goes through Google's own sign-in instead.

## Daily check

- Runs once a day from the start day (default **24**) through the **last day of the month** (28/29/30/31 handled), at or after the chosen hour (default 9:00).
- No clicks needed, and no Chrome window needs to be open. Turn on **"Continue running background apps when Google Chrome is closed"** (`chrome://settings/system`, there's a button for it on the setup page). Chrome then keeps running in the system tray and the checks happen there. The PC must be on and online. If it was off or asleep at check time, the check runs within about 30 minutes of Chrome starting again.
- A failed run is retried up to 3 times that day, about an hour apart.
- **No-Mess open**: with *Select No Mess for me* on (the default), it picks No Mess and presses Submit/Save, then reads ERP's reply. It acts only when the page has exactly **one** enabled No Mess choice and exactly **one** Submit/Save button. Anything ambiguous means it does not touch the form and notifies you. After a submission, daily checks stop until next month's window. You get a notification that stays until dismissed either way, and the ERP tab is left open.
- **Not open yet** gives a quiet notification (can be turned off), and the background tab closes.
- **Couldn't tell** means the page layout was unfamiliar. You get a notification and the tab stays open. See *Last mess page snapshot* in Settings for what the page said, then add a pattern under **Advanced**.
- The popup has **Check no-mess now** and **Log in to ERP** (one-click login that leaves the ERP tab open for you).

## More features (v1.2)

- **Checks per day (1x to 4x)**: e.g. 9:00, 13:00, 17:00 in the window, so a portal that opens mid-day is caught the same day.
- **Phone alerts**: install the free ntfy app, press *Make a topic* in Settings, subscribe to it in the app. You get a loud phone ping when the portal opens or No Mess is submitted. Only short status lines are sent, never credentials or ERP data.
- **Skip this month**: "I want mess this month" pauses auto-select for the current month only. It still checks and notifies.
- **Login helper**: an *Auto sign-in* button on the ERP login page when you open it yourself, or optional sign-in on visit (at most once per tab every 10 minutes, so it never loops on a rejected login).
- **Shortcuts**: popup buttons that sign in and click through a menu path you define, e.g. `Academic > Attendance`.
- **History**: run timeline, success rate and this month's No Mess status in Settings, plus a mini timeline in the popup.

## Built on the real IITJ ERP (v1.3)

The mess check no longer guesses from page text. It opens **HMC > HMC Information > Student Mess Selection** by its menu link and reads the same data ERP's own tables use:

- **Exact status**: window dates, whether No Mess is offered, seats taken vs cap, vacation lock for B-roll students, and your current choice.
- **Real submit**: ticks "No Mess" in ERP's own *Select / Change* dialog, presses its Submit, then re-reads ERP's data to confirm No Mess is saved.
- **Rush mode** (default every 30 min from 06:00 inside the window): No Mess seats filled up in 5 of the last 8 months. A pinned ERP tab stays signed in between rush checks so it rarely needs a new OTP. If ERP already lists the next window's dates, rush waits for that day.
- **Mess radar** in Settings and the popup: window, seat meter, your mess history, and your **mess QR code** saved for offline use.
- **Shortcuts from the real menu**: one-tap chips for Attendance Details, My Grades, Student Fees, Mess Bill, Mess-Off Application, Bonafide certificate and more.
- Page-text reading stays as a fallback if ERP changes.

## Safety

- If ERP rejects the login ID, password or security answer, or shows a question you haven't saved, automatic runs **pause** (to avoid locking your account) until you fix the details and press Save.
- If the OTP can't be read from Gmail, the ERP tab comes to the front and asks you to type the OTP yourself. The check then continues on its own.
- The ERP shows an `alert()` after *Send OTP*. Only in tabs the extension is driving, these popups are recorded instead of shown. When you use the ERP yourself, nothing changes.

## Privacy

Credentials, answers and the Gmail token are kept in `chrome.storage.local` of this Chrome profile only. They are not synced, and web pages and content scripts can't read them. They are sent only to `erp.iitj.ac.in` (login) and Google (OTP mail). *Delete all saved data* in Settings wipes everything. Note that anyone with access to your Windows account and this Chrome profile could read them.

## Files

| File | Role |
|---|---|
| `background.js` | Scheduler, login flow, menu navigation, verdict, notifications |
| `content/erp-agent.js` | Injected into ERP pages: fills fields, clicks menu items by text, reads the mess page |
| `content/alert-guard.js` | Suppresses ERP `alert()` only in tabs the extension drives |
| `lib/gmail.js` | OTP lookup via Gmail API or the Gmail inbox Atom feed |
| `lib/util.js` | Month-end window, question matching, OTP extraction |
| `ui/options.*`, `ui/popup.*` | Setup page and toolbar popup |
