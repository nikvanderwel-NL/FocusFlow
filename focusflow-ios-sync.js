(() => {
  const { useState, useEffect, useMemo, useRef, useCallback } = React;

  const IOS_SYNC_SETTINGS_STORAGE_KEY = "focusflow_ios_sync_settings_v1";
  const IOS_NEW_TASK_DRAFT_STORAGE_KEY = "focusflow_ios_new_task_draft_v1";
  const FIRESTORE_PROJECT_ID = "focusflow-f4a6e";
  const FIRESTORE_BRIDGE_COLLECTION = "focusflow_ios_bridges";
  const DEFAULT_PUBLIC_APP_URL = "https://nikvanderwel-nl.github.io/FocusFlow/";

  const VALID_SYNC_STATUSES = [
    "idle",
    "pending_create",
    "synced",
    "pending_update",
    "pending_complete",
    "pending_delete",
    "error"
  ];

  const DEFAULT_IOS_SYNC_SETTINGS = {
    bridgeEnabled: true,
    bridgeToken: "",
    defaultListName: "FocusFlow",
    useProjectAsList: false,
    dueTimeMode: "time", // "time" | "none"
    defaultDueTime: "09:00",
    webhookEnabled: false,
    webhookUrl: "",
    webhookSecret: "",
    appBaseUrl: ""
  };

  function readLocalJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function writeLocalJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }

  function removeLocalKey(key) {
    try {
      localStorage.removeItem(key);
    } catch {}
  }

  function generateSecureBridgeToken() {
    const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const bytes = new Uint8Array(40);
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    let token = "ffb_";
    for (let i = 0; i < bytes.length; i += 1) {
      token += alphabet[bytes[i] % alphabet.length];
    }
    return token;
  }

  function resolveAppBaseUrl(customBaseUrl = "") {
    const trimmed = typeof customBaseUrl === "string" ? customBaseUrl.trim() : "";
    if (trimmed && /^https?:\/\//i.test(trimmed)) {
      return trimmed.replace(/\?.*$/, "").replace(/#.*$/, "");
    }
    try {
      const loc = window.location;
      if (
        loc &&
        (loc.protocol === "https:" || loc.protocol === "http:") &&
        loc.hostname !== "localhost" &&
        loc.hostname !== "127.0.0.1"
      ) {
        return `${loc.origin}${loc.pathname}`;
      }
    } catch {}
    return DEFAULT_PUBLIC_APP_URL;
  }

  function buildTaskDeepLink(taskId, customBaseUrl = "") {
    const base = resolveAppBaseUrl(customBaseUrl);
    const sep = base.includes("?") ? "&" : "?";
    return `${base}${sep}task=${encodeURIComponent(String(taskId || ""))}`;
  }

  function normalizeIosSyncSettings(raw) {
    const base = raw && typeof raw === "object" ? raw : {};
    const rawTime = typeof base.defaultDueTime === "string" ? base.defaultDueTime.trim() : "";
    const validTime = /^\d{2}:\d{2}$/.test(rawTime)
      ? rawTime
      : DEFAULT_IOS_SYNC_SETTINGS.defaultDueTime;
    return {
      bridgeEnabled:
        typeof base.bridgeEnabled === "boolean"
          ? base.bridgeEnabled
          : DEFAULT_IOS_SYNC_SETTINGS.bridgeEnabled,
      bridgeToken: typeof base.bridgeToken === "string" ? base.bridgeToken.trim() : "",
      defaultListName:
        typeof base.defaultListName === "string" && base.defaultListName.trim()
          ? base.defaultListName.trim()
          : DEFAULT_IOS_SYNC_SETTINGS.defaultListName,
      useProjectAsList: Boolean(base.useProjectAsList),
      dueTimeMode: base.dueTimeMode === "none" ? "none" : "time",
      defaultDueTime: validTime,
      webhookEnabled: Boolean(base.webhookEnabled),
      webhookUrl: typeof base.webhookUrl === "string" ? base.webhookUrl.trim() : "",
      webhookSecret: typeof base.webhookSecret === "string" ? base.webhookSecret.trim() : "",
      appBaseUrl: typeof base.appBaseUrl === "string" ? base.appBaseUrl.trim() : ""
    };
  }

  function normalizeIosSyncMeta(raw) {
    if (!raw || typeof raw !== "object") {
      return {
        enabled: false,
        status: "idle",
        externalId: null,
        origin: "focusflow",
        syncVersion: 0,
        lastSyncedVersion: 0,
        queuedAt: null,
        lastSyncedAt: null,
        lastError: null,
        webhookSentVersion: 0
      };
    }
    const enabled = Boolean(raw.enabled);
    const rawStatus = typeof raw.status === "string" ? raw.status : "idle";
    const status = VALID_SYNC_STATUSES.includes(rawStatus)
      ? rawStatus
      : enabled
      ? "pending_create"
      : "idle";
    return {
      enabled,
      status: enabled ? status : "idle",
      externalId: typeof raw.externalId === "string" && raw.externalId ? raw.externalId : null,
      origin: raw.origin === "ios" ? "ios" : "focusflow",
      syncVersion: Math.max(0, Number(raw.syncVersion) || 0),
      lastSyncedVersion: Math.max(0, Number(raw.lastSyncedVersion) || 0),
      queuedAt: typeof raw.queuedAt === "string" && raw.queuedAt ? raw.queuedAt : null,
      lastSyncedAt:
        typeof raw.lastSyncedAt === "string" && raw.lastSyncedAt ? raw.lastSyncedAt : null,
      lastError: typeof raw.lastError === "string" && raw.lastError ? raw.lastError : null,
      webhookSentVersion: Math.max(0, Number(raw.webhookSentVersion) || 0)
    };
  }

  function normalizeTaskIosSync(task) {
    if (!task || typeof task !== "object") return task;
    return {
      ...task,
      iosSync: normalizeIosSyncMeta(task.iosSync)
    };
  }

  function markdownToPlainReminderNotes(mdText = "") {
    if (!mdText || typeof mdText !== "string") return "";
    const withoutImages = mdText.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt) => {
      const cleanAlt = (alt || "").trim();
      return cleanAlt && cleanAlt.toLowerCase() !== "afbeelding"
        ? `[Afbeelding: ${cleanAlt}]`
        : "[Afbeelding in FocusFlow]";
    });
    const cleanedLines = withoutImages
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) =>
        line
          .replace(/^#{1,3}\s+/, "")
          .replace(/^[-*]\s+/, "• ")
          .trimEnd()
      );
    const joined = cleanedLines.join("\n").trim();
    if (joined.length <= 1800) return joined;
    return `${joined.slice(0, 1797)}...`;
  }

  function parseAckedIdsString(rawStr) {
    if (!rawStr || typeof rawStr !== "string") return new Set();
    const parts = rawStr
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean);
    return new Set(parts);
  }

  function serializeAckedIdsSet(idSet) {
    const arr = Array.from(idSet).filter(Boolean);
    if (arr.length === 0) return "";
    return `|${arr.join("|")}|`;
  }

  function getProjectDisplayLabel(projectId) {
    if (window.FocusFlowUI && typeof window.FocusFlowUI.getProjectLabel === "function") {
      return window.FocusFlowUI.getProjectLabel(projectId || "werk");
    }
    if (projectId === "verburch") return "Verburch";
    if (projectId === "persoonlijk") return "Persoonlijk";
    return "Werk";
  }

  function buildOutboxTaskPayload(task, settings) {
    const projectLabel = getProjectDisplayLabel(task.project);
    const listName = settings.useProjectAsList
      ? projectLabel
      : settings.defaultListName || "FocusFlow";
    const hasDueDate = Boolean(task.targetDate && /^\d{4}-\d{2}-\d{2}$/.test(task.targetDate));
    const hasAlertTime = hasDueDate && settings.dueTimeMode === "time";
    const timePart = hasAlertTime ? settings.defaultDueTime || "09:00" : "09:00";
    const dueDateIso = hasDueDate ? `${task.targetDate}T${timePart}:00` : "";

    return {
      id: task.id,
      action: "create",
      title: task.title || "Naamloze taak",
      notes: markdownToPlainReminderNotes(task.notes || ""),
      project: task.project || "werk",
      projectLabel,
      listName,
      hasDueDate,
      hasAlertTime,
      dueDate: hasDueDate ? task.targetDate : "",
      dueDateIso,
      deepLink: buildTaskDeepLink(task.id, settings.appBaseUrl),
      syncVersion: task.iosSync?.syncVersion || 1,
      createdAt: task.createdAt || new Date().toISOString()
    };
  }

  function getBridgeRestGetUrl(bridgeToken) {
    if (!bridgeToken) return "";
    return `https://firestore.googleapis.com/v1/projects/${FIRESTORE_PROJECT_ID}/databases/(default)/documents/${FIRESTORE_BRIDGE_COLLECTION}/${encodeURIComponent(
      bridgeToken
    )}`;
  }

  function getBridgeRestPatchUrl(bridgeToken) {
    if (!bridgeToken) return "";
    return `${getBridgeRestGetUrl(
      bridgeToken
    )}?updateMask.fieldPaths=ackedIds&updateMask.fieldPaths=lastIosSyncAt`;
  }

  function IosDeviceIcon({ className = "h-3.5 w-3.5" }) {
    return (
      <svg
        className={className}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
        <line x1="10" y1="18.5" x2="14" y2="18.5" />
      </svg>
    );
  }

  function copyTextToClipboard(text, onDone) {
    if (!text) return;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard
        .writeText(text)
        .then(() => onDone && onDone(true))
        .catch(() => fallbackCopyText(text, onDone));
      return;
    }
    fallbackCopyText(text, onDone);
  }

  function fallbackCopyText(text, onDone) {
    try {
      const temp = document.createElement("textarea");
      temp.value = text;
      temp.setAttribute("readonly", "");
      temp.style.position = "absolute";
      temp.style.left = "-9999px";
      document.body.appendChild(temp);
      temp.select();
      document.execCommand("copy");
      document.body.removeChild(temp);
      if (onDone) onDone(true);
    } catch {
      if (onDone) onDone(false);
    }
  }

  // Stabiele Top-Level UI Componenten (zodat inputs bij typen nooit focus verliezen)
  function IosSyncMenuButton({ controller, onSelect }) {
    if (!controller) return null;
    const { pendingQueueCount, settings, openSettingsModal } = controller;
    return (
      <button
        type="button"
        onClick={() => {
          if (typeof onSelect === "function") onSelect();
          openSettingsModal();
        }}
        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        <span className="inline-flex items-center gap-2">
          <IosDeviceIcon className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
          <span>iOS Synchronisatie</span>
        </span>
        {pendingQueueCount > 0 ? (
          <span className="rounded-md bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800 dark:bg-sky-950/70 dark:text-sky-300">
            {pendingQueueCount} wachtend
          </span>
        ) : settings.bridgeToken || settings.webhookUrl ? (
          <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
            Actief
          </span>
        ) : (
          <span className="text-slate-400">Instellen</span>
        )}
      </button>
    );
  }

  function IosSyncNewTaskToggle({ controller }) {
    if (!controller) return null;
    const { newTaskSyncEnabled, handleToggleNewTaskSync } = controller;
    return (
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
        <input
          type="checkbox"
          checked={Boolean(newTaskSyncEnabled)}
          onChange={(e) => handleToggleNewTaskSync(e.target.checked)}
          className="rounded border-slate-300"
        />
        <IosDeviceIcon className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
        <span>Sync met iOS</span>
      </label>
    );
  }

  function IosSyncEditTaskToggle({ task, onChange }) {
    if (!task || typeof onChange !== "function") return null;
    const meta = normalizeIosSyncMeta(task.iosSync);
    const willRequeue = Boolean(task._forceIosRequeue);

    let statusSubtext = "Zet deze taak in iOS Herinneringen op je iPhone";
    if (meta.enabled) {
      if (willRequeue || meta.status === "pending_create") {
        statusSubtext = "Staat klaar in de wachtrij om aangemaakt te worden op je iPhone";
      } else if (meta.status === "synced") {
        statusSubtext = "Aangemaakt in iOS Herinneringen";
      } else if (meta.status === "error") {
        statusSubtext = `Laatste poging mislukt (${meta.lastError || "onbekend"}) — opslaan probeert opnieuw`;
      }
    }

    return (
      <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <IosDeviceIcon className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>Synchroniseer met iOS Herinneringen</span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {statusSubtext}
            </div>
          </div>
          <input
            type="checkbox"
            checked={Boolean(meta.enabled)}
            onChange={(e) => {
              const checked = e.target.checked;
              onChange({
                ...task,
                _forceIosRequeue: false,
                iosSync: {
                  ...meta,
                  enabled: checked
                }
              });
            }}
            className="h-4 w-4 shrink-0 rounded border-slate-300"
          />
        </div>

        {meta.enabled && meta.status === "synced" && !willRequeue && (
          <div className="mt-2 flex items-center justify-between border-t border-slate-200/70 pt-2 text-[11px] dark:border-slate-800">
            <span className="text-emerald-700 dark:text-emerald-400">
              ✓ Gesynchroniseerd met iOS
            </span>
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...task,
                  _forceIosRequeue: true
                })
              }
              className="font-medium text-sky-600 hover:underline dark:text-sky-400"
            >
              Opnieuw aanbieden aan iOS
            </button>
          </div>
        )}
      </div>
    );
  }

  function IosSyncTaskBadge({ controller, task }) {
    const meta = task?.iosSync;
    if (!meta || !meta.enabled) return null;

    if (meta.status === "error") {
      return (
        <button
          type="button"
          onClick={() => controller?.handleRetryTaskSync(task.id)}
          title={`iOS sync fout: ${meta.lastError || "Onbekend"} • Klik om opnieuw te proberen`}
          className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 font-medium text-rose-700 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300"
        >
          <IosDeviceIcon className="h-3 w-3" />
          <span>iOS • Opnieuw</span>
        </button>
      );
    }

    if (meta.status === "synced") {
      return (
        <span
          title="Aangemaakt in iOS Herinneringen"
          className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 font-medium text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
        >
          <IosDeviceIcon className="h-3 w-3" />
          <span>iOS ✓</span>
        </span>
      );
    }

    return (
      <span
        title="Staat in de wachtrij voor je iPhone Shortcut"
        className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
      >
        <IosDeviceIcon className="h-3 w-3" />
        <span>iOS • Wachtrij</span>
      </span>
    );
  }

  function IosSyncSettingsModal({ controller, accent }) {
    if (!controller || !controller.settingsModalOpen) return null;

    const {
      settingsDraft,
      setSettingsDraft,
      settingsTab,
      setSettingsTab,
      pendingQueueCount,
      lastIosSyncAt,
      bridgeTestState,
      webhookTestState,
      copiedField,
      handleCopyHelper,
      handleTestBridgeConnection,
      handleTestWebhook,
      handleRegenerateToken,
      handleSaveSettings,
      closeSettingsModalWithoutSave
    } = controller;

    const token = (settingsDraft.bridgeToken || "").trim();
    const getUrl = getBridgeRestGetUrl(token);
    const patchUrl = getBridgeRestPatchUrl(token);
    const firestoreRulesSnippet = `match /${FIRESTORE_BRIDGE_COLLECTION}/{bridgeToken} {\n  allow get, create, update: if bridgeToken.size() >= 32;\n  allow list, delete: if false;\n}`;
    const patchBodyExample = `{\n  "fields": {\n    "ackedIds": { "stringValue": "[BestaandeAcks]|[VerwerkteTaakIds]|" },\n    "lastIosSyncAt": { "stringValue": "[Huidige datum (ISO 8601)]" }\n  }\n}`;

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="iOS Synchronisatie instellingen"
        onClick={closeSettingsModalWithoutSave}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      >
        <form
          onClick={(e) => e.stopPropagation()}
          onSubmit={handleSaveSettings}
          className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-2">
                <IosDeviceIcon className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <h3 className="text-base font-bold">iOS Herinneringen Synchronisatie</h3>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {pendingQueueCount} {pendingQueueCount === 1 ? "taak" : "taken"} in wachtrij
                {lastIosSyncAt
                  ? ` • Laatste iPhone-check: ${new Date(lastIosSyncAt).toLocaleString("nl-NL")}`
                  : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={closeSettingsModalWithoutSave}
              title="Sluiten zonder opslaan (Esc)"
              className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              ✕
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 border-b border-slate-100 px-6 py-2.5 dark:border-slate-800">
            <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 text-xs font-medium dark:bg-slate-800">
              {[
                { id: "setup", label: "1. Instellingen & Wachtrij" },
                { id: "shortcut", label: "2. iOS Shortcut Stappenplan" },
                { id: "advanced", label: "3. Optionele Webhook" }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSettingsTab(tab.id)}
                  className={`rounded-lg px-3 py-1.5 transition ${
                    settingsTab === tab.id
                      ? accent?.activeTab ||
                        "bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4 text-xs">
            {settingsTab === "setup" && (
              <>
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-100">
                      Cloud Sync-Wachtrij (Firestore Brug)
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Bewaart geselecteerde taken veilig in een lichte wachtrij (ook als je iPhone uit staat)
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(settingsDraft.bridgeEnabled)}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, bridgeEnabled: e.target.checked })
                    }
                    className="h-4 w-4 rounded border-slate-300"
                  />
                </div>

                {settingsDraft.bridgeEnabled && (
                  <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="font-semibold text-slate-700 dark:text-slate-200">
                        Geheime Sync-sleutel (alleen voor jouw iPhone Shortcut)
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopyHelper("token", token)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          {copiedField === "token" ? "✓ Gekopieerd" : "Kopieer sleutel"}
                        </button>
                        <button
                          type="button"
                          onClick={handleRegenerateToken}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          Nieuwe sleutel
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      readOnly
                      value={token}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleTestBridgeConnection}
                        disabled={bridgeTestState.status === "testing"}
                        className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-1.5 font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-60 dark:border-sky-900 dark:bg-sky-950/60 dark:text-sky-300"
                      >
                        {bridgeTestState.status === "testing"
                          ? "Verbinding testen..."
                          : "Test Sync-brug verbinding"}
                      </button>
                      {bridgeTestState.message && (
                        <span
                          className={`font-medium ${
                            bridgeTestState.status === "ok"
                              ? "text-emerald-600 dark:text-emerald-400"
                              : bridgeTestState.status === "rules_needed"
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {bridgeTestState.message}
                        </span>
                      )}
                    </div>

                    {bridgeTestState.status === "rules_needed" && (
                      <div className="mt-2 space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-900/60 dark:bg-amber-950/30">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-amber-900 dark:text-amber-200">
                            Eenmalig toevoegen aan je Firebase Firestore Rules:
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyHelper("rules", firestoreRulesSnippet)}
                            className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200"
                          >
                            {copiedField === "rules" ? "✓ Gekopieerd" : "Kopieer Rules"}
                          </button>
                        </div>
                        <pre className="overflow-x-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-slate-100">
                          {firestoreRulesSnippet}
                        </pre>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">
                      Standaard lijst in iOS Herinneringen
                    </label>
                    <input
                      type="text"
                      value={settingsDraft.defaultListName}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, defaultListName: e.target.value })
                      }
                      placeholder="FocusFlow"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">
                      Meldingstijd bij geplande datum
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={settingsDraft.dueTimeMode}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, dueTimeMode: e.target.value })
                        }
                        className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="time">Vaste tijd</option>
                        <option value="none">Alleen dag</option>
                      </select>
                      {settingsDraft.dueTimeMode === "time" && (
                        <input
                          type="time"
                          value={settingsDraft.defaultDueTime}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              defaultDueTime: e.target.value
                            })
                          }
                          className="w-28 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                        />
                      )}
                    </div>
                  </div>
                </div>

                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      Projectnaam gebruiken als iOS-lijstnaam
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Stuurt &quot;Werk&quot;, &quot;Verburch&quot; of &quot;Persoonlijk&quot; mee i.p.v. één vaste lijstnaam
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(settingsDraft.useProjectAsList)}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        useProjectAsList: e.target.checked
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300"
                  />
                </label>
              </>
            )}

            {settingsTab === "shortcut" && (
              <div className="space-y-3.5">
                <div className="rounded-xl border border-sky-200/80 bg-sky-50/60 p-3.5 text-slate-700 dark:border-sky-900/50 dark:bg-sky-950/20 dark:text-slate-200">
                  <div className="font-semibold text-sky-900 dark:text-sky-300">
                    Zo werkt de iPhone Opdracht (Shortcut) — zuinig voor je batterij
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    Maak op je iPhone in de app <strong>Opdrachten</strong> één opdracht aan (bijv.{" "}
                    <em>FocusFlow Sync</em>). Koppel die onder het tabblad{" "}
                    <strong>Automatisering</strong> aan{" "}
                    <em>&quot;Wanneer Herinneringen wordt geopend&quot;</em> (zet op{" "}
                    <strong>Voer direct uit</strong>) en eventueel 2 vaste tijdstippen per dag. Als
                    de wachtrij leeg is, stopt de opdracht binnen 0,15 seconde.
                  </p>
                </div>

                <div className="space-y-2 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      Stap 1 — URL voor ophalen wachtrij (GET)
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyHelper("getUrl", getUrl)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      {copiedField === "getUrl" ? "✓ Gekopieerd" : "Kopieer GET URL"}
                    </button>
                  </div>
                  <input
                    type="text"
                    readOnly
                    value={getUrl}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>

                <div className="space-y-2 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                  <div className="font-semibold text-slate-800 dark:text-slate-100">
                    Stap 2 — Acties in je Apple Opdracht
                  </div>
                  <ol className="list-decimal space-y-1.5 pl-4 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    <li>
                      <strong>Haal inhoud van URL op</strong> (Methode: <code>GET</code>) met
                      bovenstaande GET URL.
                    </li>
                    <li>
                      <strong>Haal woordenboekwaarde op</strong> voor sleutel{" "}
                      <code>fields.outboxJson.stringValue</code> (noem variabele{" "}
                      <code>OutboxTekst</code>) én voor <code>fields.ackedIds.stringValue</code>{" "}
                      (noem variabele <code>BestaandeAcks</code>).
                    </li>
                    <li>
                      <strong>Als</strong> <code>OutboxTekst</code> <em>niet gelijk is aan</em>{" "}
                      <code>[]</code>: gebruik <strong>Haal woordenboek op uit invoer</strong> op{" "}
                      <code>OutboxTekst</code> en daarna <strong>Herhaal met elk onderdeel</strong>:
                      <ul className="mt-1 list-disc space-y-0.5 pl-4">
                        <li>
                          Haal uit <em>Herhaalonderdeel</em> de sleutels <code>id</code>,{" "}
                          <code>title</code>, <code>notes</code>, <code>hasDueDate</code>,{" "}
                          <code>dueDateIso</code> en <code>deepLink</code>.
                        </li>
                        <li>
                          <strong>Als</strong> <code>BestaandeAcks</code> <em>bevat niet</em>{" "}
                          <code>|[id]|</code>: gebruik <strong>Voeg nieuwe herinnering toe</strong>{" "}
                          met Titel = <code>title</code>, Lijst ={" "}
                          <em>{settingsDraft.defaultListName || "FocusFlow"}</em>, Notities ={" "}
                          <code>notes</code>, URL = <code>deepLink</code> (en Vervaldatum ={" "}
                          <code>dueDateIso</code> als <code>hasDueDate</code> waar is), en geef{" "}
                          <code>id</code> door als resultaat van het Als-blok.
                        </li>
                      </ul>
                    </li>
                    <li>
                      <strong>Combineer tekst</strong> van <em>Herhaalresultaten</em> met
                      scheidingsteken <code>|</code>. Als dit niet leeg is, stuur onderstaande{" "}
                      <code>PATCH</code> om de taken in FocusFlow op <strong>iOS ✓</strong> te
                      zetten:
                    </li>
                  </ol>
                </div>

                <div className="space-y-2 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      Stap 3 — Bevestigings-URL terug naar FocusFlow (PATCH)
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyHelper("patchUrl", patchUrl)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      {copiedField === "patchUrl" ? "✓ Gekopieerd" : "Kopieer PATCH URL"}
                    </button>
                  </div>
                  <input
                    type="text"
                    readOnly
                    value={patchUrl}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                  />
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] font-medium text-slate-500">
                      JSON-tekstbody bij PATCH (Aanvraagtekst → Bestand/Tekst met Content-Type
                      application/json):
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyHelper("patchBody", patchBodyExample)}
                      className="rounded-lg border border-slate-200 px-2 py-0.5 text-[11px] font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      {copiedField === "patchBody" ? "✓ Gekopieerd" : "Kopieer JSON"}
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-slate-100">
                    {patchBodyExample}
                  </pre>
                </div>
              </div>
            )}

            {settingsTab === "advanced" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-100">
                      Extra Uitgaande Webhook (optioneel)
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Voor directe push-triggers via bijv. Pushcut, Make.com of n8n bij het aanmaken
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(settingsDraft.webhookEnabled)}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, webhookEnabled: e.target.checked })
                    }
                    className="h-4 w-4 rounded border-slate-300"
                  />
                </div>

                {settingsDraft.webhookEnabled && (
                  <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                    <div>
                      <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">
                        Webhook URL (POST)
                      </label>
                      <input
                        type="url"
                        value={settingsDraft.webhookUrl}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, webhookUrl: e.target.value })
                        }
                        placeholder="https://api.pushcut.io/... of https://hook.eu1.make.com/..."
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">
                        Optioneel geheim token (X-FocusFlow-Secret header)
                      </label>
                      <input
                        type="text"
                        value={settingsDraft.webhookSecret}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, webhookSecret: e.target.value })
                        }
                        placeholder="Optioneel..."
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={handleTestWebhook}
                        disabled={webhookTestState.status === "testing"}
                        className="rounded-xl border border-slate-200 px-3.5 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        {webhookTestState.status === "testing" ? "Versturen..." : "Test Webhook"}
                      </button>
                      {webhookTestState.message && (
                        <span
                          className={`font-medium ${
                            webhookTestState.status === "ok"
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {webhookTestState.message}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <div>
                  <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">
                    FocusFlow Web-URL voor terugkoppeling in iOS Herinneringen (optioneel)
                  </label>
                  <input
                    type="url"
                    value={settingsDraft.appBaseUrl}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, appBaseUrl: e.target.value })
                    }
                    placeholder={resolveAppBaseUrl("")}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                  <p className="mt-1 text-[11px] text-slate-400">
                    Wordt ingevuld in het URL-veld van je iOS-herinnering zodat je met één tik
                    vanuit Apple Herinneringen de taak in FocusFlow opent.
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-100 px-6 py-3.5 dark:border-slate-800">
            <button
              type="button"
              onClick={closeSettingsModalWithoutSave}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Annuleren
            </button>
            <button
              type="submit"
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                accent?.primaryBtn || "bg-indigo-600 text-white"
              }`}
            >
              Opslaan
            </button>
          </div>
        </form>
      </div>
    );
  }

  function useIosSyncController({
    tasks,
    setTasks,
    tasksRef,
    saveTasksToCloud,
    fbReady,
    user,
    showToast,
    setEditingTask
  }) {
    const [settings, setSettings] = useState(() =>
      normalizeIosSyncSettings(readLocalJson(IOS_SYNC_SETTINGS_STORAGE_KEY, null))
    );
    const [settingsModalOpen, setSettingsModalOpen] = useState(false);
    const [settingsDraft, setSettingsDraft] = useState(() => settings);
    const [settingsTab, setSettingsTab] = useState("setup");
    const [bridgeLoaded, setBridgeLoaded] = useState(false);
    const [bridgeTestState, setBridgeTestState] = useState({
      status: "idle",
      message: ""
    });
    const [webhookTestState, setWebhookTestState] = useState({
      status: "idle",
      message: ""
    });
    const [copiedField, setCopiedField] = useState("");
    const [lastIosSyncAt, setLastIosSyncAt] = useState(null);

    const [newTaskSyncEnabled, setNewTaskSyncEnabled] = useState(false);
    const [newTaskSyncTouched, setNewTaskSyncTouched] = useState(false);

    const settingsRef = useRef(settings);
    useEffect(() => {
      settingsRef.current = settings;
      writeLocalJson(IOS_SYNC_SETTINGS_STORAGE_KEY, settings);
    }, [settings]);

    const callbacksRef = useRef({ saveTasksToCloud, showToast, setEditingTask });
    callbacksRef.current = { saveTasksToCloud, showToast, setEditingTask };

    const remoteBridgeStateRef = useRef({
      loaded: false,
      outboxJson: null,
      ackedIds: ""
    });
    const inFlightWebhookIdsRef = useRef(new Set());
    const loadedCloudSettingsUidRef = useRef(null);
    const deepLinkHandledRef = useRef(false);

    // 1. Deeplink vanuit Apple Herinneringen (?task=t-...) openen in FocusFlow
    useEffect(() => {
      if (deepLinkHandledRef.current) return;
      if (!Array.isArray(tasks) || tasks.length === 0) return;
      try {
        const params = new URLSearchParams(window.location.search || "");
        const targetTaskId = params.get("task");
        if (!targetTaskId) {
          deepLinkHandledRef.current = true;
          return;
        }
        const match = tasks.find((t) => t.id === targetTaskId);
        if (match && typeof callbacksRef.current.setEditingTask === "function") {
          deepLinkHandledRef.current = true;
          callbacksRef.current.setEditingTask(JSON.parse(JSON.stringify(match)));
          params.delete("task");
          const nextQuery = params.toString();
          const cleanUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ""}${
            window.location.hash || ""
          }`;
          window.history.replaceState({}, "", cleanUrl);
        }
      } catch {}
    }, [tasks]);

    // 2. Haal opgeslagen iosSyncSettings eenmalig op uit focusflow_users/{uid} bij inloggen
    useEffect(() => {
      if (!fbReady || !window.FocusFlowFirebase || !user) return;
      if (loadedCloudSettingsUidRef.current === user.uid) return;
      const { db, doc, getDoc, setDoc } = window.FocusFlowFirebase;
      if (typeof getDoc !== "function") return;

      loadedCloudSettingsUidRef.current = user.uid;
      const userDocRef = doc(db, "focusflow_users", user.uid);

      getDoc(userDocRef)
        .then((snap) => {
          if (snap && snap.exists()) {
            const data = snap.data();
            if (data && data.iosSyncSettings && typeof data.iosSyncSettings === "object") {
              const cloudNormalized = normalizeIosSyncSettings(data.iosSyncSettings);
              setSettings((prev) => {
                const merged = normalizeIosSyncSettings({
                  ...prev,
                  ...cloudNormalized,
                  bridgeToken: cloudNormalized.bridgeToken || prev.bridgeToken
                });
                writeLocalJson(IOS_SYNC_SETTINGS_STORAGE_KEY, merged);
                return merged;
              });
              return;
            }
          }
          if (settingsRef.current.bridgeToken || settingsRef.current.webhookUrl) {
            setDoc(userDocRef, { iosSyncSettings: settingsRef.current }, { merge: true }).catch(
              () => {}
            );
          }
        })
        .catch(() => {});
    }, [fbReady, user]);

    // Helper om taken veilig bij te werken op basis van bevestigde iPhone-ID's
    const applyAckedTaskIds = useCallback(
      (ackedSet) => {
        if (!ackedSet || ackedSet.size === 0) return false;
        const currentTasks = tasksRef.current || [];
        const hasMatchingPending = currentTasks.some(
          (t) => ackedSet.has(t.id) && t.iosSync?.enabled && t.iosSync?.status !== "synced"
        );
        if (!hasMatchingPending) return false;

        const nowIso = new Date().toISOString();
        const nextTasks = currentTasks.map((t) => {
          if (!ackedSet.has(t.id) || !t.iosSync?.enabled) return t;
          const meta = normalizeIosSyncMeta(t.iosSync);
          if (meta.status === "synced") return t;
          return {
            ...t,
            iosSync: {
              ...meta,
              status: "synced",
              lastSyncedVersion: Math.max(meta.syncVersion || 1, meta.lastSyncedVersion || 0),
              lastSyncedAt: nowIso,
              lastError: null
            }
          };
        });

        tasksRef.current = nextTasks;
        writeLocalJson("focusflow_tasks_v3", nextTasks);
        setTasks(nextTasks);
        if (typeof callbacksRef.current.saveTasksToCloud === "function") {
          callbacksRef.current.saveTasksToCloud(nextTasks);
        }
        return true;
      },
      [tasksRef, setTasks]
    );

    // 3. Luister realtime naar het Firestore Sync-brug document (focusflow_ios_bridges/{bridgeToken})
    useEffect(() => {
      remoteBridgeStateRef.current = { loaded: false, outboxJson: null, ackedIds: "" };
      setBridgeLoaded(false);
      if (!fbReady || !window.FocusFlowFirebase || !user) return;
      if (!settings.bridgeEnabled || !settings.bridgeToken) return;

      const { db, doc, onSnapshot } = window.FocusFlowFirebase;
      const bridgeRef = doc(db, FIRESTORE_BRIDGE_COLLECTION, settings.bridgeToken);

      const unsub = onSnapshot(
        bridgeRef,
        (snap) => {
          if (!snap.exists()) {
            remoteBridgeStateRef.current = {
              loaded: true,
              outboxJson: null,
              ackedIds: ""
            };
            setBridgeLoaded(true);
            return;
          }
          const data = snap.data() || {};
          const remoteOutbox = typeof data.outboxJson === "string" ? data.outboxJson : "[]";
          const remoteAckedStr = typeof data.ackedIds === "string" ? data.ackedIds : "";
          if (typeof data.lastIosSyncAt === "string" && data.lastIosSyncAt) {
            setLastIosSyncAt(data.lastIosSyncAt);
          }

          remoteBridgeStateRef.current = {
            loaded: true,
            outboxJson: remoteOutbox,
            ackedIds: remoteAckedStr
          };

          const ackedSet = parseAckedIdsString(remoteAckedStr);
          if (ackedSet.size > 0) {
            applyAckedTaskIds(ackedSet);
          }
          setBridgeLoaded(true);
        },
        (err) => {
          console.warn("iOS Sync-brug luisteren mislukt:", err?.message || err);
        }
      );

      return () => unsub();
    }, [fbReady, user, settings.bridgeEnabled, settings.bridgeToken, applyAckedTaskIds]);

    // 4. Synchroniseer de lokale wachtrij (pending_create) naar de Firestore Sync-brug nadat de brug geladen is
    useEffect(() => {
      if (!bridgeLoaded) return;
      if (!fbReady || !window.FocusFlowFirebase || !user) return;
      if (!settings.bridgeEnabled || !settings.bridgeToken) return;

      const { db, doc, setDoc } = window.FocusFlowFirebase;
      const bridgeRef = doc(db, FIRESTORE_BRIDGE_COLLECTION, settings.bridgeToken);

      const remoteAckedSet = parseAckedIdsString(remoteBridgeStateRef.current.ackedIds);

      // Verwerk altijd eerst eventuele openstaande acks voordat we de outbox herschrijven
      const needsLocalAck = tasks.some(
        (t) =>
          remoteAckedSet.has(t.id) &&
          t.iosSync?.enabled &&
          t.iosSync?.status === "pending_create"
      );
      if (needsLocalAck) {
        applyAckedTaskIds(remoteAckedSet);
        return;
      }

      const pendingPayloads = tasks
        .filter((t) => t.iosSync?.enabled && t.iosSync?.status === "pending_create")
        .map((t) => buildOutboxTaskPayload(t, settings));

      const nextOutboxJson = JSON.stringify(pendingPayloads);
      const pendingIdSet = new Set(pendingPayloads.map((p) => p.id));

      const remainingAcked = new Set(
        Array.from(remoteAckedSet).filter((id) => pendingIdSet.has(id))
      );
      const nextAckedStr = serializeAckedIdsSet(remainingAcked);

      const currentRemote = remoteBridgeStateRef.current;
      if (
        currentRemote.loaded &&
        currentRemote.outboxJson === nextOutboxJson &&
        currentRemote.ackedIds === nextAckedStr
      ) {
        return;
      }

      remoteBridgeStateRef.current = {
        loaded: true,
        outboxJson: nextOutboxJson,
        ackedIds: nextAckedStr
      };

      setDoc(
        bridgeRef,
        {
          outboxJson: nextOutboxJson,
          ackedIds: nextAckedStr,
          pendingCount: pendingPayloads.length,
          updatedAt: new Date().toISOString()
        },
        { merge: true }
      ).catch((err) => {
        console.warn("Kon iOS Sync-wachtrij niet bijwerken:", err?.message || err);
      });
    }, [bridgeLoaded, fbReady, user, tasks, settings, applyAckedTaskIds]);

    // 5. Optionele directe uitgaande Webhook (bijv. Pushcut / Make / n8n)
    useEffect(() => {
      if (!settings.webhookEnabled || !settings.webhookUrl) return;

      const candidates = tasks.filter((t) => {
        const meta = t.iosSync;
        if (!meta || !meta.enabled || meta.status !== "pending_create") return false;
        const syncVer = Math.max(1, Number(meta.syncVersion) || 1);
        const sentVer = Number(meta.webhookSentVersion) || 0;
        return sentVer < syncVer && !inFlightWebhookIdsRef.current.has(t.id);
      });

      if (candidates.length === 0) return;

      candidates.forEach(async (task) => {
        const syncVer = Math.max(1, Number(task.iosSync?.syncVersion) || 1);
        inFlightWebhookIdsRef.current.add(task.id);

        const payload = {
          event: "task.create",
          sentAt: new Date().toISOString(),
          source: "focusflow",
          secret: settings.webhookSecret || undefined,
          task: buildOutboxTaskPayload(task, settings)
        };

        try {
          const headers = { "Content-Type": "application/json" };
          if (settings.webhookSecret) {
            headers["X-FocusFlow-Secret"] = settings.webhookSecret;
          }
          const res = await fetch(settings.webhookUrl, {
            method: "POST",
            headers,
            body: JSON.stringify(payload)
          });
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }

          const nowIso = new Date().toISOString();
          const currentTasks = tasksRef.current || [];
          const nextTasks = currentTasks.map((t) => {
            if (t.id !== task.id) return t;
            const meta = normalizeIosSyncMeta(t.iosSync);
            const nextStatus = settings.bridgeEnabled ? meta.status : "synced";
            return {
              ...t,
              iosSync: {
                ...meta,
                status: nextStatus,
                webhookSentVersion: syncVer,
                lastSyncedVersion: nextStatus === "synced" ? syncVer : meta.lastSyncedVersion,
                lastSyncedAt: nextStatus === "synced" ? nowIso : meta.lastSyncedAt,
                lastError: null
              }
            };
          });
          tasksRef.current = nextTasks;
          writeLocalJson("focusflow_tasks_v3", nextTasks);
          setTasks(nextTasks);
          if (typeof callbacksRef.current.saveTasksToCloud === "function") {
            callbacksRef.current.saveTasksToCloud(nextTasks);
          }
        } catch (err) {
          if (!settings.bridgeEnabled) {
            const currentTasks = tasksRef.current || [];
            const nextTasks = currentTasks.map((t) => {
              if (t.id !== task.id) return t;
              const meta = normalizeIosSyncMeta(t.iosSync);
              return {
                ...t,
                iosSync: {
                  ...meta,
                  status: "error",
                  webhookSentVersion: syncVer,
                  lastError: err?.message || "Webhook verzenden mislukt"
                }
              };
            });
            tasksRef.current = nextTasks;
            writeLocalJson("focusflow_tasks_v3", nextTasks);
            setTasks(nextTasks);
            if (typeof callbacksRef.current.saveTasksToCloud === "function") {
              callbacksRef.current.saveTasksToCloud(nextTasks);
            }
          }
        } finally {
          inFlightWebhookIdsRef.current.delete(task.id);
        }
      });
    }, [tasks, settings, tasksRef, setTasks]);

    const closeSettingsModalWithoutSave = useCallback(() => {
      setSettingsModalOpen(false);
      setBridgeTestState({ status: "idle", message: "" });
      setWebhookTestState({ status: "idle", message: "" });
      setCopiedField("");
    }, []);

    useEffect(() => {
      if (!settingsModalOpen) return;
      function handleKeyDown(e) {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        closeSettingsModalWithoutSave();
      }
      window.addEventListener("keydown", handleKeyDown, true);
      return () => window.removeEventListener("keydown", handleKeyDown, true);
    }, [settingsModalOpen, closeSettingsModalWithoutSave]);

    const openSettingsModal = useCallback(() => {
      const current = settingsRef.current;
      const draftWithToken = {
        ...current,
        bridgeToken: current.bridgeToken || generateSecureBridgeToken()
      };
      setSettingsDraft(draftWithToken);
      setBridgeTestState({ status: "idle", message: "" });
      setWebhookTestState({ status: "idle", message: "" });
      setCopiedField("");
      setSettingsModalOpen(true);
    }, []);

    const handleRegenerateToken = useCallback(() => {
      setSettingsDraft((prev) => ({
        ...prev,
        bridgeToken: generateSecureBridgeToken()
      }));
      setBridgeTestState({ status: "idle", message: "" });
    }, []);

    const handleSaveSettings = useCallback(
      (e) => {
        if (e && e.preventDefault) e.preventDefault();
        const normalized = normalizeIosSyncSettings({
          ...settingsDraft,
          bridgeToken:
            settingsDraft.bridgeEnabled && !settingsDraft.bridgeToken
              ? generateSecureBridgeToken()
              : settingsDraft.bridgeToken
        });
        settingsRef.current = normalized;
        setSettings(normalized);
        writeLocalJson(IOS_SYNC_SETTINGS_STORAGE_KEY, normalized);

        if (fbReady && window.FocusFlowFirebase && user) {
          const { db, doc, setDoc } = window.FocusFlowFirebase;
          const userDocRef = doc(db, "focusflow_users", user.uid);
          setDoc(userDocRef, { iosSyncSettings: normalized }, { merge: true }).catch(() => {});
        }

        setSettingsModalOpen(false);
        if (typeof callbacksRef.current.showToast === "function") {
          callbacksRef.current.showToast("iOS-synchronisatie instellingen opgeslagen");
        }
      },
      [settingsDraft, fbReady, user]
    );

    const handleToggleNewTaskSync = useCallback((checked) => {
      setNewTaskSyncEnabled(Boolean(checked));
      setNewTaskSyncTouched(true);
    }, []);

    const onOpenNewTask = useCallback((hasMainRestoredDraft) => {
      const savedDraft = readLocalJson(IOS_NEW_TASK_DRAFT_STORAGE_KEY, null);
      if (hasMainRestoredDraft && savedDraft && typeof savedDraft === "object") {
        setNewTaskSyncEnabled(Boolean(savedDraft.enabled));
        setNewTaskSyncTouched(Boolean(savedDraft.touched));
      } else if (savedDraft && savedDraft.onlyIosTouched) {
        setNewTaskSyncEnabled(Boolean(savedDraft.enabled));
        setNewTaskSyncTouched(true);
      } else {
        setNewTaskSyncEnabled(false);
        setNewTaskSyncTouched(false);
      }
    }, []);

    const onResetNewTask = useCallback(() => {
      removeLocalKey(IOS_NEW_TASK_DRAFT_STORAGE_KEY);
      setNewTaskSyncEnabled(false);
      setNewTaskSyncTouched(false);
    }, []);

    const onCloseNewTaskWithoutSave = useCallback(
      (hasMainDraftSaved) => {
        if (hasMainDraftSaved || (newTaskSyncTouched && newTaskSyncEnabled)) {
          writeLocalJson(IOS_NEW_TASK_DRAFT_STORAGE_KEY, {
            enabled: newTaskSyncEnabled,
            touched: newTaskSyncTouched,
            onlyIosTouched: !hasMainDraftSaved && newTaskSyncEnabled
          });
        } else {
          removeLocalKey(IOS_NEW_TASK_DRAFT_STORAGE_KEY);
        }
      },
      [newTaskSyncEnabled, newTaskSyncTouched]
    );

    const ensureBridgeTokenInitialized = useCallback(() => {
      if (settingsRef.current.bridgeEnabled && !settingsRef.current.bridgeToken) {
        const autoSettings = normalizeIosSyncSettings({
          ...settingsRef.current,
          bridgeToken: generateSecureBridgeToken()
        });
        settingsRef.current = autoSettings;
        setSettings(autoSettings);
        writeLocalJson(IOS_SYNC_SETTINGS_STORAGE_KEY, autoSettings);
        if (fbReady && window.FocusFlowFirebase && user) {
          const { db, doc, setDoc } = window.FocusFlowFirebase;
          setDoc(
            doc(db, "focusflow_users", user.uid),
            { iosSyncSettings: autoSettings },
            { merge: true }
          ).catch(() => {});
        }
      }
    }, [fbReady, user]);

    const decorateCreatedTask = useCallback(
      (createdTask) => {
        removeLocalKey(IOS_NEW_TASK_DRAFT_STORAGE_KEY);
        const shouldSync = Boolean(newTaskSyncEnabled);
        setNewTaskSyncTouched(false);
        setNewTaskSyncEnabled(false);

        if (!shouldSync) {
          return {
            ...createdTask,
            iosSync: normalizeIosSyncMeta(null)
          };
        }

        ensureBridgeTokenInitialized();
        const nowIso = new Date().toISOString();
        return {
          ...createdTask,
          iosSync: {
            enabled: true,
            status: "pending_create",
            externalId: null,
            origin: "focusflow",
            syncVersion: 1,
            lastSyncedVersion: 0,
            queuedAt: nowIso,
            lastSyncedAt: null,
            lastError: null,
            webhookSentVersion: 0
          }
        };
      },
      [newTaskSyncEnabled, ensureBridgeTokenInitialized]
    );

    const decorateEditedTask = useCallback(
      (prevTask, editedTaskData, draftTaskState) => {
        const prevMeta = normalizeIosSyncMeta(prevTask?.iosSync);
        const draftMeta = normalizeIosSyncMeta(draftTaskState?.iosSync);
        const nowIso = new Date().toISOString();

        if (!draftMeta.enabled) {
          return {
            ...editedTaskData,
            iosSync: {
              ...prevMeta,
              enabled: false,
              status: "idle",
              lastError: null
            }
          };
        }

        ensureBridgeTokenInitialized();

        const forceRequeue = Boolean(draftTaskState?._forceIosRequeue);
        const wasNeverSynced = !prevMeta.lastSyncedAt && prevMeta.status !== "synced";

        if (forceRequeue || !prevMeta.enabled || wasNeverSynced || prevMeta.status === "error") {
          const nextVersion = (prevMeta.syncVersion || 0) + 1;
          return {
            ...editedTaskData,
            iosSync: {
              ...prevMeta,
              enabled: true,
              status:
                wasNeverSynced || forceRequeue || prevMeta.status === "error"
                  ? "pending_create"
                  : "synced",
              origin: prevMeta.origin || "focusflow",
              syncVersion: nextVersion,
              queuedAt: nowIso,
              lastError: null
            }
          };
        }

        if (prevMeta.status === "pending_create") {
          return {
            ...editedTaskData,
            iosSync: {
              ...prevMeta,
              enabled: true,
              status: "pending_create",
              syncVersion: (prevMeta.syncVersion || 1) + 1,
              lastError: null
            }
          };
        }

        return {
          ...editedTaskData,
          iosSync: {
            ...prevMeta,
            enabled: true
          }
        };
      },
      [ensureBridgeTokenInitialized]
    );

    const handleRetryTaskSync = useCallback(
      (taskId) => {
        const currentTasks = tasksRef.current || [];
        const nowIso = new Date().toISOString();
        const nextTasks = currentTasks.map((t) => {
          if (t.id !== taskId) return t;
          const meta = normalizeIosSyncMeta(t.iosSync);
          return {
            ...t,
            iosSync: {
              ...meta,
              enabled: true,
              status: "pending_create",
              syncVersion: (meta.syncVersion || 0) + 1,
              queuedAt: nowIso,
              lastError: null
            }
          };
        });
        tasksRef.current = nextTasks;
        writeLocalJson("focusflow_tasks_v3", nextTasks);
        setTasks(nextTasks);
        if (typeof callbacksRef.current.saveTasksToCloud === "function") {
          callbacksRef.current.saveTasksToCloud(nextTasks);
        }
        if (typeof callbacksRef.current.showToast === "function") {
          callbacksRef.current.showToast("Taak opnieuw in iOS-wachtrij geplaatst");
        }
      },
      [tasksRef, setTasks]
    );

    const pendingQueueCount = useMemo(
      () => tasks.filter((t) => t.iosSync?.enabled && t.iosSync?.status === "pending_create").length,
      [tasks]
    );

    const handleCopyHelper = useCallback((fieldKey, value) => {
      copyTextToClipboard(value, (ok) => {
        if (ok) {
          setCopiedField(fieldKey);
          setTimeout(() => {
            setCopiedField((curr) => (curr === fieldKey ? "" : curr));
          }, 2200);
        }
      });
    }, []);

    const handleTestBridgeConnection = useCallback(async () => {
      const token = (settingsDraft.bridgeToken || "").trim();
      if (!token || token.length < 24) {
        setBridgeTestState({
          status: "error",
          message: "Genereer eerst een geldige Sync-sleutel."
        });
        return;
      }
      if (!fbReady || !window.FocusFlowFirebase || !user) {
        setBridgeTestState({
          status: "error",
          message: "Wacht op verbinding met Firebase / log eerst in."
        });
        return;
      }

      setBridgeTestState({ status: "testing", message: "Sync-brug testen..." });
      try {
        const { db, doc, setDoc } = window.FocusFlowFirebase;
        const bridgeRef = doc(db, FIRESTORE_BRIDGE_COLLECTION, token);
        const pendingPayloads = (tasksRef.current || [])
          .filter((t) => t.iosSync?.enabled && t.iosSync?.status === "pending_create")
          .map((t) => buildOutboxTaskPayload(t, settingsDraft));

        await setDoc(
          bridgeRef,
          {
            outboxJson: JSON.stringify(pendingPayloads),
            ackedIds: remoteBridgeStateRef.current.ackedIds || "",
            pendingCount: pendingPayloads.length,
            updatedAt: new Date().toISOString()
          },
          { merge: true }
        );

        const res = await fetch(getBridgeRestGetUrl(token), { method: "GET" });
        if (res.status === 403 || res.status === 401) {
          setBridgeTestState({
            status: "rules_needed",
            message:
              "Firestore blokkeert toegang voor iOS Shortcuts nog (403). Voeg eenmalig onderstaande regel toe in je Firebase Firestore Rules."
          });
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        setBridgeTestState({
          status: "ok",
          message: `Verbinding geslaagd! iOS Shortcuts kan de wachtrij lezen (${pendingPayloads.length} wachtend).`
        });
      } catch (err) {
        const msg = String(err?.message || err || "");
        if (msg.toLowerCase().includes("permission") || msg.includes("403")) {
          setBridgeTestState({
            status: "rules_needed",
            message:
              "Geen rechten op focusflow_ios_bridges in Firestore. Plak eenmalig het Firestore Rules-blokje hieronder in je Firebase Console."
          });
        } else {
          setBridgeTestState({
            status: "error",
            message: `Test mislukt: ${msg}`
          });
        }
      }
    }, [settingsDraft, fbReady, user, tasksRef]);

    const handleTestWebhook = useCallback(async () => {
      const url = (settingsDraft.webhookUrl || "").trim();
      if (!url) {
        setWebhookTestState({ status: "error", message: "Vul eerst een Webhook URL in." });
        return;
      }
      setWebhookTestState({ status: "testing", message: "Testbericht versturen..." });
      try {
        const headers = { "Content-Type": "application/json" };
        if (settingsDraft.webhookSecret) {
          headers["X-FocusFlow-Secret"] = settingsDraft.webhookSecret;
        }
        const res = await fetch(url, {
          method: "POST",
          headers,
          body: JSON.stringify({
            event: "task.test",
            sentAt: new Date().toISOString(),
            source: "focusflow",
            task: {
              id: "t-test-ios",
              action: "create",
              title: "Testtaak vanuit FocusFlow",
              notes: "Als je dit ziet, werkt je webhook!",
              project: "persoonlijk",
              projectLabel: "Persoonlijk",
              listName: settingsDraft.defaultListName || "FocusFlow",
              hasDueDate: true,
              hasAlertTime: settingsDraft.dueTimeMode === "time",
              dueDate: new Date().toISOString().slice(0, 10),
              dueDateIso: `${new Date().toISOString().slice(0, 10)}T${
                settingsDraft.defaultDueTime || "09:00"
              }:00`,
              deepLink: buildTaskDeepLink("t-test-ios", settingsDraft.appBaseUrl)
            }
          })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setWebhookTestState({ status: "ok", message: "Webhook succesvol afgeleverd!" });
      } catch (err) {
        setWebhookTestState({
          status: "error",
          message: `Webhook fout (controleer URL of CORS): ${err?.message || err}`
        });
      }
    }, [settingsDraft]);

    return {
      settings,
      settingsModalOpen,
      settingsDraft,
      setSettingsDraft,
      settingsTab,
      setSettingsTab,
      pendingQueueCount,
      lastIosSyncAt,
      bridgeTestState,
      webhookTestState,
      copiedField,
      newTaskSyncEnabled,
      openSettingsModal,
      closeSettingsModalWithoutSave,
      handleRegenerateToken,
      handleSaveSettings,
      handleCopyHelper,
      handleTestBridgeConnection,
      handleTestWebhook,
      handleToggleNewTaskSync,
      handleRetryTaskSync,
      onOpenNewTask,
      onResetNewTask,
      onCloseNewTaskWithoutSave,
      decorateCreatedTask,
      decorateEditedTask
    };
  }

  window.FocusFlowIosSync = {
    normalizeIosSyncMeta,
    normalizeTaskIosSync,
    markdownToPlainReminderNotes,
    useIosSyncController,
    IosSyncMenuButton,
    IosSyncNewTaskToggle,
    IosSyncEditTaskToggle,
    IosSyncTaskBadge,
    IosSyncSettingsModal,
    IosDeviceIcon
  };
})();
