import test from "node:test";
import assert from "node:assert/strict";
import {
  catalogToCsv,
  normalizeQuantity,
  normalizeTags,
  sanitizeCatalog,
  summarizeCatalog,
  upsertById,
} from "./domain.js";

const catalog = {
  schemaVersion: 3,
  games: [{ id: "infinity", name: "Infinity", createdAt: "2026-01-01T00:00:00.000Z" }],
  entries: [
    {
      id: "nomads",
      gameId: "infinity",
      name: "Nomads Action Pack",
      manufacturer: "Corvus Belli",
      productCode: "281522",
      faction: "Nomads",
      quantity: 10,
      status: "Painted",
      storageLocation: "Case A",
      acquisitionDate: "2026-01-01",
      purchasePrice: 89.99,
      tags: ["Army", "army", "Starter"],
      notes: "Ready for play",
      imageId: "nomads",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  ],
};

test("quantities are positive, whole, and bounded", () => {
  assert.equal(normalizeQuantity("4"), 4);
  assert.equal(normalizeQuantity(0), 1);
  assert.equal(normalizeQuantity("not a number"), 1);
  assert.equal(normalizeQuantity(200000), 99999);
});

test("tags are trimmed and deduplicated without losing the first spelling", () => {
  assert.deepEqual(normalizeTags([" Army ", "army", "Starter"]), ["Army", "Starter"]);
});

test("live updates replace an existing record instead of duplicating it", () => {
  const original = [{ id: "nomads", name: "Nomads" }];
  const replacement = { id: "nomads", name: "Nomads Action Pack" };
  assert.deepEqual(upsertById(original, replacement), [replacement]);
  assert.deepEqual(upsertById([], replacement), [replacement]);
});

test("sanitization removes orphan entries and unsafe values", () => {
  const cleaned = sanitizeCatalog({
    ...catalog,
    entries: [
      ...catalog.entries,
      { ...catalog.entries[0], id: "orphan", gameId: "missing", name: "Orphan" },
    ],
  });
  assert.equal(cleaned.entries.length, 1);
  assert.deepEqual(cleaned.entries[0].tags, ["Army", "Starter"]);
});

test("summary totals physical miniatures rather than rows", () => {
  const summary = summarizeCatalog(sanitizeCatalog(catalog));
  assert.equal(summary.catalogEntries, 1);
  assert.equal(summary.totalMiniatures, 10);
  assert.equal(summary.paintedMiniatures, 10);
  assert.equal(summary.totalValue, 89.99);
});

test("CSV export includes the useful collection fields", () => {
  const csv = catalogToCsv(sanitizeCatalog(catalog));
  assert.match(csv, /"Game","Miniature \/ Product"/);
  assert.match(csv, /"Infinity","Nomads Action Pack"/);
  assert.match(csv, /"Yes"/);
});
