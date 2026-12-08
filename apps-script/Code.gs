/**
 * Photo upload endpoint for the SBS in-class activity pages
 * (https://sbs-ntu.github.io/inclass-activities/).
 *
 * Deploy this as a Google Apps Script web app from the lab account
 * (sbslab.ntu@gmail.com): Execute as "Me", Who has access "Anyone".
 * Uploaded photos land in that account's Drive:
 *
 *   SBS in-class uploads/
 *     Upload log                      (Google Sheet, one row per photo)
 *     <activity>/
 *       <dept-year>_<name>/
 *         <dept-year>_<name>_<label>_<yyyyMMdd-HHmmss>.jpg
 *
 * The page sends one photo per POST request with a text/plain JSON body
 * (no CORS preflight):
 *   { activity, name, dept, label, mimeType, data (base64, no data: prefix) }
 */

const ROOT_FOLDER_NAME = 'SBS in-class uploads';
const LOG_SHEET_NAME = 'Upload log';
const MAX_BYTES = 15 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif' };
const TIME_ZONE = 'Asia/Taipei';

function doGet() {
  return json_({ ok: true, service: 'sbs-inclass-upload' });
}

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    const activity = clean_(d.activity, 60);
    const name = clean_(d.name, 40);
    const dept = clean_(d.dept, 40);
    const label = clean_(d.label || 'photo', 40);
    if (!/^[A-Za-z0-9_-]+$/.test(activity)) throw new Error('Invalid activity.');
    if (!name || !dept) throw new Error('Name and department/year are required.');
    if (ALLOWED_TYPES.indexOf(d.mimeType) < 0) throw new Error('Only image files are accepted.');
    const bytes = Utilities.base64Decode(String(d.data || ''));
    if (!bytes.length) throw new Error('Empty file.');
    if (bytes.length > MAX_BYTES) throw new Error('File is larger than 15 MB.');

    const stamp = Utilities.formatDate(new Date(), TIME_ZONE, 'yyyyMMdd-HHmmss');
    const person = dept + '_' + name;
    const fileName = person + '_' + label + '_' + stamp + '.' + EXTENSIONS[d.mimeType];

    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    let file;
    try {
      const root = folder_(DriveApp.getRootFolder(), ROOT_FOLDER_NAME);
      const target = folder_(folder_(root, activity), person);
      file = target.createFile(Utilities.newBlob(bytes, d.mimeType, fileName));
      logSheet_(root).appendRow([new Date(), activity, name, dept, label, fileName, bytes.length, file.getUrl()]);
    } finally {
      lock.releaseLock();
    }
    return json_({ ok: true, file: fileName });
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

/** Strip path separators and control characters; collapse whitespace. */
function clean_(value, maxLength) {
  return String(value || '')
    .replace(/[\u0000-\u001f\u007f\/\\:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function folder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function logSheet_(root) {
  const it = root.getFilesByName(LOG_SHEET_NAME);
  if (it.hasNext()) return SpreadsheetApp.open(it.next()).getSheets()[0];
  const ss = SpreadsheetApp.create(LOG_SHEET_NAME);
  DriveApp.getFileById(ss.getId()).moveTo(root);
  const sheet = ss.getSheets()[0];
  sheet.appendRow(['Time', 'Activity', 'Name', 'Department/year', 'Label', 'File', 'Bytes', 'URL']);
  sheet.setFrozenRows(1);
  return sheet;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Run once from the editor to grant Drive and Sheets access before deploying. */
function setup() {
  const root = folder_(DriveApp.getRootFolder(), ROOT_FOLDER_NAME);
  logSheet_(root);
  Logger.log('Ready: ' + root.getUrl());
}
