import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { PROJECTS, getProjectLabel } from "./ui-icons.jsx";
import { toDateStr, computeNextDueDate } from "./dates-markdown.jsx";
import { FocusFlowFirebase } from "./firebase.js";
import { buildScriptableCode as buildRawScriptableCode } from "./ios-sync-scriptable.js";

const IOS_SYNC_SETTINGS_STORAGE_KEY = "focusflow_ios_sync_settings_v1";
const IOS_NEW_TASK_DRAFT_STORAGE_KEY = "focusflow_ios_new_task_draft_v1";
const IOS_PENDING_DELETES_STORAGE_KEY = "focusflow_ios_pending_deletes_v1";
const IOS_PROCESSED_INBOX_STORAGE_KEY = "focusflow_ios_processed_inbox_v1";
const FIRESTORE_PROJECT_ID = "focusflow-f4a6e";
const FIRESTORE_BRIDGE_COLLECTION = "focusflow_ios_bridges";
const DEFAULT_PUBLIC_APP_URL = "https://focusflow-theta-six.vercel.app/";
const MAX_PENDING_DELETES = 200;
const MAX_PROCESSED_INBOX_HISTORY = 300;

const PENDING_TASK_STATUSES = ["pending_create", "pending_update", "pending_complete"];
const VALID_PROJECT_IDS = ["werk", "verburch", "persoonlijk"];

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
  defaultIosImportProject: "werk", // "werk" | "verburch" | "persoonlijk"
  iosDeleteBehavior: "delete_task", // "delete_task" | "unlink_only"
  dueTimeMode: "time", // "time" | "none"
  defaultDueTime: "09:00",
  linkPlacement: "url_field", // "url_field" | "notes"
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

function cleanUndefinedDeep(value) {
  if (Array.isArray(value)) {
    return value.filter((v) => v !== undefined).map((v) => cleanUndefinedDeep(v));
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) out[k] = cleanUndefinedDeep(v);
    }
    return out;
  }
  return value;
}

function computeNextTopBacklogOrder(tasks = []) {
  if (!Array.isArray(tasks) || tasks.length === 0) return 1;
  let minOrder = Infinity;
  for (const t of tasks) {
    if (typeof t?.backlogOrder === "number" && Number.isFinite(t.backlogOrder)) {
      if (t.backlogOrder < minOrder) minOrder = t.backlogOrder;
    }
  }
  return Number.isFinite(minOrder) ? minOrder - 1 : 1;
}

function generateSecureBridgeToken() {
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const bytes = new Uint8Array(40);
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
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
  const importProj = VALID_PROJECT_IDS.includes(base.defaultIosImportProject)
    ? base.defaultIosImportProject
    : DEFAULT_IOS_SYNC_SETTINGS.defaultIosImportProject;
  const delBehavior =
    base.iosDeleteBehavior === "unlink_only" ? "unlink_only" : "delete_task";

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
    defaultIosImportProject: importProj,
    iosDeleteBehavior: delBehavior,
    dueTimeMode: base.dueTimeMode === "none" ? "none" : "time",
    defaultDueTime: validTime,
    linkPlacement: base.linkPlacement === "notes" ? "notes" : "url_field",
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
  const cleaned = { ...task };
  delete cleaned._forceIosRequeue;
  return {
    ...cleaned,
    iosSync: normalizeIosSyncMeta(task.iosSync)
  };
}

function normalizePendingDeletes(rawList) {
  if (!Array.isArray(rawList)) return [];
  const byId = new Map();
  for (const item of rawList) {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id) continue;
    const ackKey =
      typeof item.ackKey === "string" && item.ackKey.includes("@del_")
        ? item.ackKey
        : `${item.id}@del_${Number(item.deleteSeq) || Date.now()}`;
    byId.set(item.id, {
      id: item.id,
      ackKey,
      deleteSeq: Number(item.deleteSeq) || Date.now(),
      title: typeof item.title === "string" ? item.title : "",
      project: typeof item.project === "string" ? item.project : "werk",
      queuedAt: typeof item.queuedAt === "string" ? item.queuedAt : new Date().toISOString(),
      webhookSent: Boolean(item.webhookSent)
    });
  }
  return Array.from(byId.values()).slice(-MAX_PENDING_DELETES);
}

function normalizeProcessedInboxList(rawList) {
  if (!Array.isArray(rawList)) return [];
  return Array.from(
    new Set(rawList.filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim()))
  ).slice(-MAX_PROCESSED_INBOX_HISTORY);
}

function matchProjectByListName(listName) {
  if (!listName || typeof listName !== "string") return null;
  const norm = listName.trim().toLowerCase();
  if (norm === "werk") return "werk";
  if (norm === "verburch") return "verburch";
  if (norm === "persoonlijk") return "persoonlijk";
  return null;
}

function resolveProjectForIosImport(listName, settings) {
  const matched = matchProjectByListName(listName);
  if (matched) return matched;
  return VALID_PROJECT_IDS.includes(settings?.defaultIosImportProject)
    ? settings.defaultIosImportProject
    : "werk";
}

function getWatchedListsForSettings(settings) {
  if (settings?.useProjectAsList) {
    return PROJECTS.map((p) => p.label);
  }
  return [settings?.defaultListName || "FocusFlow"];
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

function hasIosRelevantTaskChanges(prevTask, nextTask) {
  if (!prevTask || !nextTask) return true;
  if (String(prevTask.title || "").trim() !== String(nextTask.title || "").trim()) return true;
  if ((prevTask.targetDate || null) !== (nextTask.targetDate || null)) return true;
  if ((prevTask.project || "werk") !== (nextTask.project || "werk")) return true;
  const prevDone = prevTask.status === "done";
  const nextDone = nextTask.status === "done";
  if (prevDone !== nextDone) return true;
  if (
    markdownToPlainReminderNotes(prevTask.notes || "") !==
    markdownToPlainReminderNotes(nextTask.notes || "")
  ) {
    return true;
  }
  return false;
}

function parsePipeTokenSet(rawStr) {
  if (!rawStr || typeof rawStr !== "string") return new Set();
  return new Set(
    rawStr
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

function serializePipeTokenSet(tokenSet) {
  const arr = Array.from(tokenSet).filter(Boolean);
  if (arr.length === 0) return "";
  return `|${arr.join("|")}|`;
}

function parseAckedTokens(rawStr) {
  const rawTokens = new Set();
  const maxVersionByTaskId = new Map();
  const legacyTaskIds = new Set();
  const deleteAckKeys = new Set();

  if (!rawStr || typeof rawStr !== "string") {
    return { rawTokens, maxVersionByTaskId, legacyTaskIds, deleteAckKeys };
  }

  const parts = rawStr
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);

  for (const token of parts) {
    rawTokens.add(token);
    const atIdx = token.lastIndexOf("@");
    if (atIdx > 0) {
      const idPart = token.slice(0, atIdx);
      const suffix = token.slice(atIdx + 1);
      if (suffix.startsWith("del_")) {
        deleteAckKeys.add(token);
      } else {
        const ver = Number(suffix);
        if (!Number.isNaN(ver) && ver > 0) {
          const prevMax = maxVersionByTaskId.get(idPart) || 0;
          if (ver > prevMax) maxVersionByTaskId.set(idPart, ver);
        }
      }
    } else {
      legacyTaskIds.add(token);
    }
  }

  return { rawTokens, maxVersionByTaskId, legacyTaskIds, deleteAckKeys };
}

function parseInboxEventsJson(rawJson) {
  if (!rawJson || typeof rawJson !== "string") return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((ev) => ev && typeof ev === "object" && typeof ev.eventId === "string");
  } catch {
    return [];
  }
}

function isPendingIosStatus(status) {
  return PENDING_TASK_STATUSES.includes(status);
}

function statusToActionType(status) {
  if (status === "pending_complete") return "complete";
  if (status === "pending_update") return "update";
  return "create";
}

function buildOutboxTaskPayload(task, settings) {
  const projectLabel = getProjectLabel(task.project || "werk");
  const listName = settings.useProjectAsList
    ? projectLabel
    : settings.defaultListName || "FocusFlow";
  const hasDueDate = Boolean(task.targetDate && /^\d{4}-\d{2}-\d{2}$/.test(task.targetDate));
  const hasAlertTime = hasDueDate && settings.dueTimeMode === "time";
  const timePart = hasAlertTime ? settings.defaultDueTime || "09:00" : "09:00";
  const dueDateIso = hasDueDate ? `${task.targetDate}T${timePart}:00` : "";
  const syncVersion = Math.max(1, Number(task.iosSync?.syncVersion) || 1);
  const action = statusToActionType(task.iosSync?.status);

  return {
    id: task.id,
    ackKey: `${task.id}@${syncVersion}`,
    action,
    title: task.title || "Naamloze taak",
    notes: markdownToPlainReminderNotes(task.notes || ""),
    project: task.project || "werk",
    projectLabel,
    listName,
    hasDueDate,
    hasAlertTime,
    dueDate: hasDueDate ? task.targetDate : "",
    dueDateIso,
    isCompleted: task.status === "done",
    deepLink: buildTaskDeepLink(task.id, settings.appBaseUrl),
    syncVersion,
    createdAt: task.createdAt || new Date().toISOString()
  };
}

function buildDeleteOutboxPayload(tombstone, settings) {
  const projectLabel = getProjectLabel(tombstone.project || "werk");
  const listName = settings.useProjectAsList
    ? projectLabel
    : settings.defaultListName || "FocusFlow";
  return {
    id: tombstone.id,
    ackKey: tombstone.ackKey,
    action: "delete",
    title: tombstone.title || "",
    listName,
    deepLink: buildTaskDeepLink(tombstone.id, settings.appBaseUrl),
    queuedAt: tombstone.queuedAt
  };
}

function getBridgeRestGetUrl(bridgeToken) {
  if (!bridgeToken) return "";
  return `https://firestore.googleapis.com/v1/projects/${FIRESTORE_PROJECT_ID}/databases/(default)/documents/${FIRESTORE_BRIDGE_COLLECTION}/${encodeURIComponent(
    bridgeToken
  )}`;
}

function buildScriptableCode(bridgeToken = "", settings = DEFAULT_IOS_SYNC_SETTINGS) {
  return buildRawScriptableCode(
    bridgeToken,
    getWatchedListsForSettings(settings),
    settings?.appBaseUrl || "",
    settings?.linkPlacement || "url_field"
  );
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

// Stabiele Top-Level UI Componenten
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
          2-weg actief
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

  let statusSubtext = "Zet deze taak in iOS Herinneringen en houd wijzigingen 2-weg synchroon";
  if (meta.enabled) {
    if (willRequeue || meta.status === "pending_create") {
      statusSubtext = "Staat in de wachtrij om aangemaakt te worden op je iPhone";
    } else if (meta.status === "pending_update") {
      statusSubtext = "Wijziging staat klaar in de wachtrij voor je iPhone";
    } else if (meta.status === "pending_complete") {
      statusSubtext = "Afronding staat klaar in de wachtrij voor je iPhone";
    } else if (meta.status === "synced") {
      statusSubtext =
        meta.origin === "ios"
          ? "Aangemaakt op iPhone (2-weg gekoppeld) • Uitzetten verwijdert hem van je iPhone"
          : "2-weg gekoppeld met iOS • Uitzetten verwijdert de herinnering ook van je iPhone";
    } else if (meta.status === "error") {
      statusSubtext = `Laatste poging mislukt (${meta.lastError || "onbekend"}) — opslaan probeert opnieuw`;
    }
  } else if (meta.lastSyncedAt || meta.lastSyncedVersion > 0) {
    statusSubtext = "Wordt bij opslaan ook verwijderd uit iOS Herinneringen";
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
            ✓ {meta.origin === "ios" ? "Afkomstig van iPhone • Gesynchroniseerd" : "Gesynchroniseerd met iOS"}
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
        title={
          meta.origin === "ios"
            ? "Aangemaakt op iPhone • 2-weg gesynchroniseerd"
            : "2-weg gesynchroniseerd met iOS Herinneringen"
        }
        className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 font-medium text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
      >
        <IosDeviceIcon className="h-3 w-3" />
        <span>iOS ✓</span>
      </span>
    );
  }

  if (meta.status === "pending_update") {
    return (
      <span
        title="Wijziging staat in de wachtrij voor je iPhone"
        className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
      >
        <IosDeviceIcon className="h-3 w-3" />
        <span>iOS • Bijwerken</span>
      </span>
    );
  }

  if (meta.status === "pending_complete") {
    return (
      <span
        title="Afronding staat in de wachtrij voor je iPhone"
        className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
      >
        <IosDeviceIcon className="h-3 w-3" />
        <span>iOS • Afronden</span>
      </span>
    );
  }

  return (
    <span
      title="Staat in de wachtrij om aangemaakt te worden op je iPhone"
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
  const firestoreRulesSnippet = `match /${FIRESTORE_BRIDGE_COLLECTION}/{bridgeToken} {\n  allow get, create, update: if bridgeToken.size() >= 32;\n  allow list, delete: if false;\n}`;
  const scriptableSnippet = buildScriptableCode(token, settingsDraft);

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
              <h3 className="text-base font-bold">iOS Herinneringen 2-Weg Synchronisatie</h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {pendingQueueCount} {pendingQueueCount === 1 ? "actie" : "acties"} in uitgaande wachtrij
              {lastIosSyncAt
                ? ` • Laatste iPhone-sync: ${new Date(lastIosSyncAt).toLocaleString("nl-NL")}`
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
              { id: "setup", label: "1. Instellingen & 2-Weg Regels" },
              { id: "shortcut", label: "2. iPhone Scriptable & Opdracht" },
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
                    2-Weg Cloud Sync-Brug (Firestore)
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Synchroniseert wijzigingen tussen FocusFlow en Apple Herinneringen in beide richtingen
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
                      Geheime Sync-sleutel (alleen voor jouw iPhone)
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

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">
                    Standaard project voor nieuwe iPhone-herinneringen
                  </label>
                  <select
                    value={settingsDraft.defaultIosImportProject}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        defaultIosImportProject: e.target.value
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    {PROJECTS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">
                    Bij verwijderen van herinnering op iPhone
                  </label>
                  <select
                    value={settingsDraft.iosDeleteBehavior}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        iosDeleteBehavior: e.target.value
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="delete_task">Ook verwijderen in FocusFlow</option>
                    <option value="unlink_only">Taak behouden (alleen iOS-koppeling uit)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-600 dark:text-slate-400">
                  Plaatsing van FocusFlow-link in iOS Herinneringen
                </label>
                <select
                  value={settingsDraft.linkPlacement || "url_field"}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      linkPlacement: e.target.value
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="url_field">
                    In het officiële URL-vakje (via Apple Opdrachten — schone notities)
                  </option>
                  <option value="notes">
                    Onderaan het notitievakje (zonder extra Opdracht-stappen)
                  </option>
                </select>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Omdat Scriptable zelf het URL-vakje van Apple Herinneringen niet mag schrijven,
                  geeft het script de link door aan Apple Opdrachten om het officiële URL-vakje in te
                  vullen.
                </p>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div>
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    Projectnaam gebruiken als iOS-lijstnaam
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Synchroniseert met 3 losse iOS-lijsten (&quot;Werk&quot;, &quot;Verburch&quot;, &quot;Persoonlijk&quot;) i.p.v. één lijst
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
                  Volledige 2-Weg Sync op je iPhone (incl. officieel URL-vakje)
                </div>
                <ol className="mt-1.5 list-decimal space-y-1.5 pl-4 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                  <li>
                    Kopieer onderstaande code en vervang hiermee het script{" "}
                    <strong>FocusFlow Sync</strong> in de <strong>Scriptable</strong>-app op je
                    iPhone.
                  </li>
                  <li>
                    <strong>URL in het officiële URL-vakje zetten:</strong> zet in jouw opdracht{" "}
                    <strong>FocusFlow Sync</strong> in Apple <strong>Opdrachten</strong> direct
                    onder <em>Voer script uit (FocusFlow Sync)</em> deze blokken:
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      <li>
                        <strong>Haal woordenboekwaarde op</strong>: haal <em>Waarde</em> op voor{" "}
                        <code>urlUpdates</code> in <em>Uitvoer</em> (het scriptresultaat)
                      </li>
                      <li>
                        <strong>Herhaal met elk</strong> onderdeel in <em>Waarde voor woordenboek</em>:
                        <br />– <strong>Haal woordenboekwaarde op</strong>: sleutel{" "}
                        <code>title</code> in <em>Herhaal-onderdeel</em>
                        <br />– <strong>Haal woordenboekwaarde op</strong>: sleutel{" "}
                        <code>url</code> in <em>Herhaal-onderdeel</em>
                        <br />– <strong>URL</strong>: geef de zojuist opgehaalde <code>url</code>{" "}
                        mee
                        <br />– <strong>Zoek herinneringen</strong> met filters:{" "}
                        <em>Lijst is {settingsDraft.defaultListName || "FocusFlow"}</em> (kies je
                        vaste lijst), <em>Titel is</em> [de opgehaalde <code>title</code>] en{" "}
                        <em>Is niet voltooid</em> (Sorteer op: <em>Aanmaakdatum, Nieuwste eerst</em>
                        {" "}• Limiet: <strong>1</strong>)
                        <br />– <strong>Als</strong> <em>Herinneringen</em>{" "}
                        <em>heeft een waarde</em>: voeg daarbinnen{" "}
                        <strong>Bewerk herinnering</strong> toe → <em>Stel URL in</em> van{" "}
                        <em>Herinneringen</em> op <em>URL</em>
                      </li>
                    </ul>
                  </li>
                  <li>
                    Zorg dat in Apple <strong>Opdrachten → Automatisering</strong> zowel{" "}
                    <em>Wanneer Herinneringen wordt geopend</em> als{" "}
                    <strong>Wanneer Herinneringen wordt gesloten</strong> gekoppeld zijn aan jouw
                    opdracht <strong>FocusFlow Sync</strong> (beide op <em>Voer direct uit</em>).
                  </li>
                </ol>
              </div>

              <div className="space-y-2 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    2-Weg Scriptable-script (incl. jouw sleutel &amp; lijstinstellingen)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyHelper("scriptable", scriptableSnippet)}
                    className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1 font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/60 dark:text-sky-300"
                  >
                    {copiedField === "scriptable"
                      ? "✓ Script gekopieerd"
                      : "Kopieer Scriptable-code"}
                  </button>
                </div>
                <pre className="max-h-72 overflow-auto rounded-xl bg-slate-900 p-3 font-mono text-[11px] leading-relaxed text-slate-100">
                  {scriptableSnippet}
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
                    Voor directe push-triggers via bijv. Pushcut, Make.com of n8n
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
                  Wordt gebruikt voor de terugkoppeling naar FocusFlow in het URL-vakje (of het
                  notitievakje) van je iOS-herinnering zodat je met één tik de taak opent.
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
  setEditingTask,
  setUndoStack
}) {
  const [settings, setSettings] = useState(() =>
    normalizeIosSyncSettings(readLocalJson(IOS_SYNC_SETTINGS_STORAGE_KEY, null))
  );
  const [pendingDeletes, setPendingDeletes] = useState(() =>
    normalizePendingDeletes(readLocalJson(IOS_PENDING_DELETES_STORAGE_KEY, []))
  );
  const [processedInboxHistory, setProcessedInboxHistory] = useState(() =>
    normalizeProcessedInboxList(readLocalJson(IOS_PROCESSED_INBOX_STORAGE_KEY, []))
  );
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState(() => settings);
  const [settingsTab, setSettingsTab] = useState("setup");
  const [bridgeLoaded, setBridgeLoaded] = useState(false);
  const [bridgeSnapshotSeq, setBridgeSnapshotSeq] = useState(0);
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

  const pendingDeletesRef = useRef(pendingDeletes);
  useEffect(() => {
    pendingDeletesRef.current = pendingDeletes;
    writeLocalJson(IOS_PENDING_DELETES_STORAGE_KEY, pendingDeletes);
  }, [pendingDeletes]);

  const processedInboxSetRef = useRef(new Set(processedInboxHistory));
  useEffect(() => {
    processedInboxSetRef.current = new Set(processedInboxHistory);
    writeLocalJson(IOS_PROCESSED_INBOX_STORAGE_KEY, processedInboxHistory);
  }, [processedInboxHistory]);

  const callbacksRef = useRef({ saveTasksToCloud, showToast, setEditingTask, setUndoStack });
  callbacksRef.current = { saveTasksToCloud, showToast, setEditingTask, setUndoStack };

  // Houdt het laatst bekende Firestore bridge-snapshot bij (enkel voor diff-vergelijking)
  const remoteBridgeStateRef = useRef({
    loaded: false,
    outboxJson: null,
    ackedIds: "",
    inboxJson: "[]",
    processedInboxIds: null,
    bridgeConfigJson: null
  });
  const inFlightWebhookIdsRef = useRef(new Set());
  const loadedCloudSettingsUidRef = useRef(null);
  const deepLinkHandledRef = useRef(false);

  const persistPendingDeletesToUserDoc = useCallback(
    (nextDeletes) => {
      if (!fbReady || !FocusFlowFirebase || !user) return;
      const { db, doc, setDoc } = FocusFlowFirebase;
      setDoc(
        doc(db, "focusflow_users", user.uid),
        { iosSyncPendingDeletes: cleanUndefinedDeep(nextDeletes) },
        { merge: true }
      ).catch(() => {});
    },
    [fbReady, user]
  );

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

  // 2. Haal opgeslagen iosSyncSettings & iosSyncPendingDeletes op uit focusflow_users/{uid}
  useEffect(() => {
    if (!fbReady || !FocusFlowFirebase || !user) return;
    if (loadedCloudSettingsUidRef.current === user.uid) return;
    const { db, doc, getDoc, setDoc } = FocusFlowFirebase;
    if (typeof getDoc !== "function") return;

    loadedCloudSettingsUidRef.current = user.uid;
    const userDocRef = doc(db, "focusflow_users", user.uid);

    getDoc(userDocRef)
      .then((snap) => {
        if (snap && snap.exists()) {
          const data = snap.data() || {};
          if (Array.isArray(data.iosSyncPendingDeletes) && pendingDeletesRef.current.length === 0) {
            const cloudDeletes = normalizePendingDeletes(data.iosSyncPendingDeletes);
            if (cloudDeletes.length > 0) {
              pendingDeletesRef.current = cloudDeletes;
              writeLocalJson(IOS_PENDING_DELETES_STORAGE_KEY, cloudDeletes);
              setPendingDeletes(cloudDeletes);
            }
          }
          if (data.iosSyncSettings && typeof data.iosSyncSettings === "object") {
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
          setDoc(
            userDocRef,
            { iosSyncSettings: cleanUndefinedDeep(settingsRef.current) },
            { merge: true }
          ).catch(() => {});
        }
      })
      .catch(() => {});
  }, [fbReady, user]);

  const ensureBridgeTokenInitialized = useCallback(() => {
    if (settingsRef.current.bridgeEnabled && !settingsRef.current.bridgeToken) {
      const autoSettings = normalizeIosSyncSettings({
        ...settingsRef.current,
        bridgeToken: generateSecureBridgeToken()
      });
      settingsRef.current = autoSettings;
      setSettings(autoSettings);
      writeLocalJson(IOS_SYNC_SETTINGS_STORAGE_KEY, autoSettings);
      if (fbReady && FocusFlowFirebase && user) {
        const { db, doc, setDoc } = FocusFlowFirebase;
        setDoc(
          doc(db, "focusflow_users", user.uid),
          { iosSyncSettings: cleanUndefinedDeep(autoSettings) },
          { merge: true }
        ).catch(() => {});
      }
    }
  }, [fbReady, user]);

  // Verwerkt zowel bevestigde uitgaande acks (ackedIds) als nieuwe inkomende iPhone-events (inboxJson)
  const processBridgeIncomingData = useCallback(
    (remoteAckedStr, remoteInboxStr) => {
      const parsedAcks = parseAckedTokens(remoteAckedStr);
      const inboxEvents = parseInboxEventsJson(remoteInboxStr);
      const nowIso = new Date().toISOString();
      const todayStr = toDateStr();

      let workingTasks = tasksRef.current || [];
      let tasksMutated = false;
      let userVisibleIosChanges = 0;

      // DEEL A: Ruim bevestigde verwijder-tombstones op
      const currentDeletes = pendingDeletesRef.current || [];
      if (
        currentDeletes.length > 0 &&
        (parsedAcks.deleteAckKeys.size > 0 || parsedAcks.legacyTaskIds.size > 0)
      ) {
        const remainingDeletes = currentDeletes.filter(
          (d) => !parsedAcks.deleteAckKeys.has(d.ackKey) && !parsedAcks.legacyTaskIds.has(d.id)
        );
        if (remainingDeletes.length !== currentDeletes.length) {
          pendingDeletesRef.current = remainingDeletes;
          writeLocalJson(IOS_PENDING_DELETES_STORAGE_KEY, remainingDeletes);
          setPendingDeletes(remainingDeletes);
          persistPendingDeletesToUserDoc(remainingDeletes);
        }
      }

      // DEEL B: Pas bevestigde versie-acks toe op bestaande taken
      if (parsedAcks.rawTokens.size > 0) {
        workingTasks = workingTasks.map((t) => {
          if (!t.iosSync?.enabled) return t;
          const meta = normalizeIosSyncMeta(t.iosSync);
          const currentVer = Math.max(1, meta.syncVersion || 1);
          const ackedVer = parsedAcks.maxVersionByTaskId.get(t.id) || 0;
          const hasLegacyAck =
            parsedAcks.legacyTaskIds.has(t.id) && meta.status === "pending_create";

          if (ackedVer >= currentVer || hasLegacyAck) {
            if (meta.status === "synced" && meta.lastSyncedVersion >= currentVer) return t;
            tasksMutated = true;
            return {
              ...t,
              iosSync: {
                ...meta,
                status: "synced",
                lastSyncedVersion: Math.max(currentVer, ackedVer, meta.lastSyncedVersion || 0),
                lastSyncedAt: nowIso,
                lastError: null
              }
            };
          }

          if (ackedVer > (meta.lastSyncedVersion || 0)) {
            tasksMutated = true;
            return {
              ...t,
              iosSync: {
                ...meta,
                lastSyncedVersion: ackedVer,
                lastSyncedAt: nowIso
              }
            };
          }

          return t;
        });
      }

      // DEEL C: Verwerk nieuwe inkomende iOS -> FocusFlow events uit inboxJson
      const newInboxEvents = inboxEvents.filter(
        (ev) => !processedInboxSetRef.current.has(ev.eventId)
      );

      if (newInboxEvents.length > 0) {
        const snapshotBeforeIosMutations = JSON.parse(JSON.stringify(workingTasks));
        const newlyProcessedIds = [];
        let nextTopOrder = computeNextTopBacklogOrder(workingTasks);

        for (const ev of newInboxEvents) {
          processedInboxSetRef.current.add(ev.eventId);
          newlyProcessedIds.push(ev.eventId);

          if (ev.action === "create_from_ios" && ev.taskId) {
            const alreadyExists = workingTasks.some((t) => t.id === ev.taskId);
            if (alreadyExists) continue;

            const cleanTitle =
              String(ev.title || "Nieuwe iOS herinnering").trim() || "Nieuwe iOS herinnering";
            const dueDate =
              typeof ev.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(ev.dueDate)
                ? ev.dueDate
                : null;
            const createdTask = cleanUndefinedDeep({
              id: ev.taskId,
              title: cleanTitle,
              project: resolveProjectForIosImport(ev.listName, settingsRef.current),
              status: "todo",
              targetDate: dueDate,
              notes: typeof ev.notes === "string" ? ev.notes.trim() : "",
              daily: false,
              dailyNote: "",
              backlogOrder: nextTopOrder,
              recurrence: { type: "none", interval: 1, unit: "days", mode: "from_completion" },
              recurrenceBaseDate: dueDate,
              completions: [],
              createdAt: typeof ev.createdAt === "string" ? ev.createdAt : nowIso,
              iosSync: {
                enabled: true,
                status: "synced",
                externalId: typeof ev.reminderId === "string" ? ev.reminderId : null,
                origin: "ios",
                syncVersion: 1,
                lastSyncedVersion: 1,
                queuedAt: null,
                lastSyncedAt: nowIso,
                lastError: null,
                webhookSentVersion: 1
              }
            });
            nextTopOrder -= 1;
            workingTasks = [createdTask, ...workingTasks];
            tasksMutated = true;
            userVisibleIosChanges += 1;
            continue;
          }

          if (ev.action === "update_from_ios" && ev.taskId) {
            const targetIdx = workingTasks.findIndex((t) => t.id === ev.taskId);
            if (targetIdx === -1) continue;

            const existingTask = workingTasks[targetIdx];
            const meta = normalizeIosSyncMeta(existingTask.iosSync);
            const changed = Array.isArray(ev.changedFields) ? ev.changedFields : [];
            let updatedTask = { ...existingTask };
            let requiresOutboxPushBack = false;

            if (changed.includes("title") && typeof ev.title === "string" && ev.title.trim()) {
              updatedTask.title = ev.title.trim();
            }
            if (changed.includes("notes") && typeof ev.notes === "string") {
              updatedTask.notes = ev.notes.trim();
            }
            if (changed.includes("dueDate")) {
              const nextDate =
                typeof ev.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(ev.dueDate)
                  ? ev.dueDate
                  : null;
              updatedTask.targetDate = nextDate;
              updatedTask.recurrenceBaseDate = nextDate;
            }
            if (changed.includes("listName") && settingsRef.current.useProjectAsList) {
              const mappedProj = matchProjectByListName(ev.listName);
              if (mappedProj) updatedTask.project = mappedProj;
            }

            if (changed.includes("isCompleted")) {
              const completedOnIos = Boolean(ev.isCompleted);
              const hasRecurrence =
                updatedTask.recurrence && updatedTask.recurrence.type !== "none";

              if (completedOnIos && existingTask.status !== "done") {
                const completedAtIso =
                  typeof ev.completedAt === "string" && ev.completedAt ? ev.completedAt : nowIso;
                const scheduledStr = updatedTask.targetDate || todayStr;
                const prevCompletions = Array.isArray(updatedTask.completions)
                  ? updatedTask.completions
                  : [];
                const nextCompletions = [
                  ...prevCompletions,
                  { completedAt: completedAtIso, scheduledDate: scheduledStr }
                ];

                if (hasRecurrence) {
                  const nextDue = computeNextDueDate(updatedTask, scheduledStr);
                  updatedTask = {
                    ...updatedTask,
                    status: "todo",
                    targetDate: nextDue,
                    recurrenceBaseDate: nextDue,
                    daily: true,
                    lastCompletedAt: completedAtIso,
                    completions: nextCompletions
                  };
                  // Stuur de nieuwe herhaaldatum + openstaande status terug naar iPhone!
                  requiresOutboxPushBack = true;
                } else {
                  updatedTask = {
                    ...updatedTask,
                    status: "done",
                    targetDate: updatedTask.targetDate || todayStr,
                    daily: true,
                    completedAt: completedAtIso,
                    completions: nextCompletions
                  };
                }
              } else if (!completedOnIos && existingTask.status === "done") {
                const prevCompletions = Array.isArray(updatedTask.completions)
                  ? updatedTask.completions
                  : [];
                updatedTask = {
                  ...updatedTask,
                  status: "todo",
                  targetDate: updatedTask.targetDate || todayStr,
                  completions: prevCompletions.slice(0, -1)
                };
              }
            }

            const nextVer = Math.max(1, meta.syncVersion || 1) + 1;
            updatedTask.iosSync = requiresOutboxPushBack
              ? {
                  ...meta,
                  enabled: true,
                  externalId: ev.reminderId || meta.externalId,
                  status: "pending_update",
                  syncVersion: nextVer,
                  queuedAt: nowIso,
                  lastSyncedAt: nowIso,
                  lastError: null
                }
              : {
                  ...meta,
                  enabled: true,
                  externalId: ev.reminderId || meta.externalId,
                  status: "synced",
                  syncVersion: nextVer,
                  lastSyncedVersion: nextVer,
                  lastSyncedAt: nowIso,
                  lastError: null,
                  webhookSentVersion: nextVer
                };

            const nextList = [...workingTasks];
            nextList[targetIdx] = cleanUndefinedDeep(updatedTask);
            workingTasks = nextList;
            tasksMutated = true;
            userVisibleIosChanges += 1;
            continue;
          }

          if (ev.action === "delete_from_ios" && ev.taskId) {
            const exists = workingTasks.some((t) => t.id === ev.taskId);
            if (!exists) continue;

            if (settingsRef.current.iosDeleteBehavior === "unlink_only") {
              workingTasks = workingTasks.map((t) => {
                if (t.id !== ev.taskId) return t;
                const meta = normalizeIosSyncMeta(t.iosSync);
                return {
                  ...t,
                  iosSync: {
                    ...meta,
                    enabled: false,
                    status: "idle",
                    lastError: null
                  }
                };
              });
            } else {
              workingTasks = workingTasks.filter((t) => t.id !== ev.taskId);
            }
            tasksMutated = true;
            userVisibleIosChanges += 1;
          }
        }

        if (newlyProcessedIds.length > 0) {
          setProcessedInboxHistory((prev) =>
            normalizeProcessedInboxList([...prev, ...newlyProcessedIds])
          );
        }

        if (userVisibleIosChanges > 0) {
          if (typeof callbacksRef.current.setUndoStack === "function") {
            callbacksRef.current.setUndoStack((stack) => [
              ...stack.slice(-19),
              {
                tasks: snapshotBeforeIosMutations,
                label: "Synchronisatie vanaf iPhone"
              }
            ]);
          }
          if (typeof callbacksRef.current.showToast === "function") {
            callbacksRef.current.showToast(
              userVisibleIosChanges === 1
                ? "1 wijziging gesynchroniseerd vanaf iPhone"
                : `${userVisibleIosChanges} wijzigingen gesynchroniseerd vanaf iPhone`,
              true
            );
          }
        }
      }

      if (tasksMutated) {
        const cleanedTasks = cleanUndefinedDeep(workingTasks);
        tasksRef.current = cleanedTasks;
        writeLocalJson("focusflow_tasks_v3", cleanedTasks);
        setTasks(cleanedTasks);
        if (typeof callbacksRef.current.saveTasksToCloud === "function") {
          callbacksRef.current.saveTasksToCloud(cleanedTasks);
        }
        return true;
      }

      return false;
    },
    [tasksRef, setTasks, persistPendingDeletesToUserDoc]
  );

  // 3. Luister realtime naar het Firestore Sync-brug document
  useEffect(() => {
    remoteBridgeStateRef.current = {
      loaded: false,
      outboxJson: null,
      ackedIds: "",
      inboxJson: "[]",
      processedInboxIds: null,
      bridgeConfigJson: null
    };
    setBridgeLoaded(false);
    if (!fbReady || !FocusFlowFirebase || !user) return;
    if (!settings.bridgeEnabled || !settings.bridgeToken) return;

    const { db, doc, onSnapshot } = FocusFlowFirebase;
    const bridgeRef = doc(db, FIRESTORE_BRIDGE_COLLECTION, settings.bridgeToken);

    const unsub = onSnapshot(
      bridgeRef,
      (snap) => {
        if (!snap.exists()) {
          remoteBridgeStateRef.current = {
            loaded: true,
            outboxJson: null,
            ackedIds: "",
            inboxJson: "[]",
            processedInboxIds: null,
            bridgeConfigJson: null
          };
          setBridgeLoaded(true);
          return;
        }
        const data = snap.data() || {};
        const remoteOutbox = typeof data.outboxJson === "string" ? data.outboxJson : "[]";
        const remoteAckedStr = typeof data.ackedIds === "string" ? data.ackedIds : "";
        const remoteInboxStr = typeof data.inboxJson === "string" ? data.inboxJson : "[]";
        const remoteProcInboxStr =
          typeof data.processedInboxIds === "string" ? data.processedInboxIds : "";
        const remoteConfigStr =
          typeof data.bridgeConfigJson === "string" ? data.bridgeConfigJson : "";

        if (typeof data.lastIosSyncAt === "string" && data.lastIosSyncAt) {
          setLastIosSyncAt(data.lastIosSyncAt);
        }

        const prevRemote = remoteBridgeStateRef.current;
        const remoteQueuesChanged =
          prevRemote.inboxJson !== remoteInboxStr || prevRemote.ackedIds !== remoteAckedStr;

        remoteBridgeStateRef.current = {
          loaded: true,
          outboxJson: remoteOutbox,
          ackedIds: remoteAckedStr,
          inboxJson: remoteInboxStr,
          processedInboxIds: remoteProcInboxStr,
          bridgeConfigJson: remoteConfigStr
        };

        processBridgeIncomingData(remoteAckedStr, remoteInboxStr);
        if (remoteQueuesChanged) {
          setBridgeSnapshotSeq((s) => s + 1);
        }
        setBridgeLoaded(true);
      },
      (err) => {
        console.warn("iOS Sync-brug luisteren mislukt:", err?.message || err);
      }
    );

    return () => unsub();
  }, [fbReady, user, settings.bridgeEnabled, settings.bridgeToken, processBridgeIncomingData]);

  // 4. Schrijf FocusFlow's eigen bridge-velden (outboxJson, pendingCount, processedInboxIds, bridgeConfigJson)
  //    Let op Single-Writer principe: FocusFlow overschrijft NOOIT inboxJson of ackedIds als iOS net schrijft!
  //    (Alleen verwerkte ackedIds die niet meer in outbox zitten ruimen we niet eens geforceerd op als dat niet hoeft,
  //     maar we houden processedInboxIds exact gelijk aan wat er nog in remote inboxJson zit).
  useEffect(() => {
    if (!bridgeLoaded) return;
    if (!fbReady || !FocusFlowFirebase || !user) return;
    if (!settings.bridgeEnabled || !settings.bridgeToken) return;

    const { db, doc, setDoc } = FocusFlowFirebase;
    const bridgeRef = doc(db, FIRESTORE_BRIDGE_COLLECTION, settings.bridgeToken);

    const currentRemote = remoteBridgeStateRef.current;
    const parsedAcks = parseAckedTokens(currentRemote.ackedIds);
    const remoteInboxEvents = parseInboxEventsJson(currentRemote.inboxJson);

    // Check of er nog onverwerkte acks of onverwerkte inbox-events klaarstaan in de laatste snapshot
    const hasUnappliedTaskAck = tasks.some((t) => {
      if (!t.iosSync?.enabled || !isPendingIosStatus(t.iosSync.status)) return false;
      const curVer = Math.max(1, Number(t.iosSync.syncVersion) || 1);
      const ackVer = parsedAcks.maxVersionByTaskId.get(t.id) || 0;
      const legAck = parsedAcks.legacyTaskIds.has(t.id) && t.iosSync.status === "pending_create";
      return ackVer >= curVer || legAck;
    });
    const hasUnappliedDeleteAck = pendingDeletes.some(
      (d) => parsedAcks.deleteAckKeys.has(d.ackKey) || parsedAcks.legacyTaskIds.has(d.id)
    );
    const hasUnprocessedInbox = remoteInboxEvents.some(
      (ev) => !processedInboxSetRef.current.has(ev.eventId)
    );

    if (hasUnappliedTaskAck || hasUnappliedDeleteAck || hasUnprocessedInbox) {
      processBridgeIncomingData(currentRemote.ackedIds, currentRemote.inboxJson);
      return;
    }

    const activePayloads = tasks
      .filter((t) => t.iosSync?.enabled && isPendingIosStatus(t.iosSync.status))
      .map((t) => buildOutboxTaskPayload(t, settings));

    const deletePayloads = pendingDeletes.map((d) => buildDeleteOutboxPayload(d, settings));
    const combinedPayloads = [...activePayloads, ...deletePayloads];
    const nextOutboxJson = JSON.stringify(combinedPayloads);

    // Bevestig aan iPhone welke events uit zijn huidige inboxJson door FocusFlow verwerkt zijn
    const ackedInboxSet = new Set();
    for (const ev of remoteInboxEvents) {
      if (processedInboxSetRef.current.has(ev.eventId)) {
        ackedInboxSet.add(ev.eventId);
      }
    }
    const nextProcessedInboxStr = serializePipeTokenSet(ackedInboxSet);

    const nextBridgeConfigJson = JSON.stringify({
      watchedLists: getWatchedListsForSettings(settings),
      appBaseUrl: resolveAppBaseUrl(settings.appBaseUrl),
      linkPlacement: settings.linkPlacement || "url_field"
    });

    // Als outbox helemaal leeg is en ackedIds op de bridge nog oude waarden bevat terwijl iPhone klaar is,
    // ruimen we ackedIds alleen mee op wanneer alle huidige acks verwerkt zijn.
    const activeAckKeys = new Set(combinedPayloads.map((p) => p.ackKey));
    const remainingAckTokens = new Set(
      Array.from(parsedAcks.rawTokens).filter((tok) => activeAckKeys.has(tok))
    );
    const nextAckedStr = serializePipeTokenSet(remainingAckTokens);
    const shouldAlsoCleanAckedIds = currentRemote.ackedIds !== nextAckedStr;

    if (
      currentRemote.loaded &&
      currentRemote.outboxJson === nextOutboxJson &&
      currentRemote.processedInboxIds === nextProcessedInboxStr &&
      currentRemote.bridgeConfigJson === nextBridgeConfigJson &&
      !shouldAlsoCleanAckedIds
    ) {
      return;
    }

    const patchFields = {
      outboxJson: nextOutboxJson,
      pendingCount: combinedPayloads.length,
      processedInboxIds: nextProcessedInboxStr,
      bridgeConfigJson: nextBridgeConfigJson,
      updatedAt: new Date().toISOString()
    };
    if (shouldAlsoCleanAckedIds) {
      patchFields.ackedIds = nextAckedStr;
    }

    remoteBridgeStateRef.current = {
      ...currentRemote,
      loaded: true,
      outboxJson: nextOutboxJson,
      ackedIds: shouldAlsoCleanAckedIds ? nextAckedStr : currentRemote.ackedIds,
      processedInboxIds: nextProcessedInboxStr,
      bridgeConfigJson: nextBridgeConfigJson
    };

    setDoc(bridgeRef, patchFields, { merge: true }).catch((err) => {
      console.warn("Kon iOS Sync-brug niet bijwerken:", err?.message || err);
    });
  }, [
    bridgeLoaded,
    bridgeSnapshotSeq,
    fbReady,
    user,
    tasks,
    pendingDeletes,
    processedInboxHistory,
    settings,
    processBridgeIncomingData
  ]);

  // 5. Optionele directe uitgaande Webhook
  useEffect(() => {
    if (!settings.webhookEnabled || !settings.webhookUrl) return;

    const taskCandidates = tasks.filter((t) => {
      const meta = t.iosSync;
      if (!meta || !meta.enabled || !isPendingIosStatus(meta.status)) return false;
      const syncVer = Math.max(1, Number(meta.syncVersion) || 1);
      const sentVer = Number(meta.webhookSentVersion) || 0;
      const flightKey = `${t.id}@${syncVer}`;
      return sentVer < syncVer && !inFlightWebhookIdsRef.current.has(flightKey);
    });

    taskCandidates.forEach(async (task) => {
      const syncVer = Math.max(1, Number(task.iosSync?.syncVersion) || 1);
      const flightKey = `${task.id}@${syncVer}`;
      inFlightWebhookIdsRef.current.add(flightKey);

      const outboxItem = buildOutboxTaskPayload(task, settings);
      const payload = cleanUndefinedDeep({
        event: `task.${outboxItem.action}`,
        sentAt: new Date().toISOString(),
        source: "focusflow",
        secret: settings.webhookSecret || undefined,
        task: outboxItem
      });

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
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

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
        inFlightWebhookIdsRef.current.delete(flightKey);
      }
    });

    const deleteCandidates = pendingDeletes.filter(
      (d) => !d.webhookSent && !inFlightWebhookIdsRef.current.has(d.ackKey)
    );

    deleteCandidates.forEach(async (tombstone) => {
      inFlightWebhookIdsRef.current.add(tombstone.ackKey);
      const payload = cleanUndefinedDeep({
        event: "task.delete",
        sentAt: new Date().toISOString(),
        source: "focusflow",
        secret: settings.webhookSecret || undefined,
        task: buildDeleteOutboxPayload(tombstone, settings)
      });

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
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const currentDeletes = pendingDeletesRef.current || [];
        const nextDeletes = settings.bridgeEnabled
          ? currentDeletes.map((d) =>
              d.ackKey === tombstone.ackKey ? { ...d, webhookSent: true } : d
            )
          : currentDeletes.filter((d) => d.ackKey !== tombstone.ackKey);
        pendingDeletesRef.current = nextDeletes;
        writeLocalJson(IOS_PENDING_DELETES_STORAGE_KEY, nextDeletes);
        setPendingDeletes(nextDeletes);
        persistPendingDeletesToUserDoc(nextDeletes);
      } catch {
      } finally {
        inFlightWebhookIdsRef.current.delete(tombstone.ackKey);
      }
    });
  }, [tasks, pendingDeletes, settings, tasksRef, setTasks, persistPendingDeletesToUserDoc]);

  // Centrale Diff- & Tombstone-Reconciler voor FocusFlow -> iOS mutaties
  const reconcileTasksChange = useCallback(
    (prevTasksInput, rawNextTasksInput) => {
      const prevList = Array.isArray(prevTasksInput) ? prevTasksInput : [];
      const nextList = Array.isArray(rawNextTasksInput) ? rawNextTasksInput : [];

      const prevById = new Map(prevList.map((t) => [t.id, t]));
      const nextIds = new Set(nextList.map((t) => t.id));
      const nowIso = new Date().toISOString();

      let nextDeletes = [...(pendingDeletesRef.current || [])];
      let deletesChanged = false;
      let anyEnabledSync = false;

      const queueDeleteForTask = (sourceTask) => {
        const deleteSeq = Date.now() + Math.floor(Math.random() * 1000);
        const filtered = nextDeletes.filter((d) => d.id !== sourceTask.id);
        filtered.push({
          id: sourceTask.id,
          ackKey: `${sourceTask.id}@del_${deleteSeq}`,
          deleteSeq,
          title: sourceTask.title || "",
          project: sourceTask.project || "werk",
          queuedAt: nowIso,
          webhookSent: false
        });
        nextDeletes = filtered.slice(-MAX_PENDING_DELETES);
        deletesChanged = true;
      };

      const cancelPendingDeleteForTask = (taskId) => {
        const beforeLen = nextDeletes.length;
        nextDeletes = nextDeletes.filter((d) => d.id !== taskId);
        if (nextDeletes.length !== beforeLen) {
          deletesChanged = true;
          return true;
        }
        return false;
      };

      for (const prevTask of prevList) {
        if (!nextIds.has(prevTask.id) && prevTask.iosSync?.enabled) {
          queueDeleteForTask(prevTask);
        }
      }

      const reconciledTasks = nextList.map((rawTask) => {
        const forceRequeue = Boolean(rawTask?._forceIosRequeue);
        const cleanTask = { ...rawTask };
        delete cleanTask._forceIosRequeue;

        const prevTask = prevById.get(cleanTask.id);
        const nextMeta = normalizeIosSyncMeta(cleanTask.iosSync);

        if (!prevTask) {
          const hadPendingDelete = cancelPendingDeleteForTask(cleanTask.id);
          if (!nextMeta.enabled) {
            return { ...cleanTask, iosSync: nextMeta };
          }
          anyEnabledSync = true;
          if (hadPendingDelete || nextMeta.lastSyncedAt || nextMeta.lastSyncedVersion > 0) {
            const bumpedVersion = Math.max(nextMeta.syncVersion || 1, 1) + 1;
            return {
              ...cleanTask,
              iosSync: {
                ...nextMeta,
                enabled: true,
                status: cleanTask.status === "done" ? "pending_complete" : "pending_update",
                syncVersion: bumpedVersion,
                queuedAt: nowIso,
                lastError: null
              }
            };
          }
          return {
            ...cleanTask,
            iosSync: {
              ...nextMeta,
              enabled: true,
              status: isPendingIosStatus(nextMeta.status) ? nextMeta.status : "pending_create",
              syncVersion: Math.max(1, nextMeta.syncVersion || 1),
              queuedAt: nextMeta.queuedAt || nowIso,
              lastError: null
            }
          };
        }

        const prevMeta = normalizeIosSyncMeta(prevTask.iosSync);

        if (!prevMeta.enabled && !nextMeta.enabled) {
          return { ...cleanTask, iosSync: nextMeta };
        }

        if (prevMeta.enabled && !nextMeta.enabled) {
          queueDeleteForTask(prevTask);
          return {
            ...cleanTask,
            iosSync: {
              ...prevMeta,
              enabled: false,
              status: "idle",
              lastError: null
            }
          };
        }

        anyEnabledSync = true;
        const hadPendingDelete = cancelPendingDeleteForTask(cleanTask.id);
        const baseVersion = Math.max(prevMeta.syncVersion || 0, nextMeta.syncVersion || 0);
        const wasEverSynced =
          Boolean(prevMeta.lastSyncedAt) ||
          (prevMeta.lastSyncedVersion || 0) > 0 ||
          prevMeta.status === "synced";

        if (!prevMeta.enabled || forceRequeue) {
          const nextStatus =
            !forceRequeue && (hadPendingDelete || wasEverSynced)
              ? cleanTask.status === "done"
                ? "pending_complete"
                : "pending_update"
              : "pending_create";
          return {
            ...cleanTask,
            iosSync: {
              ...prevMeta,
              ...nextMeta,
              enabled: true,
              status: nextStatus,
              origin: prevMeta.origin || "focusflow",
              syncVersion: baseVersion + 1,
              queuedAt: nowIso,
              lastError: null
            }
          };
        }

        const relevantChanged = hasIosRelevantTaskChanges(prevTask, cleanTask);
        if (!relevantChanged && prevMeta.status !== "error") {
          return {
            ...cleanTask,
            iosSync: prevMeta
          };
        }

        if (!wasEverSynced && prevMeta.status === "pending_create") {
          return {
            ...cleanTask,
            iosSync: {
              ...prevMeta,
              enabled: true,
              status: "pending_create",
              syncVersion: baseVersion + 1,
              queuedAt: nowIso,
              lastError: null
            }
          };
        }

        const nextStatus =
          cleanTask.status === "done" && prevTask.status !== "done"
            ? "pending_complete"
            : "pending_update";

        return {
          ...cleanTask,
          iosSync: {
            ...prevMeta,
            enabled: true,
            status: nextStatus,
            syncVersion: baseVersion + 1,
            queuedAt: nowIso,
            lastError: null
          }
        };
      });

      if (anyEnabledSync || deletesChanged) {
        ensureBridgeTokenInitialized();
      }

      if (deletesChanged) {
        pendingDeletesRef.current = nextDeletes;
        writeLocalJson(IOS_PENDING_DELETES_STORAGE_KEY, nextDeletes);
        setPendingDeletes(nextDeletes);
        persistPendingDeletesToUserDoc(nextDeletes);
      }

      return reconciledTasks;
    },
    [ensureBridgeTokenInitialized, persistPendingDeletesToUserDoc]
  );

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

      if (fbReady && FocusFlowFirebase && user) {
        const { db, doc, setDoc } = FocusFlowFirebase;
        const userDocRef = doc(db, "focusflow_users", user.uid);
        setDoc(
          userDocRef,
          { iosSyncSettings: cleanUndefinedDeep(normalized) },
          { merge: true }
        ).catch(() => {});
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

  const decorateEditedTask = useCallback((prevTask, editedTaskData, draftTaskState) => {
    const prevMeta = normalizeIosSyncMeta(prevTask?.iosSync);
    const draftMeta = normalizeIosSyncMeta(draftTaskState?.iosSync);
    return {
      ...editedTaskData,
      _forceIosRequeue: Boolean(draftTaskState?._forceIosRequeue),
      iosSync: {
        ...prevMeta,
        enabled: Boolean(draftMeta.enabled)
      }
    };
  }, []);

  const handleRetryTaskSync = useCallback(
    (taskId) => {
      const currentTasks = tasksRef.current || [];
      const nowIso = new Date().toISOString();
      const nextTasks = currentTasks.map((t) => {
        if (t.id !== taskId) return t;
        const meta = normalizeIosSyncMeta(t.iosSync);
        const wasEverSynced = Boolean(meta.lastSyncedAt) || (meta.lastSyncedVersion || 0) > 0;
        const retryStatus = !wasEverSynced
          ? "pending_create"
          : t.status === "done"
          ? "pending_complete"
          : "pending_update";
        return {
          ...t,
          iosSync: {
            ...meta,
            enabled: true,
            status: retryStatus,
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

  const pendingQueueCount = useMemo(() => {
    const taskCount = tasks.filter(
      (t) => t.iosSync?.enabled && isPendingIosStatus(t.iosSync.status)
    ).length;
    return taskCount + pendingDeletes.length;
  }, [tasks, pendingDeletes]);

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
    if (!fbReady || !FocusFlowFirebase || !user) {
      setBridgeTestState({
        status: "error",
        message: "Wacht op verbinding met Firebase / log eerst in."
      });
      return;
    }

    setBridgeTestState({ status: "testing", message: "Sync-brug testen..." });
    try {
      const { db, doc, setDoc } = FocusFlowFirebase;
      const bridgeRef = doc(db, FIRESTORE_BRIDGE_COLLECTION, token);
      const activePayloads = (tasksRef.current || [])
        .filter((t) => t.iosSync?.enabled && isPendingIosStatus(t.iosSync.status))
        .map((t) => buildOutboxTaskPayload(t, settingsDraft));
      const deletePayloads = (pendingDeletesRef.current || []).map((d) =>
        buildDeleteOutboxPayload(d, settingsDraft)
      );
      const combinedPayloads = [...activePayloads, ...deletePayloads];

      await setDoc(
        bridgeRef,
        {
          outboxJson: JSON.stringify(combinedPayloads),
          pendingCount: combinedPayloads.length,
          bridgeConfigJson: JSON.stringify({
            watchedLists: getWatchedListsForSettings(settingsDraft),
            appBaseUrl: resolveAppBaseUrl(settingsDraft.appBaseUrl),
            linkPlacement: settingsDraft.linkPlacement || "url_field"
          }),
          updatedAt: new Date().toISOString()
        },
        { merge: true }
      );

      const res = await fetch(getBridgeRestGetUrl(token), { method: "GET" });
      if (res.status === 403 || res.status === 401) {
        setBridgeTestState({
          status: "rules_needed",
          message:
            "Firestore blokkeert toegang nog (403). Voeg eenmalig onderstaande regel toe in je Firebase Firestore Rules."
        });
        return;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      setBridgeTestState({
        status: "ok",
        message: `2-weg verbinding geslaagd! (${combinedPayloads.length} wachtend voor iPhone).`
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
            ackKey: "t-test-ios@1",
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
            isCompleted: false,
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
  }, [settingsDraft, settings.webhookSecret]);

  return {
    settings,
    pendingDeletes,
    processedInboxHistory,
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
    decorateEditedTask,
    reconcileTasksChange
  };
}

export {
  normalizeIosSyncMeta,
  normalizeTaskIosSync,
  markdownToPlainReminderNotes,
  buildScriptableCode,
  useIosSyncController,
  IosSyncMenuButton,
  IosSyncNewTaskToggle,
  IosSyncEditTaskToggle,
  IosSyncTaskBadge,
  IosSyncSettingsModal,
  IosDeviceIcon
};
