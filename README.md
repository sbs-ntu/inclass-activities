# In-class activities

Worksheets for in-class exercises of Speech Behaviors and Speech Sciences, served on GitHub Pages at
<https://sbs-ntu.github.io/inclass-activities/>. Each activity is a self-contained
`index.html` in its own folder.

| Folder | Activity | Upload id |
| --- | --- | --- |
| `palatography/` | Palatography & Linguography | `2026-12-palatography-linguography` |

## Photo upload

Students fill in their name and department/year (系級) in the page's upload section and
press Upload. The page resizes each photo to at most 2400 px (JPEG, quality 0.88) and sends
one POST per photo to a Google Apps Script web app (`apps-script/`), which saves it to the
lab account's Drive (sbslab.ntu@gmail.com) and logs one row per photo in the Google Sheet
the script is bound to:

```
SBS in-class uploads/<upload id>/<系級>_<姓名>/<系級>_<姓名>_<label>_<yyyyMMdd-HHmmss>.jpg
```

Labels are `<Technique>_<word>` for the per-word photos and `extra-<n>` for added photos.
Typed answers (student number, technique and the per-word observations) are sent once any
observation is filled in, as plain text: one row per submission in a tab of the log sheet
named after the upload id, with the activity's words as column headers (since 2026-12-09;
an image of the answers was used before). A changed answer is sent again as a new row, so
the latest row per student counts. Submission is this upload only; students do not hand in
a PDF on NTU COOL (decided 2026-12-08).
The endpoint URL is the `UPLOAD_URL` constant near the end of each page's script; with an
empty URL the page reports that upload is not open yet.

The script asks only for two non-sensitive scopes, `drive.file` (files and folders it
created) and `spreadsheets.currentonly` (its bound sheet), and reaches Drive through the
Drive API v3 advanced service. `DriveApp` needs the full Drive scope, and Google blocks that
for unverified scripts ("This app is blocked", with no Advanced link; seen 2026-12-08).
Because of `drive.file`, the script sees only the upload folders it created itself: do not
recreate them by hand. Their ids are cached in the script properties.

### Deploying the Apps Script (once, from the lab account)

1. Sign in to Google as the lab account. In Drive, create a Google Sheet named
   `SBS in-class upload log`, then open Extensions → Apps Script.
2. Project Settings (gear) → tick "Show appsscript.json manifest file in editor".
3. Editor: replace `appsscript.json` with `apps-script/appsscript.json` and `Code.gs` with
   `apps-script/Code.gs`; save.
4. Choose the function `setup` and press Run; allow the two permissions. This creates the
   `SBS in-class uploads` folder and the sheet's header row.
5. Deploy → New deployment → type Web app; Execute as **Me**, Who has access **Anyone** → Deploy.
6. Copy the web app URL (`https://script.google.com/macros/s/…/exec`) into `UPLOAD_URL`.

After editing the script, update the existing deployment (Manage deployments → edit →
Version: New version) so the URL stays the same.

## Closing uploads

The endpoint accepts posts from anyone who has the URL. After the collection window,
archive the deployment (Manage deployments → Archive) or set `UPLOAD_URL` back to `''`.

## Editing and publishing

`main` is the published site. Pull requests opened from a branch of this repository
(for example the `codex/…` branches of Codex cloud) are squash-merged as soon as they are
opened by `.github/workflows/auto-merge.yml`, and Pages updates about a minute later.
Draft pull requests and pull requests from forks wait for a manual merge.

## Adding an activity

Copy an activity folder, give it a new upload id (`ACTIVITY` constant, letters, digits,
`-` and `_` only), and add a row to the table above and a link in the root `index.html`.
