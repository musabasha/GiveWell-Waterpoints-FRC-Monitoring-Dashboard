# GiveWell Waterpoints – Daily FRC Monitoring Dashboard

**Live dashboard:** https://musabasha.github.io/GiveWell-Waterpoints-FRC-Monitoring-Dashboard/

A public dashboard for daily free residual chlorine (FRC) monitoring. Operators submit the FRC form in KoboCollect. About every 15 minutes, GitHub fetches the new submissions from KoboToolbox and republishes the dashboard on GitHub Pages. While the page is open, it checks for new data every 5 minutes.

```
KoboCollect (operators)  →  KoboToolbox  →  GitHub Actions (every 15 min)  →  GitHub Pages (public dashboard)
```

Your KoboToolbox API key is kept in GitHub's encrypted **Secrets**. It is never published on the website.

---

## What's in this folder

| Path | What it is |
|---|---|
| `site/` | The website: `index.html`, `style.css`, `app.js` |
| `site/data/` | Data files written by the workflow (`frc.json`, `frc.csv`). They contain sample data until Kobo is connected |
| `scripts/fetch_kobo.py` | Pulls submissions from KoboToolbox and writes the data files |
| `config.json` | Your Kobo question names, the FRC target range and display labels |
| `.github/workflows/update-dashboard.yml` | The scheduled job that refreshes and publishes the site |

---

## Set-up (about 15 minutes)

### 1. The GitHub repository
This repository already holds everything. Settings are done in the repository's **Settings** tab.

### 2. Turn on GitHub Pages
**Settings → Pages → Build and deployment → Source: GitHub Actions.**

### 3. Get your KoboToolbox details
- **API key:** in KoboToolbox, open **Account settings → Security → API key** and copy it.
- **Asset UID:** open your FRC form in KoboToolbox. The UID is the code in the address bar after `/forms/`, for example `aBcD3eFgHiJkLmNoPqRs`.
- **Server:** `https://kf.kobotoolbox.org` (global server) or `https://eu.kobotoolbox.org` (EU server). Use the address you sign in to.

### 4. Add them to GitHub
In the repository, go to **Settings → Secrets and variables → Actions**.
- **Secrets** tab → **New repository secret**:
  - `KOBO_TOKEN` = your API key
  - `KOBO_ASSET_UID` = your form's asset UID
- **Variables** tab → **New repository variable** (only if you are *not* on the global server):
  - `KOBO_SERVER` = for example `https://eu.kobotoolbox.org`

### 5. Match `config.json` to your form
> **Already done for the `daily_frc_monitoring` KoboToolbox form:** `monitoring_date` → date, `lga`, `ward`, `settlement` → water point (submissions where the settlement is "Other" are left out; remove `"other"` from `exclude_waterpoint_values` to include them), `frc_level` → FRC, with the form's bands: below 0.2 mg/L inadequate, 0.2–0.5 acceptable, above 0.5 high. Enumerator names, GPS, photos and comments are not published. That form has no chlorinator, stock or action questions, so those parts of the dashboard are hidden (their fields are `null`). If you add those questions later, put their names in `config.json` and they will appear.

Open `config.json` (click the pencil icon on GitHub to edit it). Under `"fields"`, set each value to the **name** of the matching question in your XLSForm. Use the `name` column, not the label:

| Dashboard field | Default question name | Meaning |
|---|---|---|
| `lga` | `lga` | Local Government Area |
| `ward` | `ward` | Ward (optional) |
| `waterpoint` | `waterpoint_id` | Waterpoint / borehole ID |
| `frc` | `frc_reading` | FRC reading in mg/L |
| `chlorinator` | `chlorinator_status` | Chlorinator working or faulty |
| `stock` | `chlorine_stock` | Chlorine stock level |
| `action` | `action_taken` | Action taken (for example, calibrated) |
| `submitted_at` | `_submission_time` | When the form was submitted (leave as is) |

Questions inside groups work without the group name. `frc_reading` also finds `group_test/frc_reading`.

Also check:
- `"frc_target"`: the acceptable FRC range (default 0.5–1.0 mg/L). Readings outside it are flagged as under- or over-chlorinated.
- `"values"`: which choice names mean a **fault** (`chlorinator_fault`) or **low stock** (`stock_low`).
- `"labels"`: how choice names are displayed. For example, to show `mmc` as `MMC`, set `"lga": { "mmc": "MMC", "jere": "Jere" }`.

### 6. Water point list (automatic)
The list of water points is built automatically from **all** KoboCollect submissions. Every settlement that has ever submitted (except "Other") is on it, so a new settlement appears as soon as its first report arrives. It is tagged **New** during its first week. The **Water points not reported** table shows, for each settlement with no reading on the selected dates, when it last reported and how many days ago. The workflow log lists settlements that haven't reported in the last 60 days.

### 7. Run it
Go to **Actions → Update FRC dashboard → Run workflow**. When it turns green (about 1 minute), your dashboard is live at:

```
https://musabasha.github.io/GiveWell-Waterpoints-FRC-Monitoring-Dashboard/
```

From then on, it refreshes by itself about every 15 minutes.

---

## Faster refresh: outside timer (every 15 minutes)
GitHub runs the built-in schedule only every few hours on free accounts. A free outside timer (cron-job.org) starts the update every 15 minutes instead.

**1. Create a GitHub token that can only start this update**
GitHub → your photo → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**
- Name: `FRC dashboard timer`, Expiration: up to 1 year (put a reminder in your calendar to renew it)
- Repository access: **Only select repositories** → `GiveWell-Waterpoints-FRC-Monitoring-Dashboard`
- Permissions → Repository permissions → **Actions: Read and write** (nothing else)
- Generate, then copy the token (it is shown only once). Never paste it into chats, emails or the repository.

**2. Create the timer at https://cron-job.org** (free account) → **Create cronjob**
- Title: `FRC dashboard refresh`
- URL: `https://api.github.com/repos/musabasha/GiveWell-Waterpoints-FRC-Monitoring-Dashboard/actions/workflows/update-dashboard.yml/dispatches`
- Schedule: **Every 15 minutes**
- **Advanced** tab:
  - Request method: **POST**
  - Headers (add each):
    - `Authorization` = `Bearer <your token>`
    - `Accept` = `application/vnd.github+json`
    - `X-GitHub-Api-Version` = `2022-11-28`
    - `Content-Type` = `application/json`
  - Request body: `{"ref":"main"}`
- Save, then use **Test run**: a response of **204** (or 200) means it worked, and a new run appears on the **Actions** tab within seconds.

**If it stops working:** a 401 or 403 response means the token expired or lacks *Actions: Read and write*; create a new token and update the `Authorization` header. The built-in schedule keeps running as a backup.

## Using the data in Excel or Power BI
The latest data is always available as a CSV at:
```
https://musabasha.github.io/GiveWell-Waterpoints-FRC-Monitoring-Dashboard/data/frc.csv
```
- **Power BI:** Get data → Web → paste the link. Set a scheduled refresh in the Power BI Service.
- **Excel:** Data → From Web → paste the link.

---

## Good to know
- **Privacy:** the site is public. Only the fields in `config.json` are published. Operator names, phone numbers, GPS points and photos in the Kobo form are **never copied** to the site. Don't map a personal field into `config.json`.
- **Timing:** with the outside timer (see *Faster refresh*), new submissions appear within about 15–20 minutes; without it, GitHub's own schedule may run only every few hours. The dot in the header turns amber if the data is more than 45 minutes old.
- **Staying on:** GitHub pauses scheduled jobs in public repositories after 60 days without activity. The workflow's `keepalive` job re-enables itself on each scheduled run so it keeps running. If it is ever paused, open **Actions → Update FRC dashboard → Enable workflow**.
- **History:** the dashboard shows the last 60 days of readings (`history_days` in `config.json`). The water point list and each one's last report use all submissions. Your full data stays in KoboToolbox.
- **Troubleshooting:** if a run fails, open it on the **Actions** tab. The error message says whether the API key, the asset UID or the server address is wrong.
- **Testing on your computer:** run `python scripts/fetch_kobo.py` (it writes sample data when no key is set), then `python -m http.server -d site 8000` and open http://localhost:8000.
