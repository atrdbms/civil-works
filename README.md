# Forest Civil Works Database – Amrabad Tiger Reserve

A single-page website (`index.html`) for the ATR civil works register.

- **Data:** read live from the `works` tab of the civil-works Google Sheet every time the page opens (the sheet must stay shared as "anyone with the link can view"). If the sheet can't be reached, a built-in snapshot is shown.
- **Photos:** the `Photo_url` column holds Google Drive links; the site shows Drive thumbnails.
- **Views:** dashboard charts, Google satellite map, works with photos (cards/table, CSV), and reports (cross-tab abstract + statement of works, print/PDF/CSV).
- **Filters:** division, range, section, beat, scheme, year, structure and free-text search, applied to every view.

To add works, add rows to the Google Sheet with the same columns. No change to the site is needed.

## Photo location and date

Adding or replacing a photo looks for its latitude and longitude, first in the file (EXIF), then in the text printed on the picture (`assets/photo-location.js`). The range, section, beat and compartment then come from `kml/beats.geojson` and `kml/compartments.geojson`, matched to the names in `assets/beats.json`.
The photo's date is read the same way and fills in Photo date and the financial year (April to March). For a printed date such as 06-05-2023 the day is taken first, and the form offers the other meaning.
The location message lists works already recorded within ±0.002° of the photo's place, and works in the same beat, so they can be checked before the location is used.
Water Grid loads `assets/photo-location.js` from this site, so keep its address and what `read` returns.
The text reader in `assets/ocr/` is [Tesseract.js](https://github.com/naptha/tesseract.js) 5.1.1 with its English data (`@tesseract.js-data/eng`, 4.0.0_best_int), both Apache-2.0. It is kept here so it works offline in the ATR-DBMS app.

`apps-script/Code.gs` must be deployed again (new version) after it changes.

Hosted with GitHub Pages from the `main` branch.
