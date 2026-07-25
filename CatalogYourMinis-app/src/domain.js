export const SCHEMA_VERSION = 3;
export const STATUS_OPTIONS = ["Unsorted", "Unbuilt", "Assembled", "Primed", "Painted", "Finished"];
export const DEFAULT_STATUS = "Unsorted";
export const ALL_GAMES = "__all_games__";
export const ALL_STATUSES = "__all_statuses__";

export function uid() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function upsertById(items, nextItem) {
  const index = items.findIndex((item) => item.id === nextItem.id);
  if (index === -1) return [...items, nextItem];
  return items.map((item, itemIndex) => (itemIndex === index ? nextItem : item));
}

export function normalizeQuantity(value) {
  const quantity = Number.parseInt(value, 10);
  return Number.isFinite(quantity) && quantity > 0 ? Math.min(quantity, 99999) : 1;
}

export function normalizeMoney(value) {
  if (value === "" || value === null || value === undefined) return "";
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) / 100 : "";
}

export function normalizeStatus(value) {
  return STATUS_OPTIONS.includes(value) ? value : DEFAULT_STATUS;
}

export function normalizeTags(value) {
  const source = Array.isArray(value) ? value : cleanText(value).split(",");
  const seen = new Set();
  return source
    .map(cleanText)
    .filter((tag) => {
      const key = tag.toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function emptyCatalog() {
  return {
    schemaVersion: SCHEMA_VERSION,
    games: [],
    entries: [],
  };
}

export function emptyEntry(gameId = "") {
  return {
    id: "",
    gameId,
    name: "",
    manufacturer: "",
    productCode: "",
    faction: "",
    quantity: 1,
    status: DEFAULT_STATUS,
    storageLocation: "",
    acquisitionDate: "",
    purchasePrice: "",
    tags: [],
    notes: "",
    imageId: "",
    imageUrl: "",
    imageBytes: 0,
    imagePreview: "",
    imageBlob: null,
  };
}

export function sanitizeCatalog(raw) {
  if (!raw || typeof raw !== "object") return emptyCatalog();

  const games = Array.isArray(raw.games)
    ? raw.games
        .map((game) => ({
          id: cleanText(game?.id) || uid(),
          name: cleanText(game?.name),
          createdAt: cleanText(game?.createdAt) || new Date().toISOString(),
        }))
        .filter((game) => game.name)
    : [];

  const uniqueGames = [];
  const gameIds = new Set();
  for (const game of games) {
    if (gameIds.has(game.id)) continue;
    gameIds.add(game.id);
    uniqueGames.push(game);
  }

  const entries = Array.isArray(raw.entries)
    ? raw.entries
        .map((entry) => ({
          id: cleanText(entry?.id) || uid(),
          gameId: cleanText(entry?.gameId),
          name: cleanText(entry?.name),
          manufacturer: cleanText(entry?.manufacturer),
          productCode: cleanText(entry?.productCode),
          faction: cleanText(entry?.faction),
          quantity: normalizeQuantity(entry?.quantity),
          status: normalizeStatus(entry?.status),
          storageLocation: cleanText(entry?.storageLocation),
          acquisitionDate: cleanText(entry?.acquisitionDate),
          purchasePrice: normalizeMoney(entry?.purchasePrice),
          tags: normalizeTags(entry?.tags),
          notes: cleanText(entry?.notes),
          imageId: cleanText(entry?.imageId),
          imageUrl: cleanText(entry?.imageUrl),
          imageBytes: Math.max(0, Number.parseInt(entry?.imageBytes, 10) || 0),
          createdAt: cleanText(entry?.createdAt) || new Date().toISOString(),
          updatedAt: cleanText(entry?.updatedAt) || new Date().toISOString(),
        }))
        .filter((entry) => entry.name && gameIds.has(entry.gameId))
    : [];

  const uniqueEntries = [];
  const entryIds = new Set();
  for (const entry of entries) {
    if (entryIds.has(entry.id)) continue;
    entryIds.add(entry.id);
    uniqueEntries.push(entry);
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    games: uniqueGames,
    entries: uniqueEntries,
  };
}

export function summarizeCatalog(catalog) {
  const quantities = Object.fromEntries(STATUS_OPTIONS.map((status) => [status, 0]));
  let totalMiniatures = 0;
  let totalValue = 0;

  for (const entry of catalog.entries) {
    totalMiniatures += entry.quantity;
    quantities[entry.status] = (quantities[entry.status] || 0) + entry.quantity;
    if (typeof entry.purchasePrice === "number") totalValue += entry.purchasePrice;
  }

  return {
    games: catalog.games.length,
    catalogEntries: catalog.entries.length,
    totalMiniatures,
    paintedMiniatures: quantities.Painted + quantities.Finished,
    backlogMiniatures: totalMiniatures - quantities.Painted - quantities.Finished,
    totalValue: Math.round(totalValue * 100) / 100,
    quantities,
  };
}

export function csvCell(value) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

export function catalogToCsv(catalog) {
  const games = new Map(catalog.games.map((game) => [game.id, game.name]));
  const rows = [
    [
      "Game",
      "Miniature / Product",
      "Manufacturer",
      "Product Code",
      "Faction",
      "Quantity",
      "Status",
      "Storage Location",
      "Acquisition Date",
      "Purchase Price",
      "Tags",
      "Notes",
      "Has Photo",
    ],
    ...catalog.entries.map((entry) => [
      games.get(entry.gameId) || "",
      entry.name,
      entry.manufacturer,
      entry.productCode,
      entry.faction,
      entry.quantity,
      entry.status,
      entry.storageLocation,
      entry.acquisitionDate,
      entry.purchasePrice,
      entry.tags.join(" | "),
      entry.notes,
      entry.imageId ? "Yes" : "No",
    ]),
  ];
  return rows.map((row) => row.map(csvCell).join(",")).join("\n");
}
