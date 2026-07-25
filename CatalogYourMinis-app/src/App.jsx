import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ALL_GAMES,
  ALL_STATUSES,
  STATUS_OPTIONS,
  catalogToCsv,
  cleanText,
  emptyEntry,
  normalizeMoney,
  normalizeQuantity,
  normalizeStatus,
  normalizeTags,
  summarizeCatalog,
  uid,
  upsertById,
} from "./domain.js";
import {
  compressImage,
  cloudConfigured,
  createEntry,
  createGame,
  createBackup,
  deleteEntry,
  deleteGame,
  deleteImage,
  downloadFile,
  getImage,
  requestPasswordReset,
  restoreBackup,
  setImage,
  signIn,
  signOut,
  updateEntry,
  watchAccount,
  watchCatalog,
} from "./storage.js";

function Modal({ title, children, onClose, wide = false }) {
  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className={`modal ${wide ? "modal-wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="modal-header">
          <div>
            <p className="eyebrow">Collection record</p>
            <h2>{title}</h2>
          </div>
          <button className="button button-quiet" type="button" onClick={onClose}>Close</button>
        </header>
        <div className="modal-body">{children}</div>
      </section>
    </div>
  );
}

function StatCard({ label, value, detail, tone = "teal" }) {
  return (
    <article className={`stat-card stat-${tone}`}>
      <span className="stat-mark" aria-hidden="true" />
      <span>{label}</span>
      <strong>{value}</strong>
      {detail ? <small>{detail}</small> : null}
    </article>
  );
}

function formatBytes(value) {
  const bytes = Number(value) || 0;
  if (bytes < 1024 * 1024) return `${Math.max(0, bytes / 1024).toFixed(bytes ? 1 : 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function LoginScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [working, setWorking] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setWorking(true);
    setMessage("");
    try {
      await signIn(email, password);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sign-in failed.");
    } finally {
      setWorking(false);
    }
  }

  async function resetPassword() {
    if (!email.trim()) {
      setMessage("Enter your email address first.");
      return;
    }
    setWorking(true);
    try {
      await requestPasswordReset(email);
      setMessage("Password-reset instructions were sent if that approved account exists.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Password reset could not be started.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <main className="login-shell">
      <section className="login-card">
        <div>
          <p className="eyebrow">Private miniature collection</p>
          <h1>Catalog Your Minis</h1>
          <p>
            Sign in to reach the collection shared between your phone and computer.
            The project uses no-payment free plans and stops at their limits.
          </p>
        </div>
        {cloudConfigured ? (
          <form onSubmit={submit} className="login-form">
            <label className="field">
              <span>Email</span>
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>Password</span>
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
            <button className="button button-primary" type="submit" disabled={working}>
              {working ? "Signing in…" : "Sign in"}
            </button>
            <button className="login-link" type="button" onClick={resetPassword} disabled={working}>
              Reset password
            </button>
          </form>
        ) : (
          <div className="setup-note">
            <strong>Cloud setup is not connected yet.</strong>
            <span>The interface is ready; Firebase and Cloudinary account details are still needed.</span>
          </div>
        )}
        {message ? <p className="login-message" role="status">{message}</p> : null}
      </section>
    </main>
  );
}

function App() {
  const [catalog, setCatalog] = useState({ schemaVersion: 3, games: [], entries: [] });
  const [ready, setReady] = useState(false);
  const [selectedGameId, setSelectedGameId] = useState(ALL_GAMES);
  const [statusFilter, setStatusFilter] = useState(ALL_STATUSES);
  const [search, setSearch] = useState("");
  const [gameModalOpen, setGameModalOpen] = useState(false);
  const [gameName, setGameName] = useState("");
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [detailId, setDetailId] = useState("");
  const [editingId, setEditingId] = useState("");
  const [form, setForm] = useState(emptyEntry());
  const [imageMap, setImageMap] = useState({});
  const [account, setAccount] = useState("");
  const [storage, setStorage] = useState(null);
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [viewMode, setViewMode] = useState("grid");
  const importInput = useRef(null);

  useEffect(() => {
    return watchAccount((nextUser) => {
      setUser(nextUser);
      setAccount(nextUser?.email || "");
      setAuthReady(true);
      if (!nextUser) {
        setCatalog({ schemaVersion: 3, games: [], entries: [] });
        setStorage(null);
        setReady(true);
      }
    });
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    setReady(false);
    return watchCatalog(
      (result) => {
        setCatalog(result.catalog);
        setAccount(result.account);
        setStorage(result.storage);
        setReady(true);
      },
      (error) => {
        setNotice(error instanceof Error ? error.message : "Your collection could not be synchronized.");
        setReady(true);
      }
    );
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    function loadImages() {
      const pairs = catalog.entries.map((entry) => [
        entry.id,
        entry.imageId ? getImage(entry) : "",
      ]);
      if (!cancelled) setImageMap(Object.fromEntries(pairs));
    }
    loadImages();
    return () => {
      cancelled = true;
    };
  }, [catalog.entries]);

  const gamesById = useMemo(
    () => new Map(catalog.games.map((game) => [game.id, game])),
    [catalog.games]
  );

  const summary = useMemo(() => summarizeCatalog(catalog), [catalog]);

  const gameTotals = useMemo(() => {
    const totals = Object.fromEntries(catalog.games.map((game) => [game.id, 0]));
    for (const entry of catalog.entries) {
      totals[entry.gameId] = (totals[entry.gameId] || 0) + entry.quantity;
    }
    return totals;
  }, [catalog]);

  const filteredEntries = useMemo(() => {
    const query = search.trim().toLowerCase();
    return catalog.entries
      .filter((entry) => selectedGameId === ALL_GAMES || entry.gameId === selectedGameId)
      .filter((entry) => statusFilter === ALL_STATUSES || entry.status === statusFilter)
      .filter((entry) => {
        if (!query) return true;
        return [
          entry.name,
          entry.manufacturer,
          entry.productCode,
          entry.faction,
          entry.storageLocation,
          entry.status,
          entry.tags.join(" "),
          entry.notes,
          gamesById.get(entry.gameId)?.name,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query);
      })
      .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")) || a.name.localeCompare(b.name));
  }, [catalog.entries, gamesById, search, selectedGameId, statusFilter]);

  const detailEntry = catalog.entries.find((entry) => entry.id === detailId) || null;
  const workbenchEntries = useMemo(
    () =>
      catalog.entries
        .filter((entry) => !["Painted", "Finished"].includes(entry.status))
        .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))
        .slice(0, 3),
    [catalog.entries]
  );

  const statusGroups = useMemo(() => {
    const painted = summary.quantities.Painted + summary.quantities.Finished;
    const assembled = summary.quantities.Assembled;
    const inProgress = summary.quantities.Primed;
    const notStarted = summary.quantities.Unsorted + summary.quantities.Unbuilt;
    return [
      { label: "Painted", value: painted, tone: "mint" },
      { label: "Assembled", value: assembled, tone: "mustard" },
      { label: "In progress", value: inProgress, tone: "blue" },
      { label: "Not started", value: notStarted, tone: "coral" },
    ];
  }, [summary]);

  function updateForm(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function removeSelectedPhoto() {
    setForm((current) => {
      if (current.imagePreview?.startsWith("blob:")) URL.revokeObjectURL(current.imagePreview);
      return {
        ...current,
        imageId: "",
        imageUrl: "",
        imageBytes: 0,
        imagePreview: "",
        imageBlob: null,
      };
    });
  }

  async function addGame() {
    const name = cleanText(gameName);
    if (!name) return;
    if (catalog.games.some((game) => game.name.toLowerCase() === name.toLowerCase())) {
      setNotice("That game already exists.");
      return;
    }
    const game = { id: uid(), name, createdAt: new Date().toISOString() };
    setBusy(true);
    try {
      const result = await createGame(game);
      setCatalog((current) => ({
        ...current,
        games: upsertById(current.games, result.game),
      }));
      setSelectedGameId(result.game.id);
      setGameName("");
      setGameModalOpen(false);
      setNotice(`Added ${name}.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The game could not be added.");
    } finally {
      setBusy(false);
    }
  }

  async function removeGame(game) {
    const affected = catalog.entries.filter((entry) => entry.gameId === game.id);
    if (!window.confirm(`Delete ${game.name} and its ${affected.length} catalog entries? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await deleteGame(game.id);
      setCatalog((current) => ({
        ...current,
        games: current.games.filter((item) => item.id !== game.id),
        entries: current.entries.filter((entry) => entry.gameId !== game.id),
      }));
      setSelectedGameId(ALL_GAMES);
      setDetailId("");
      setNotice(`Deleted ${game.name}.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The game could not be deleted.");
    } finally {
      setBusy(false);
    }
  }

  function openNewEntry() {
    const preferredGame = selectedGameId !== ALL_GAMES ? selectedGameId : catalog.games[0]?.id || "";
    setEditingId("");
    setForm({ ...emptyEntry(preferredGame), id: uid() });
    setEntryModalOpen(true);
    setDetailId("");
    setNotice("");
  }

  function openEditEntry(entry) {
    setEditingId(entry.id);
    setForm({
      ...entry,
      tags: [...entry.tags],
      imagePreview: imageMap[entry.id] || "",
      imageBlob: null,
    });
    setEntryModalOpen(true);
    setDetailId("");
    setNotice("");
  }

  function closeEntryModal() {
    if (form.imagePreview?.startsWith("blob:")) URL.revokeObjectURL(form.imagePreview);
    setEntryModalOpen(false);
    setEditingId("");
    setForm(emptyEntry());
    setBusy(false);
  }

  async function changeImage(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const compressed = await compressImage(file);
      setForm((current) => {
        if (current.imagePreview?.startsWith("blob:")) URL.revokeObjectURL(current.imagePreview);
        return { ...current, imagePreview: compressed.preview, imageBlob: compressed.blob };
      });
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The selected photo could not be processed.");
    } finally {
      setBusy(false);
    }
  }

  async function saveEntry() {
    const name = cleanText(form.name);
    const gameId = cleanText(form.gameId);
    if (!name || !gameId) {
      setNotice("Choose a game and enter a miniature or product name.");
      return;
    }

    const existing = editingId ? catalog.entries.find((entry) => entry.id === editingId) : null;
    const id = editingId || form.id || uid();
    const hadPhoto = Boolean(existing?.imageId);
    const willHavePhoto = Boolean(form.imagePreview);
    setBusy(true);

    try {
      const now = new Date().toISOString();
      let payload = {
        id,
        gameId,
        name,
        manufacturer: cleanText(form.manufacturer),
        productCode: cleanText(form.productCode),
        faction: cleanText(form.faction),
        quantity: normalizeQuantity(form.quantity),
        status: normalizeStatus(form.status),
        storageLocation: cleanText(form.storageLocation),
        acquisitionDate: cleanText(form.acquisitionDate),
        purchasePrice: normalizeMoney(form.purchasePrice),
        tags: normalizeTags(form.tags),
        notes: cleanText(form.notes),
        imageId: existing?.imageId || "",
        imageUrl: existing?.imageUrl || "",
        imageBytes: existing?.imageBytes || 0,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      if (form.imageBlob) {
        const photo = await setImage(
          id,
          form.imageBlob,
          storage?.photoBytes || 0,
          existing?.imageBytes || 0
        );
        payload = { ...payload, ...photo };
      } else if (hadPhoto && !willHavePhoto) {
        await deleteImage(id);
        payload = {
          ...payload,
          imageId: "",
          imageUrl: "",
          imageBytes: 0,
          updatedAt: new Date().toISOString(),
        };
      }
      const result = editingId ? await updateEntry(payload) : await createEntry(payload);
      const savedEntry = result.entry;

      setCatalog((current) => ({
        ...current,
        entries: upsertById(current.entries, savedEntry),
      }));
      setImageMap((current) => ({
        ...current,
        [id]: savedEntry.imageId ? getImage(savedEntry) : "",
      }));
      closeEntryModal();
      setNotice(`Saved ${savedEntry.quantity} × ${savedEntry.name}.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The entry could not be saved.");
      setBusy(false);
    }
  }

  async function removeEntry(entry) {
    if (!window.confirm(`Delete ${entry.quantity} × ${entry.name}?`)) return;
    setBusy(true);
    try {
      await deleteEntry(entry.id);
      setCatalog((current) => ({
        ...current,
        entries: current.entries.filter((item) => item.id !== entry.id),
      }));
      setDetailId("");
      setNotice(`Deleted ${entry.name}.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The entry could not be deleted.");
    } finally {
      setBusy(false);
    }
  }

  async function exportBackup() {
    setBusy(true);
    try {
      const backup = createBackup(catalog);
      const date = new Date().toISOString().slice(0, 10);
      downloadFile(`catalog-your-minis-backup-${date}.json`, JSON.stringify(backup, null, 2), "application/json");
      setNotice("Collection data downloaded. Photos remain safely stored in your private cloud library.");
    } catch {
      setNotice("The backup could not be created.");
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    const date = new Date().toISOString().slice(0, 10);
    downloadFile(`catalog-your-minis-${date}.csv`, catalogToCsv(catalog), "text/csv;charset=utf-8");
    setNotice("Spreadsheet export downloaded.");
  }

  async function importBackup(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!window.confirm("Replace your cloud collection data with this backup? Matching stored photos will be retained.")) return;
    setBusy(true);
    try {
      const document = JSON.parse(await file.text());
      const restored = await restoreBackup(document);
      setCatalog(restored);
      setSelectedGameId(ALL_GAMES);
      setStatusFilter(ALL_STATUSES);
      setDetailId("");
      setImageMap(
        Object.fromEntries(
          restored.entries.map((entry) => [
            entry.id,
            entry.imageId ? getImage(entry) : "",
          ])
        )
      );
      setNotice(`Restored ${restored.entries.length} catalog entries.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The backup could not be restored.");
    } finally {
      setBusy(false);
    }
  }

  if (!authReady) {
    return (
      <main className="login-shell">
        <section className="login-card">
          <p className="eyebrow">Private miniature collection</p>
          <h1>Catalog Your Minis</h1>
          <p>Opening the no-payment cloud connection…</p>
        </section>
      </main>
    );
  }

  if (!user) return <LoginScreen />;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Personal collection system</p>
          <h1>Catalog Your Minis</h1>
          <p className="intro">Record what you own, where it is, and how far it has progressed.</p>
          <p className={`cloud-status ${account ? "connected" : ""}`}>
            {ready
              ? account
                ? `Private cloud collection · ${account}`
                : "Cloud collection unavailable"
              : "Opening your private collection…"}
          </p>
        </div>
        <label className="top-search">
          <span aria-hidden="true">⌕</span>
          <span className="sr-only">Search collection</span>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search your collection" />
        </label>
        <div className="topbar-actions">
          <details className="collection-tools">
            <summary>Collection tools</summary>
            <div>
              <span>{account}</span>
              <button type="button" onClick={exportCsv}>Export CSV</button>
              <button type="button" onClick={exportBackup} disabled={busy}>Download data</button>
              <button type="button" onClick={() => importInput.current?.click()} disabled={busy}>Restore data</button>
              <button type="button" onClick={signOut} disabled={busy}>Sign out</button>
            </div>
          </details>
          <button className="button button-primary top-add-button" type="button" onClick={openNewEntry} disabled={!catalog.games.length}>
            Add miniatures <span aria-hidden="true">＋</span>
          </button>
          <input ref={importInput} className="sr-only" type="file" accept="application/json,.json" onChange={importBackup} />
        </div>
      </header>

      {notice ? (
        <div className="notice" role="status">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")}>Dismiss</button>
        </div>
      ) : null}

      <section className="stats-grid" aria-label="Collection totals">
        {statusGroups.map((status) => (
          <StatCard
            key={status.label}
            label={status.label}
            value={status.value}
            tone={status.tone}
            detail={`${summary.totalMiniatures ? Math.round((status.value / summary.totalMiniatures) * 100) : 0}% of collection`}
          />
        ))}
      </section>

      <div className="workspace">
        <aside className="sidebar panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Browse</p>
              <h2>Games</h2>
            </div>
            <button className="icon-button" type="button" onClick={() => setGameModalOpen(true)} aria-label="Add game">+</button>
          </div>

          <button
            className={`game-row ${selectedGameId === ALL_GAMES ? "active" : ""}`}
            type="button"
            onClick={() => setSelectedGameId(ALL_GAMES)}
          >
            <span>All games</span>
            <strong>{summary.totalMiniatures}</strong>
          </button>

          {catalog.games.map((game) => (
            <div className="game-item" key={game.id}>
              <button
                className={`game-row ${selectedGameId === game.id ? "active" : ""}`}
                type="button"
                onClick={() => setSelectedGameId(game.id)}
              >
                <span>{game.name}</span>
                <strong>{gameTotals[game.id] || 0}</strong>
              </button>
              <button className="game-delete" type="button" onClick={() => removeGame(game)} aria-label={`Delete ${game.name}`}>×</button>
            </div>
          ))}

          {!catalog.games.length ? <p className="empty-note">Start by adding a game system.</p> : null}

          {storage ? (
            <section className="storage-card" aria-label="Cloud photo storage estimate">
              <div>
                <span>Photo storage</span>
                <strong>{formatBytes(storage.photoBytes)}</strong>
              </div>
              <progress
                max={storage.uploadSafetyLimitBytes || storage.estimatedFreePhotoLimitBytes}
                value={storage.photoBytes}
                aria-label={`${formatBytes(storage.photoBytes)} used`}
              />
              <small>
                Uploads pause at {formatBytes(storage.uploadSafetyLimitBytes)}. No payment method is
                connected; Cloudinary also counts photo-viewing bandwidth toward its free credits.
              </small>
            </section>
          ) : null}
        </aside>

        <main className="catalog-area">
          <section className="toolbar panel">
            <label className="field search-field">
              <span>Search collection</span>
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, faction, manufacturer, tag…" />
            </label>
            <label className="field status-field">
              <span>Painting status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value={ALL_STATUSES}>All statuses</option>
                {STATUS_OPTIONS.map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
            </label>
            <button className="button button-primary" type="button" onClick={openNewEntry} disabled={!catalog.games.length}>
              Add miniatures
            </button>
          </section>

          <div className="results-heading">
            <div>
              <p className="eyebrow">Your collection</p>
              <h2>{selectedGameId === ALL_GAMES ? "Recent additions" : gamesById.get(selectedGameId)?.name}</h2>
            </div>
            <div className="results-actions">
              <span>{filteredEntries.reduce((total, entry) => total + entry.quantity, 0)} miniatures shown</span>
              <div className="view-toggle" aria-label="Collection view">
                <button className={viewMode === "grid" ? "active" : ""} type="button" onClick={() => setViewMode("grid")}>▦ <span>Grid</span></button>
                <button className={viewMode === "list" ? "active" : ""} type="button" onClick={() => setViewMode("list")}>☷ <span>List</span></button>
              </div>
            </div>
          </div>

          <section className={`entry-grid ${viewMode === "list" ? "list-view" : ""}`} aria-live="polite">
            {filteredEntries.map((entry) => (
              <button className="entry-card" type="button" key={entry.id} onClick={() => setDetailId(entry.id)}>
                <div className="entry-image">
                  {imageMap[entry.id] ? (
                    <img src={imageMap[entry.id]} alt="" loading="lazy" decoding="async" />
                  ) : (
                    <span>No photo</span>
                  )}
                  <strong>{entry.quantity}×</strong>
                </div>
                <div className="entry-body">
                  <span className="entry-game">{gamesById.get(entry.gameId)?.name || "Unknown game"}</span>
                  <h3>{entry.name}</h3>
                  <p>{[entry.manufacturer, entry.faction].filter(Boolean).join(" · ") || "No manufacturer or faction recorded"}</p>
                  <div className="chip-row">
                    <span className={`status-chip status-${entry.status.toLowerCase().replace(/\s+/g, "-")}`}>{entry.status}</span>
                    {entry.storageLocation ? <span className="chip">{entry.storageLocation}</span> : null}
                  </div>
                </div>
              </button>
            ))}
          </section>

          {!filteredEntries.length ? (
            <section className="empty-state panel">
              <h3>{catalog.entries.length ? "Nothing matches these filters" : "Your collection is ready"}</h3>
              <p>{catalog.games.length ? "Add your first miniature group or adjust the filters." : "Add a game system, then begin recording your miniatures."}</p>
              <button className="button button-primary" type="button" onClick={catalog.games.length ? openNewEntry : () => setGameModalOpen(true)}>
                {catalog.games.length ? "Add miniatures" : "Add a game"}
              </button>
            </section>
          ) : null}
        </main>

        <aside className="workbench-panel panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Next up</p>
              <h2>On the workbench</h2>
            </div>
          </div>
          <div className="workbench-list">
            {workbenchEntries.map((entry) => (
              <button type="button" key={entry.id} onClick={() => setDetailId(entry.id)}>
                <div className="workbench-image">
                  {imageMap[entry.id] ? <img src={imageMap[entry.id]} alt="" loading="lazy" /> : <span>No photo</span>}
                </div>
                <div className="workbench-copy">
                  <strong>{entry.name}</strong>
                  <span className={`status-chip status-${entry.status.toLowerCase().replace(/\s+/g, "-")}`}>{entry.status}</span>
                  <p>{entry.notes || entry.storageLocation || "Ready for your next hobby session."}</p>
                </div>
              </button>
            ))}
            {!workbenchEntries.length ? <p className="workbench-empty">Everything is painted. Excellent work!</p> : null}
          </div>
        </aside>
      </div>

      {gameModalOpen ? (
        <Modal title="Add a game system" onClose={() => setGameModalOpen(false)}>
          <div className="form-stack">
            <label className="field">
              <span>Game name</span>
              <input value={gameName} onChange={(event) => setGameName(event.target.value)} onKeyDown={(event) => event.key === "Enter" && addGame()} placeholder="Infinity" autoFocus />
            </label>
            <div className="form-actions">
              <button className="button button-quiet" type="button" onClick={() => setGameModalOpen(false)}>Cancel</button>
              <button className="button button-primary" type="button" onClick={addGame}>Add game</button>
            </div>
          </div>
        </Modal>
      ) : null}

      {entryModalOpen ? (
        <Modal title={editingId ? "Edit catalog entry" : "Add miniatures"} onClose={closeEntryModal} wide>
          <div className="entry-form">
            <label className="field">
              <span>Game *</span>
              <select value={form.gameId} onChange={(event) => updateForm("gameId", event.target.value)}>
                <option value="">Choose a game</option>
                {catalog.games.map((game) => <option key={game.id} value={game.id}>{game.name}</option>)}
              </select>
            </label>
            <label className="field field-span-2">
              <span>Miniature or product name *</span>
              <input value={form.name} onChange={(event) => updateForm("name", event.target.value)} placeholder="Nomads Action Pack" autoFocus />
            </label>
            <label className="field">
              <span>Quantity *</span>
              <input type="number" min="1" max="99999" value={form.quantity} onChange={(event) => updateForm("quantity", event.target.value)} />
            </label>
            <label className="field">
              <span>Status</span>
              <select value={form.status} onChange={(event) => updateForm("status", event.target.value)}>
                {STATUS_OPTIONS.map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Manufacturer</span>
              <input value={form.manufacturer} onChange={(event) => updateForm("manufacturer", event.target.value)} placeholder="Corvus Belli" />
            </label>
            <label className="field">
              <span>Product code</span>
              <input value={form.productCode} onChange={(event) => updateForm("productCode", event.target.value)} placeholder="281522" />
            </label>
            <label className="field">
              <span>Faction</span>
              <input value={form.faction} onChange={(event) => updateForm("faction", event.target.value)} placeholder="Nomads" />
            </label>
            <label className="field">
              <span>Storage location</span>
              <input value={form.storageLocation} onChange={(event) => updateForm("storageLocation", event.target.value)} placeholder="Display case A" />
            </label>
            <label className="field">
              <span>Acquired</span>
              <input type="date" value={form.acquisitionDate} onChange={(event) => updateForm("acquisitionDate", event.target.value)} />
            </label>
            <label className="field">
              <span>Total purchase price</span>
              <input type="number" min="0" step="0.01" value={form.purchasePrice} onChange={(event) => updateForm("purchasePrice", event.target.value)} placeholder="0.00" />
            </label>
            <label className="field field-span-2">
              <span>Tags</span>
              <input
                value={Array.isArray(form.tags) ? form.tags.join(", ") : form.tags}
                onChange={(event) => updateForm("tags", event.target.value)}
                placeholder="limited edition, tournament army"
              />
              <small>Separate tags with commas.</small>
            </label>
            <label className="field field-span-2">
              <span>Notes</span>
              <textarea rows="4" value={form.notes} onChange={(event) => updateForm("notes", event.target.value)} placeholder="Assembly, paint recipe, missing pieces, or other details." />
            </label>
            <label className="photo-field field-span-2">
              <span>Photo</span>
              <input type="file" accept="image/*" onChange={changeImage} />
              {form.imagePreview ? (
                <div className="photo-preview">
                  <img src={form.imagePreview} alt="Selected miniature preview" />
                  <button className="button button-quiet" type="button" onClick={removeSelectedPhoto}>Remove photo</button>
                </div>
              ) : null}
            </label>
          </div>
          <div className="form-actions">
            <button className="button button-quiet" type="button" onClick={closeEntryModal}>Cancel</button>
            <button className="button button-primary" type="button" onClick={saveEntry} disabled={busy}>{busy ? "Saving…" : "Save entry"}</button>
          </div>
        </Modal>
      ) : null}

      {detailEntry ? (
        <Modal title={detailEntry.name} onClose={() => setDetailId("")}>
          <div className="detail">
            <div className="detail-image">
              {imageMap[detailEntry.id] ? <img src={imageMap[detailEntry.id]} alt={detailEntry.name} /> : <span>No photo recorded</span>}
            </div>
            <div className="detail-title">
              <strong>{detailEntry.quantity} miniatures</strong>
              <span>{gamesById.get(detailEntry.gameId)?.name}</span>
            </div>
            <dl>
              <div><dt>Status</dt><dd>{detailEntry.status}</dd></div>
              <div><dt>Manufacturer</dt><dd>{detailEntry.manufacturer || "—"}</dd></div>
              <div><dt>Product code</dt><dd>{detailEntry.productCode || "—"}</dd></div>
              <div><dt>Faction</dt><dd>{detailEntry.faction || "—"}</dd></div>
              <div><dt>Storage</dt><dd>{detailEntry.storageLocation || "—"}</dd></div>
              <div><dt>Acquired</dt><dd>{detailEntry.acquisitionDate || "—"}</dd></div>
              <div><dt>Purchase price</dt><dd>{typeof detailEntry.purchasePrice === "number" ? `$${detailEntry.purchasePrice.toFixed(2)}` : "—"}</dd></div>
            </dl>
            {detailEntry.tags.length ? <div className="chip-row">{detailEntry.tags.map((tag) => <span className="chip" key={tag}>{tag}</span>)}</div> : null}
            {detailEntry.notes ? <p className="detail-notes">{detailEntry.notes}</p> : null}
            <div className="form-actions">
              <button className="button button-danger" type="button" onClick={() => removeEntry(detailEntry)}>Delete</button>
              <button className="button button-primary" type="button" onClick={() => openEditEntry(detailEntry)}>Edit</button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

export default App;
