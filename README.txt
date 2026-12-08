Songwriter — standalone app

Upload all of these files to the root of a GitHub repository and turn on GitHub Pages.
Full step-by-step instructions are in the "Songwriter app setup guide" doc from Claude.

Files
  index.html              the app
  firebase-adapter.js     sign-in, sync and voice memo storage (your Firebase project)
  config.js               optional: paste your Firebase settings here instead of in the app
  sw.js                   lets the app open and work offline
  manifest.webmanifest    name, colors and icons for installing to the home screen
  icon-192.png, icon-512.png, icon-maskable-512.png
  rhymes.json             rhyming dictionary (CMU Pronouncing Dictionary)
  thes.json               thesaurus (Open English WordNet, CC BY 4.0, based on Princeton WordNet)
  firestore.rules         paste into Firebase > Firestore > Rules
