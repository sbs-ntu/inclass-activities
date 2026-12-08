/**
 * @OnlyCurrentDoc
 *
 * Photo upload endpoint for the SBS in-class activity pages
 * (https://sbs-ntu.github.io/inclass-activities/).
 *
 * Container-bound to the Google Sheet "SBS in-class upload log" in the lab account
 * (sbslab.ntu@gmail.com) and deployed as a web app: Execute as "Me", access "Anyone".
 * It asks only for non-sensitive scopes (see appsscript.json): drive.file, which reaches
 * only the files and folders this script creates, and spreadsheets.currentonly, which
 * reaches only the bound log sheet. Drive is used through the Drive API v3 advanced
 * service because DriveApp requires the full Drive scope, which Google blocks for
 * unverified scripts.
 *
 * Uploaded photos land in the lab account's My Drive:
 *
 *   SBS in-class uploads/
 *     <activity>/
 *       <dept-year>_<name>/
 *         <dept-year>_<name>_<label>_<yyyyMMdd-HHmmss>.jpg
 *
 * and each photo gets one row in the bound sheet.
 *
 * The page sends one photo per POST request with a text/plain JSON body
 * (no CORS preflight):
 *   { activity, name, dept, label, mimeType, data (base64, no data: prefix) }
 */

const ROOT_FOLDER_NAME = 'SBS in-class uploads';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const MAX_BYTES = 15 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif' };
const HEADER = ['Time', 'Activity', 'Name', 'Department/year', 'Label', 'File', 'Bytes', 'URL'];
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
      const root = folder_('root', ROOT_FOLDER_NAME);
      const target = folder_(folder_(root, activity), person);
      file = Drive.Files.create({ name: fileName, parents: [target] }, Utilities.newBlob(bytes, d.mimeType, fileName));
      const url = 'https://drive.google.com/file/d/' + file.id + '/view';
      log_().appendRow([new Date(), activity, name, dept, label, fileName, bytes.length, url]);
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

/**
 * Id of the child folder `name` under `parentId`, created on first use. Ids are cached in
 * script properties; a cached folder that was trashed or deleted is recreated.
 */
function folder_(parentId, name) {
  const props = PropertiesService.getScriptProperties();
  const key = 'folder:' + parentId + ':' + name;
  const cached = props.getProperty(key);
  if (cached) {
    try {
      if (!Drive.Files.get(cached, { fields: 'trashed' }).trashed) return cached;
    } catch (err) {
      // Deleted or no longer reachable: fall through and create it again.
    }
  }
  const id = Drive.Files.create({ name: name, mimeType: FOLDER_MIME, parents: [parentId] }).id;
  props.setProperty(key, id);
  return id;
}

function log_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADER);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Run once from the editor to grant access and create the upload folder before deploying. */
function setup() {
  const id = folder_('root', ROOT_FOLDER_NAME);
  log_();
  Logger.log('Upload folder: https://drive.google.com/drive/folders/' + id);
}
