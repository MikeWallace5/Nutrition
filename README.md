# Nutrition

A web page for iPhone that scans a food's barcode, looks up its nutrition, and adds it all up for the day.

- Scan with the camera, type the barcode number, or enter a food by hand
- Set how much you ate, in servings or grams
- See the day's calories, macros and nutrients, and step back through earlier days
- Looks like an iOS app, in light and dark mode
- Add anything you've had before from **My foods**, with one tap at the amount you last ate
- See a food's Nutri-Score (A to E) and how processed it is (NOVA)
- Search by name: everyday foods as you type, and packaged brands at the press of a button
- Find better-graded foods of the same kind when something isn't an A
- Look up produce by the PLU number on its sticker, or by name
- Combine foods into a meal and log it all at once, in any portion
- Swipe left on a food or meal to remove it from a day, with undo
- Correct a food once and later scans use your numbers

There is no build step, account, or server. The log lives in the browser's storage on the phone.

## Put it on your iPhone

The camera needs an `https` address. GitHub Pages provides one:

1. In this repository, open **Settings > Pages**. Under **Build and deployment**, choose **Deploy from a branch**, then `main` and `/ (root)`, and save.
2. Open the address it gives you in Safari on the iPhone.
3. Tap **Share > Add to Home Screen**, and use it from that icon.

Add it to the Home Screen before you start logging. Safari and the Home Screen app keep separate storage, and Safari can clear a site's data if you don't visit for a while. Use **Save a backup** at the bottom of the page now and then.

## Work on it

    npm start    # http://localhost:8080 (needs Python 3)
    npm test     # needs Node 20 or later

| File | What it holds |
| --- | --- |
| `nutrition.js` | Barcode checks, food parsing, totals |
| `app.js` | Screens, camera, storage |
| `produce.js`, `produce.json` | Produce lookup, and the PLU and USDA data it uses |
| `search.js`, `usda.json` | Search by name, and 8,400 everyday foods from the USDA |
| `better.js` | Healthier options: picks a category, ranks and compares |
| `tools/` | Scripts that rebuild `produce.json` and `usda.json` from their sources |
| `styles.css` | Styling |
| `vendor/` | [barcode-detector](https://github.com/Sec-ant/barcode-detector) 3.2.6 and its ZXing WebAssembly file (MIT) |

Safari doesn't turn on its built-in barcode reader by default, so the scanner ships with the page.

## Data

Food data comes from [Open Food Facts](https://world.openfoodfacts.org) under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). Volunteers enter it, so some products are missing or incomplete. The page marks nutrients a food doesn't list instead of counting them as zero. Nutri-Score and NOVA grades come from the same database, and many products don't have one. The logos in `grades/` are the official Nutri-Score artwork, copied from Open Food Facts; don't redraw them. Lookups are limited to 15 a minute per connection.

Produce comes from the USDA National Nutrient Database for Standard Reference, Release 28 (public domain), matched to PLU codes from the [plu](https://github.com/ankane/plu) project (MIT), which cleaned up the International Federation for Produce Standards list. Varieties without their own USDA entry use the general one, so a Honeycrisp counts as "Apples, raw, with skin". Codes the USDA has nothing for ask you to enter the nutrition.
