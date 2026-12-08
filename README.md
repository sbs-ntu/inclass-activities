# In-class activities

Worksheets for in-class exercises, served on GitHub Pages at
<https://sbs-ntu.github.io/inclass-activities/>. Each activity is a self-contained
`index.html` in its own folder.

| Folder | Activity | Upload id |
| --- | --- | --- |
| `palatography/` | Palatography & Linguography | `2026-12-palatography-linguography` |

## Photo upload

Students fill in their name and department/year (系級) in the page's upload section and
press Upload. The page resizes each photo to at most 2400 px (JPEG, quality 0.88) and sends
one POST per photo to a Google Apps Script web app (`apps-script/Code.gs`), which saves it
to the lab account's Drive (sbslab.ntu@gmail.com):

```
SBS in-class uploads/
  Upload log                    Google Sheet, one row per photo
  <upload id>/<系級>_<姓名>/<系級>_<姓名>_<label>_<yyyyMMdd-HHmmss>.jpg
```

Labels are `<Technique>_<word>` for the per-word photos and `extra-<n>` for added photos.
The endpoint URL is the `UPLOAD_URL` constant near the end of each page's script; with an
empty URL the page reports that upload is not open yet.

### Deploying the Apps Script (once, from the lab account)

1. Sign in to Google as the lab account and open <https://script.google.com/> → New project.
2. Replace the editor's contents with `apps-script/Code.gs`; save.
3. Choose the function `setup` and press Run; grant the Drive and Sheets permissions
   (unverified-app screen: Advanced → Go to project). This creates the root folder and the log.
4. Deploy → New deployment → type Web app; Execute as **Me**, Who has access **Anyone** → Deploy.
5. Copy the web app URL (`https://script.google.com/macros/s/…/exec`) into `UPLOAD_URL`.

After editing `Code.gs`, update the existing deployment (Manage deployments → edit →
Version: New version) so the URL stays the same.

### Closing uploads

The endpoint accepts posts from anyone who has the URL. After the collection window,
archive the deployment (Manage deployments → Archive) or set `UPLOAD_URL` back to `''`.

## Adding an activity

Copy an activity folder, give it a new upload id (`ACTIVITY` constant, letters, digits,
`-` and `_` only), and add a row to the table above and a link in the root `index.html`.
