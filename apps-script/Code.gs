/**
 * ATR Forest Civil Works – "Add record" and "Edit work" receiver.
 * Saves a record sent by the website into the "works" sheet and the photo into the works_Images Drive folder,
 * or (action "update") changes an existing row found by its ID_No.
 *
 * Setup (once), signed in as the Google account that owns the sheet and the photo folder:
 *  1. Open the civil-works Google Sheet > Extensions > Apps Script. Delete what is there, paste this file, Save.
 *  2. Change the PIN in setPin() below, choose setPin in the function list at the top and press Run.
 *     Allow the permissions it asks for. (Run it again any time you want to change the PIN.)
 *  3. Deploy > New deployment > type "Web app". Execute as: Me. Who has access: Anyone. Deploy.
 *  4. Copy the Web app URL (ends in /exec) and send it to be added to the website.
 * After editing this code later: Deploy > Manage deployments > edit (pencil) > Version: New version > Deploy.
 */
const SHEET_ID = '1zQYDFJ8cJNiZhuKysX9rHrJRUg--cde7or3h9hllRSQ';
const SHEET_NAME = 'works';
const FOLDER_ID = '1bGTxzjS1F13fwUKfeOcrDzmjkp-NX5Wi'; // works_Images
const TZ = 'Asia/Kolkata';

function setPin() {
  PropertiesService.getScriptProperties().setProperty('PIN', 'CHANGE-ME-1234'); // <-- put your PIN here
}

function doGet() {
  return out({ ok: true, service: 'ATR civil works add-record', update: true, deleteOldPhoto: true, photoDate: true });
}

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    const pin = PropertiesService.getScriptProperties().getProperty('PIN');
    if (!pin || pin === 'CHANGE-ME-1234') return out({ ok: false, error: 'PIN is not set up yet' });
    if (String(d.pin || '') !== pin) return out({ ok: false, error: 'Wrong PIN' });
    for (const k of ['year', 'division', 'range', 'section', 'beat', 'structure']) {
      if (!String(d[k] || '').trim()) return out({ ok: false, error: 'Missing ' + k });
    }
    if (d.action === 'update') return updateRecord(d);
    if (!d.photo) return out({ ok: false, error: 'Missing photo' });

    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(SHEET_NAME);
      const vals = sh.getDataRange().getValues();
      const head = vals[0].map(String);
      const norm = h => h.toLowerCase().replace(/[^a-z]/g, '');
      const col = n => head.findIndex(h => norm(h) === n);
      const ids = vals.slice(1).map(r => Number(r[col('idno')])).filter(n => n > 0);
      const id = (ids.length ? Math.max.apply(null, ids) : 5000) + 1;
      const now = new Date();

      const bytes = Utilities.base64Decode(String(d.photo).split(',').pop());
      const name = id + '.Photo.' + Utilities.formatDate(now, TZ, 'HHmmss') + '.jpg';
      const file = DriveApp.getFolderById(FOLDER_ID).createFile(Utilities.newBlob(bytes, 'image/jpeg', name));
      const photoUrl = 'https://drive.google.com/file/d/' + file.getId() + '/view';

      const row = head.map(() => '');
      const set = (k, v) => { const i = col(k); if (i >= 0) row[i] = v; };
      const num = v => (String(v || '').trim() !== '' && !isNaN(Number(v))) ? Number(v) : String(v || '').trim();
      set('idno', id);
      set('division', String(d.division).trim());
      set('range', String(d.range).trim());
      set('section', String(d.section).trim());
      set('beat', String(d.beat).trim());
      set('compno', num(d.comp));
      set('location', String(d.location || '').trim());
      set('scheme', String(d.scheme || '').trim());
      set('year', String(d.year).trim());
      set('structure', String(d.structure).trim());
      set('latitude', num(d.lat));
      set('longitude', num(d.lng));
      set('photourl', photoUrl);
      let kmlUrl = '';
      if (d.kml) {
        const ext = d.kmlType === 'kmz' ? 'kmz' : 'kml';
        const mime = ext === 'kmz' ? 'application/vnd.google-earth.kmz' : 'application/vnd.google-earth.kml+xml';
        const kname = id + '.KML.' + Utilities.formatDate(now, TZ, 'HHmmss') + '.' + ext;
        const kf = DriveApp.getFolderById(FOLDER_ID).createFile(Utilities.newBlob(Utilities.base64Decode(String(d.kml)), mime, kname));
        kmlUrl = 'https://drive.google.com/file/d/' + kf.getId() + '/view';
        set('kmlfile', kmlUrl);
      }
      const taken = photoDate(d.date) || Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
      set('picturetakendate', Utilities.parseDate(taken, TZ, 'yyyy-MM-dd'));
      sh.appendRow(row);
      // keep Year as text (e.g. 2026-27)
      const yc = col('year'); if (yc >= 0) sh.getRange(sh.getLastRow(), yc + 1).setNumberFormat('@').setValue(String(d.year).trim());
      const dc = col('picturetakendate'); if (dc >= 0) sh.getRange(sh.getLastRow(), dc + 1).setNumberFormat('dd/mm/yyyy');
      return out({ ok: true, id: id, photo: photoUrl, kml: kmlUrl, date: taken });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return out({ ok: false, error: String(err && err.message || err) });
  }
}

/** Edit an existing work, found by its ID_No. A new photo or KML file is optional; without one the old link is kept. */
function updateRecord(d) {
  const id = String(d.id || '').trim();
  if (!id) return out({ ok: false, error: 'Missing ID' });
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(SHEET_NAME);
    const vals = sh.getDataRange().getValues();
    const head = vals[0].map(String);
    const norm = h => h.toLowerCase().replace(/[^a-z]/g, '');
    const col = n => head.findIndex(h => norm(h) === n);
    const ic = col('idno');
    let r = -1;
    for (let i = 1; i < vals.length; i++) if (String(vals[i][ic]).trim() === id) { r = i; break; }
    if (r < 0) return out({ ok: false, error: 'Work ID ' + id + ' was not found in the sheet' });
    const rowNo = r + 1, now = new Date();
    const num = v => (String(v || '').trim() !== '' && !isNaN(Number(v))) ? Number(v) : String(v || '').trim();
    const set = (k, v, fmt) => { const i = col(k); if (i < 0) return; const c = sh.getRange(rowNo, i + 1); if (fmt) c.setNumberFormat(fmt); c.setValue(v); };
    set('division', String(d.division).trim());
    set('range', String(d.range).trim());
    set('section', String(d.section).trim());
    set('beat', String(d.beat).trim());
    set('compno', num(d.comp));
    set('location', String(d.location || '').trim());
    set('scheme', String(d.scheme || '').trim());
    set('year', String(d.year).trim(), '@');
    set('structure', String(d.structure).trim());
    set('latitude', num(d.lat));
    set('longitude', num(d.lng));
    let photoUrl = '', kmlUrl = '', oldPhoto = '';
    if (d.photo) {
      const name = id + '.Photo.' + Utilities.formatDate(now, TZ, 'HHmmss') + '.jpg';
      const file = DriveApp.getFolderById(FOLDER_ID).createFile(Utilities.newBlob(Utilities.base64Decode(String(d.photo).split(',').pop()), 'image/jpeg', name));
      photoUrl = 'https://drive.google.com/file/d/' + file.getId() + '/view';
      set('photourl', photoUrl);
      if (d.deleteOldPhoto === true) oldPhoto = deleteOldPhoto(vals, r, col('photourl'), String(d.oldPhotoId || ''));
    }
    // the photo's own date when the site sends it; otherwise today for a new photo, and no change without one
    const taken = photoDate(d.date) || (d.photo ? Utilities.formatDate(now, TZ, 'yyyy-MM-dd') : '');
    if (taken) set('picturetakendate', Utilities.parseDate(taken, TZ, 'yyyy-MM-dd'), 'dd/mm/yyyy');
    if (d.kml) {
      const ext = d.kmlType === 'kmz' ? 'kmz' : 'kml';
      const mime = ext === 'kmz' ? 'application/vnd.google-earth.kmz' : 'application/vnd.google-earth.kml+xml';
      const kf = DriveApp.getFolderById(FOLDER_ID).createFile(Utilities.newBlob(Utilities.base64Decode(String(d.kml)), mime, id + '.KML.' + Utilities.formatDate(now, TZ, 'HHmmss') + '.' + ext));
      kmlUrl = 'https://drive.google.com/file/d/' + kf.getId() + '/view';
      set('kmlfile', kmlUrl);
    }
    return out({ ok: true, id: id, updated: true, photo: photoUrl, kml: kmlUrl, oldPhoto: oldPhoto, date: taken });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Moves the replaced photo of row r to the Drive bin (it can be restored for 30 days). vals = the sheet before the change.
 * Only the photo that this row had, only from the works_Images folder, and not if another work uses the same photo.
 * Returns 'deleted' or the reason it was kept. The record itself is already saved, so this never throws.
 */
function deleteOldPhoto(vals, r, c, wantedId) {
  try {
    const idOf = v => (String(v || '').match(/[-\w]{25,}/) || [''])[0];
    const old = c < 0 ? '' : idOf(vals[r][c]);
    if (!old) return 'this record had no old photo';
    if (old !== wantedId) return 'the photo of this record was changed by someone else in the meantime';
    if (vals.some((row, i) => i > 0 && i !== r && idOf(row[c]) === old)) return 'another work uses the same photo';
    const file = DriveApp.getFileById(old), parents = file.getParents();
    let ours = false;
    while (parents.hasNext()) if (parents.next().getId() === FOLDER_ID) ours = true;
    if (!ours) return 'it is not in the works photo folder';
    file.setTrashed(true);
    return 'deleted';
  } catch (err) {
    return 'Google Drive did not allow it (' + String(err && err.message || err) + ')';
  }
}

/** A photo date sent as yyyy-MM-dd, or '' if it is missing or not a date up to today. */
function photoDate(v) {
  const s = String(v || '');
  return /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s) && s <= Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd') ? s : '';
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
