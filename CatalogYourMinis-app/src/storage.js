import { getApp, getApps, initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { SCHEMA_VERSION, sanitizeCatalog } from "./domain.js";

export const PHOTO_SAFETY_LIMIT_BYTES = 8 * 1000 * 1000 * 1000;
export const CLOUDINARY_FREE_CREDITS = 25;

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const allowedEmails = String(import.meta.env.VITE_ALLOWED_EMAILS || "")
  .split(",")
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);

export const cloudConfigured = Object.values(firebaseConfig).every(
  (value) => typeof value === "string" && value && !value.startsWith("replace-")
);

let auth;
let db;

function services() {
  if (!cloudConfigured) {
    throw new Error("The free cloud connection has not been configured yet.");
  }
  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  auth ||= getAuth(app);
  db ||= getFirestore(app);
  return { auth, db };
}

function currentUser() {
  const user = services().auth.currentUser;
  if (!user) throw new Error("Sign in to open your collection.");
  if (allowedEmails.length && !allowedEmails.includes(user.email?.toLowerCase() || "")) {
    throw new Error("This email address is not approved for this collection.");
  }
  return user;
}

function gameCollection(user = currentUser()) {
  return collection(services().db, "users", user.uid, "games");
}

function entryCollection(user = currentUser()) {
  return collection(services().db, "users", user.uid, "entries");
}

function photoUsage(catalog) {
  return catalog.entries.reduce((total, entry) => total + (Number(entry.imageBytes) || 0), 0);
}

function resultFromCatalog(catalog, user = currentUser()) {
  const safeCatalog = sanitizeCatalog(catalog);
  return {
    catalog: safeCatalog,
    account: user.email || "",
    storage: {
      photoBytes: photoUsage(safeCatalog),
      uploadSafetyLimitBytes: PHOTO_SAFETY_LIMIT_BYTES,
      estimatedFreePhotoLimitBytes: PHOTO_SAFETY_LIMIT_BYTES,
      cloudinaryCredits: CLOUDINARY_FREE_CREDITS,
      entryCount: safeCatalog.entries.length,
    },
  };
}

export function watchAccount(onChange) {
  if (!cloudConfigured) {
    onChange(null);
    return () => {};
  }
  const { auth } = services();
  setPersistence(auth, browserLocalPersistence).catch(() => {});
  return onAuthStateChanged(auth, (user) => {
    if (
      user &&
      allowedEmails.length &&
      !allowedEmails.includes(user.email?.toLowerCase() || "")
    ) {
      firebaseSignOut(auth).finally(() => onChange(null));
      return;
    }
    onChange(user);
  });
}

export async function signIn(email, password) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (allowedEmails.length && !allowedEmails.includes(normalizedEmail)) {
    throw new Error("This email address is not approved for this collection.");
  }
  const { auth } = services();
  await setPersistence(auth, browserLocalPersistence);
  return signInWithEmailAndPassword(auth, normalizedEmail, password);
}

export function requestPasswordReset(email) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (allowedEmails.length && !allowedEmails.includes(normalizedEmail)) {
    return Promise.reject(new Error("This email address is not approved for this collection."));
  }
  return sendPasswordResetEmail(services().auth, normalizedEmail);
}

export function signOut() {
  return firebaseSignOut(services().auth);
}

function documentsToCatalog(gamesSnapshot, entriesSnapshot) {
  return sanitizeCatalog({
    schemaVersion: SCHEMA_VERSION,
    games: gamesSnapshot.docs.map((item) => ({ id: item.id, ...item.data() })),
    entries: entriesSnapshot.docs.map((item) => ({ id: item.id, ...item.data() })),
  });
}

export function watchCatalog(onChange, onError) {
  const user = currentUser();
  let gamesSnapshot = null;
  let entriesSnapshot = null;
  const emit = () => {
    if (gamesSnapshot && entriesSnapshot) {
      onChange(resultFromCatalog(documentsToCatalog(gamesSnapshot, entriesSnapshot), user));
    }
  };
  const fail = (error) => onError?.(error);
  const stopGames = onSnapshot(gameCollection(user), (snapshot) => {
    gamesSnapshot = snapshot;
    emit();
  }, fail);
  const stopEntries = onSnapshot(entryCollection(user), (snapshot) => {
    entriesSnapshot = snapshot;
    emit();
  }, fail);
  return () => {
    stopGames();
    stopEntries();
  };
}

export async function loadCatalog() {
  const user = currentUser();
  const [games, entries] = await Promise.all([
    getDocs(gameCollection(user)),
    getDocs(entryCollection(user)),
  ]);
  return resultFromCatalog(documentsToCatalog(games, entries), user);
}

export async function createGame(game) {
  const user = currentUser();
  const saved = {
    name: String(game.name || "").trim(),
    createdAt: game.createdAt || new Date().toISOString(),
  };
  await setDoc(doc(gameCollection(user), game.id), saved);
  return { game: { id: game.id, ...saved } };
}

async function authorizedFetch(path, options = {}) {
  const token = await currentUser().getIdToken();
  const response = await fetch(path, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  if (!response.ok) {
    let message = "The photo service could not complete that request.";
    try {
      const body = await response.json();
      if (body?.error) message = body.error;
    } catch {
      // Keep the friendly fallback when the endpoint did not return JSON.
    }
    throw new Error(message);
  }
  return response.status === 204 ? null : response.json();
}

async function destroyCloudPhoto(imageId) {
  if (!imageId) return;
  await authorizedFetch("/api/cloudinary-delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ publicId: imageId }),
  });
}

async function deleteDocuments(references) {
  const { db } = services();
  for (let index = 0; index < references.length; index += 450) {
    const batch = writeBatch(db);
    references.slice(index, index + 450).forEach((reference) => batch.delete(reference));
    await batch.commit();
  }
}

export async function deleteGame(id) {
  const user = currentUser();
  const entries = await getDocs(query(entryCollection(user), where("gameId", "==", id)));
  await Promise.all(entries.docs.map((item) => destroyCloudPhoto(item.data().imageId)));
  await deleteDocuments([
    ...entries.docs.map((item) => item.ref),
    doc(gameCollection(user), id),
  ]);
}

function recordForCloud(entry) {
  const { imagePreview, imageBlob, ...record } = entry;
  return sanitizeCatalog({
    games: [{ id: entry.gameId, name: "Temporary" }],
    entries: [record],
  }).entries[0];
}

export async function createEntry(entry) {
  const user = currentUser();
  const saved = recordForCloud(entry);
  await setDoc(doc(entryCollection(user), entry.id), saved);
  return { entry: saved };
}

export async function updateEntry(entry) {
  const user = currentUser();
  const saved = recordForCloud(entry);
  await setDoc(doc(entryCollection(user), entry.id), saved);
  return { entry: saved };
}

export async function deleteEntry(id) {
  const user = currentUser();
  const reference = doc(entryCollection(user), id);
  const snapshot = await getDoc(reference);
  if (snapshot.exists()) await destroyCloudPhoto(snapshot.data().imageId);
  await deleteDoc(reference);
}

export function getImage(entry) {
  return entry?.imageUrl || "";
}

export async function setImage(entryId, blob, currentUsage = 0, existingBytes = 0) {
  const projected = Number(currentUsage) - Number(existingBytes) + blob.size;
  if (projected > PHOTO_SAFETY_LIMIT_BYTES) {
    throw new Error(
      "Photo uploads are paused at the app's 8 GB safety limit so the account always remains on the no-payment plan."
    );
  }

  const signed = await authorizedFetch("/api/cloudinary-signature", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entryId }),
  });
  const upload = new FormData();
  upload.append("file", blob, `${entryId}.jpg`);
  upload.append("api_key", signed.apiKey);
  upload.append("timestamp", String(signed.timestamp));
  upload.append("public_id", signed.publicId);
  upload.append("overwrite", "true");
  upload.append("invalidate", "true");
  upload.append("signature", signed.signature);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(signed.cloudName)}/image/upload`,
    { method: "POST", body: upload }
  );
  const photo = await response.json();
  if (!response.ok) {
    throw new Error(photo?.error?.message || "The photo could not be uploaded.");
  }

  const updatedAt = new Date().toISOString();
  const fields = {
    imageId: photo.public_id,
    imageUrl: photo.secure_url,
    imageBytes: Number(photo.bytes) || blob.size,
    updatedAt,
  };
  return { ...fields, bytes: fields.imageBytes };
}

export async function deleteImage(entryId) {
  const reference = doc(entryCollection(), entryId);
  const snapshot = await getDoc(reference);
  if (!snapshot.exists()) return;
  await destroyCloudPhoto(snapshot.data().imageId);
  await setDoc(
    reference,
    { imageId: "", imageUrl: "", imageBytes: 0, updatedAt: new Date().toISOString() },
    { merge: true }
  );
}

export function compressImage(file, maxWidth = 1200, quality = 0.72) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Choose a JPG, PNG, WebP, or other image file."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const scale = Math.min(1, maxWidth / image.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          reject(new Error("Image processing is unavailable."));
          return;
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error("The selected photo could not be compressed."));
              return;
            }
            resolve({ blob, preview: URL.createObjectURL(blob) });
          },
          "image/jpeg",
          quality
        );
      };
      image.onerror = () => reject(new Error("The selected image could not be loaded."));
      image.src = typeof reader.result === "string" ? reader.result : "";
    };
    reader.onerror = () => reject(new Error("The selected file could not be read."));
    reader.readAsDataURL(file);
  });
}

export function createBackup(catalog) {
  return {
    application: "CatalogYourMinis",
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    note: "Collection records and Cloudinary photo references.",
    catalog: sanitizeCatalog(catalog),
  };
}

export async function restoreBackup(document) {
  if (document?.application !== "CatalogYourMinis" || !document?.catalog) {
    throw new Error("This is not a Catalog Your Minis data backup.");
  }
  const user = currentUser();
  const restored = sanitizeCatalog(document.catalog);
  const currentEntries = await getDocs(entryCollection(user));
  const retainedPhotoIds = new Set(restored.entries.map((entry) => entry.imageId).filter(Boolean));
  await Promise.all(
    currentEntries.docs
      .map((item) => item.data().imageId)
      .filter((imageId) => imageId && !retainedPhotoIds.has(imageId))
      .map(destroyCloudPhoto)
  );
  const currentGames = await getDocs(gameCollection(user));
  await deleteDocuments([
    ...currentEntries.docs.map((item) => item.ref),
    ...currentGames.docs.map((item) => item.ref),
  ]);

  const writes = [
    ...restored.games.map((game) => ({
      reference: doc(gameCollection(user), game.id),
      value: { name: game.name, createdAt: game.createdAt },
    })),
    ...restored.entries.map((entry) => ({
      reference: doc(entryCollection(user), entry.id),
      value: recordForCloud(entry),
    })),
  ];
  const { db } = services();
  for (let index = 0; index < writes.length; index += 450) {
    const batch = writeBatch(db);
    writes.slice(index, index + 450).forEach(({ reference, value }) => batch.set(reference, value));
    await batch.commit();
  }
  return restored;
}

export function downloadFile(filename, contents, type) {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
