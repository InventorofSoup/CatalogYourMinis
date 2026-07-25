# Catalog Your Minis

Catalog Your Minis is a private, phone-friendly collection tracker for tabletop miniatures. It records games, miniature groups, quantities, painting progress, factions, storage locations, purchase information, tags, notes, and photographs.

## What the rebuilt app does

- Keeps each approved email address's collection private.
- Synchronizes records between phone and computer.
- Compresses photographs to a maximum width of 1200 pixels before uploading.
- Stores collection records with Firebase Spark and photographs with Cloudinary Free.
- Searches and filters by game, status, name, manufacturer, faction, tags, and notes.
- Exports spreadsheet data and a restorable JSON data file.
- Displays current photo usage and pauses uploads at 8 GB.

The JSON download contains collection records and Cloudinary photo references. Deleting a game or entry also deletes its associated photograph.

## Zero-billing design

This project deliberately uses plans that require no payment information:

- Firebase Spark provides authentication and Firestore's free quota. If a quota is exceeded, that Firebase service is shut off instead of billing overage.
- Cloudinary Free provides 25 combined monthly credits for storage, transformations, and bandwidth. It requires no credit card.
- Netlify Free hosts the interface and the two small protected photo-management endpoints. Its monthly credits have a hard limit and cannot automatically recharge.
- The app performs image resizing in the browser, so it does not spend Cloudinary transformation credits.
- The app pauses uploads at 8 GB to reserve free credits for viewing photographs.

Do not link a billing account to the Firebase project, do not upgrade it to Blaze, and do not add payment information to Cloudinary. If the collection eventually outgrows these free services, export it and decide deliberately whether the project justifies paid hosting.

## Accounts and configuration

The owner needs:

1. A Firebase project left on the no-cost Spark plan.
2. Email/password Authentication enabled in Firebase.
3. An approved user account created in Firebase Authentication.
4. One Firestore database with the included `firestore.rules` published after replacing the placeholder email.
5. A Cloudinary Free account with no payment method.
6. The Firebase public web-app settings and Cloudinary account values placed in Netlify's project environment settings.

Copy `.env.example` to `.env` for local development and replace its placeholders. `CLOUDINARY_API_SECRET` must only be stored in `.env` or Netlify's protected environment settings; never commit it.

## Development

From `CatalogYourMinis-app`:

- `pnpm install` installs the exact dependency set.
- `pnpm test` checks catalog calculations, data cleanup, exports, and signature helpers.
- `pnpm run dev` starts the interface.
- `pnpm run build` creates the production bundle.

The app intentionally provides sign-in and password reset but no public registration screen. Only email addresses listed in the app settings, Vercel settings, and Firestore rules are authorized.
