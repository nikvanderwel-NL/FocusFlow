import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { getProjectLabel } from "./ui-icons.jsx";
import { FocusFlowFirebase } from "./firebase.js";

const IOS_SYNC_SETTINGS_STORAGE_KEY = "focusflow_ios_sync_settings_v1";
const IOS_NEW_TASK_DRAFT_STORAGE_KEY = "focusflow_ios_new_task_draft_v1";
const IOS_PENDING_DELETES_STORAGE_KEY = "focusflow_ios_pending_deletes_v1";
const FIRESTORE_PROJECT_ID = "focusflow-f4a6e";
const FIRESTORE_BRIDGE_COLLECTION = "focusflow_ios_bridges";
const DEFAULT_PUBLIC_APP_URL = "https://focusflow-theta-six.vercel.app/";
const MAX_PENDING_DELETES = 200;

const PENDING_TASK_STATUSES = ["pending_create", "pending_update", "pending_complete"];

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

// Parset zowel versie-acks ("t-123@2", "t-123@del_999") als legacy acks ("t-123")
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

function serializeAckedTokensSet(tokenSet) {
  const arr = Array.from(tokenSet).filter(Boolean);
  if (arr.length === 0) return "";
  return `|${arr.join("|")}|`;
}

function isPendingIosStatus(status) {
  return PENDING_TASK_STATUSES.includes(status);
}

function statusToActionType(status) {
  if (status === "pending_complete") return "complete";
  if (status === "pending_update") return "update";
  return "create";
}

function buildTaskAckKey(task) {
  const ver = Math.max(1, Number(task?.iosSync?.syncVersion) || 1);
  return `${task.id}@${ver}`;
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

function buildScriptableCode(bridgeToken = "") {
  const displayToken = bridgeToken || "PLAK_HIER_JE_FFB_SLEUTEL";
  return `// ============================================================================
// FocusFlow <-> iOS Herinneringen Sync (Stap 1 & 2: Aanmaken, Updaten, Afronden & Verwijderen)
// Draait stil op de achtergrond in de gratis app "Scriptable" via Apple Opdrachten
// ============================================================================

const BRIDGE_TOKEN = "${displayToken}";
const PROJECT_ID = "${FIRESTORE_PROJECT_ID}";

async function main() {
  const token = (BRIDGE_TOKEN || "").trim();
  if (!token || token.startsWith("PLAK_HIER")) {
    await notifyIfInApp(
      "Sleutel ontbreekt",
      "Plak eerst je geheime ffb_... Sync-sleutel uit FocusFlow op regel 6."
    );
    return;
  }

  const baseUrl =
    "https://firestore.googleapis.com/v1/projects/" +
    PROJECT_ID +
    "/databases/(default)/documents/${FIRESTORE_BRIDGE_COLLECTION}/" +
    encodeURIComponent(token);

  const patchUrl =
    baseUrl + "?updateMask.fieldPaths=ackedIds&updateMask.fieldPaths=lastIosSyncAt";

  // 1. Haal wachtrij op uit Firestore
  const getReq = new Request(baseUrl);
  getReq.method = "GET";
  const doc = await getReq.loadJSON();

  if (doc && doc.error) {
    if (doc.error.code === 404) {
      await notifyIfInApp("Wachtrij leeg", "Er staan geen taken klaar in FocusFlow.");
      return;
    }
    throw new Error(doc.error.message || "Firestore fout (" + doc.error.code + ")");
  }

  if (!doc || !doc.fields) {
    await notifyIfInApp("Wachtrij leeg", "Geen openstaande taken gevonden.");
    return;
  }

  const rawOutbox =
    doc.fields.outboxJson && typeof doc.fields.outboxJson.stringValue === "string"
      ? doc.fields.outboxJson.stringValue
      : "[]";
  const rawAcked =
    doc.fields.ackedIds && typeof doc.fields.ackedIds.stringValue === "string"
      ? doc.fields.ackedIds.stringValue
      : "";

  let items = [];
  try {
    items = JSON.parse(rawOutbox);
  } catch (_) {
    items = [];
  }

  // Snelle exit (< 0,1s, vrijwel 0% batterij) wanneer wachtrij leeg is
  if (!Array.isArray(items) || items.length === 0) {
    await notifyIfInApp("Alles bijgewerkt", "Er staan geen wijzigingen in de wachtrij.");
    return;
  }

  const ackedSet = new Set(
    rawAcked
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean)
  );

  // 2. Lokale koppeltabel (FocusFlow-ID <-> Apple Reminder UUID)
  const fm = FileManager.local();
  const mapPath = fm.joinPath(fm.documentsDirectory(), "focusflow_ios_sync_map.json");
  let syncMap = {};
  if (fm.fileExists(mapPath)) {
    try {
      syncMap = JSON.parse(fm.readString(mapPath)) || {};
    } catch (_) {
      syncMap = {};
    }
  }

  const calendarCache = {};
  const remindersByCalTitle = {};
  let allRemindersFallback = null;

  async function resolveCalendar(listName) {
    const cleanName = (listName || "FocusFlow").trim();
    if (calendarCache[cleanName]) return calendarCache[cleanName];
    let cal = null;
    try {
      cal = await Calendar.forRemindersByTitle(cleanName);
    } catch (_) {
      cal = null;
    }
    if (!cal) {
      cal = await Calendar.defaultForReminders();
    }
    calendarCache[cleanName] = cal;
    return cal;
  }

  async function getRemindersForCalendar(cal) {
    const key = cal && cal.title ? cal.title : "__default__";
    if (!remindersByCalTitle[key]) {
      remindersByCalTitle[key] = await Reminder.all([cal]);
    }
    return remindersByCalTitle[key];
  }

  function matchesTaskLink(rem, taskId) {
    if (!rem || !rem.notes || !taskId) return false;
    return rem.notes.includes("?task=" + encodeURIComponent(taskId)) || rem.notes.includes("?task=" + taskId);
  }

  async function findExistingReminder(item, mapEntry, targetCal) {
    const targetId = mapEntry && mapEntry.reminderId ? mapEntry.reminderId : null;
    const calsToCheck = [targetCal];
    if (mapEntry && mapEntry.listName && (!targetCal || mapEntry.listName !== targetCal.title)) {
      const prevCal = await resolveCalendar(mapEntry.listName);
      if (prevCal && (!targetCal || prevCal.title !== targetCal.title)) {
        calsToCheck.push(prevCal);
      }
    }

    for (const cal of calsToCheck) {
      if (!cal) continue;
      const list = await getRemindersForCalendar(cal);
      if (targetId) {
        const byId = list.find((r) => r.identifier === targetId);
        if (byId) return byId;
      }
      const byLink = list.find((r) => matchesTaskLink(r, item.id));
      if (byLink) return byLink;
    }

    // Fallback als herinnering op iPhone handmatig naar een andere lijst was verplaatst
    if (targetId || item.action !== "create") {
      if (!allRemindersFallback) {
        allRemindersFallback = await Reminder.all();
      }
      if (targetId) {
        const byIdGlobal = allRemindersFallback.find((r) => r.identifier === targetId);
        if (byIdGlobal) return byIdGlobal;
      }
      const byLinkGlobal = allRemindersFallback.find((r) => matchesTaskLink(r, item.id));
      if (byLinkGlobal) return byLinkGlobal;
    }

    return null;
  }

  function applyFieldsToReminder(rem, item, targetCal) {
    if (targetCal) rem.calendar = targetCal;
    rem.title = item.title || "FocusFlow taak";

    const noteParts = [];
    if (item.notes && item.notes.trim()) {
      noteParts.push(item.notes.trim());
    }
    if (item.deepLink) {
      noteParts.push(item.deepLink);
    }
    rem.notes = noteParts.join("\\n\\n");

    if (item.hasDueDate && item.dueDate) {
      const [y, m, d] = item.dueDate.split("-").map(Number);
      let hr = 9;
      let min = 0;
      if (item.dueDateIso && item.dueDateIso.includes("T")) {
        const timePart = item.dueDateIso.split("T")[1] || "09:00";
        const [th, tm] = timePart.split(":").map(Number);
        if (!Number.isNaN(th)) hr = th;
        if (!Number.isNaN(tm)) min = tm;
      }
      rem.dueDateIncludesTime = Boolean(item.hasAlertTime);
      rem.dueDate = new Date(y, m - 1, d, hr, min, 0);
    } else {
      rem.dueDate = null;
    }

    rem.isCompleted = Boolean(item.isCompleted);
  }

  let createdCount = 0;
  let updatedCount = 0;
  let deletedCount = 0;
  let needsAckPatch = false;
  let mapChanged = false;

  for (const item of items) {
    if (!item || !item.id) continue;
    const ackKey = item.ackKey || item.id;
    if (ackedSet.has(ackKey)) continue;

    const existingEntry = syncMap[item.id] || null;
    const action = item.action || "create";

    // A. VERWIJDEREN (stil op de achtergrond zonder pop-up)
    if (action === "delete") {
      if (existingEntry && existingEntry.deletedAckKey === ackKey) {
        ackedSet.add(ackKey);
        needsAckPatch = true;
        continue;
      }
      const targetCal = await resolveCalendar(item.listName);
      const found = await findExistingReminder(item, existingEntry, targetCal);
      if (found) {
        await found.remove();
        // Verwijder ook uit lokale geheugencache van deze run
        const calKey = found.calendar && found.calendar.title ? found.calendar.title : null;
        if (calKey && remindersByCalTitle[calKey]) {
          remindersByCalTitle[calKey] = remindersByCalTitle[calKey].filter(
            (r) => r.identifier !== found.identifier
          );
        }
        if (allRemindersFallback) {
          allRemindersFallback = allRemindersFallback.filter(
            (r) => r.identifier !== found.identifier
          );
        }
        deletedCount += 1;
      }
      syncMap[item.id] = {
        reminderId: null,
        listName: item.listName || "FocusFlow",
        deleted: true,
        deletedAckKey: ackKey,
        syncedAt: new Date().toISOString()
      };
      mapChanged = true;
      ackedSet.add(ackKey);
      needsAckPatch = true;
      continue;
    }

    // B. AANMAKEN / UPDATEN / VOLTOOIEN / HEROPENEN
    const itemVersion = Number(item.syncVersion) || 1;
    if (existingEntry && !existingEntry.deleted && existingEntry.syncVersion === itemVersion) {
      ackedSet.add(ackKey);
      needsAckPatch = true;
      continue;
    }

    const targetCal = await resolveCalendar(item.listName);
    let rem = await findExistingReminder(item, existingEntry, targetCal);

    if (!rem) {
      // Als een taak op FocusFlow al is afgevinkt maar op iOS al handmatig weggegooid was: maak geen spook-taak aan
      if (action === "complete" && Boolean(item.isCompleted)) {
        syncMap[item.id] = {
          reminderId: null,
          listName: targetCal ? targetCal.title : item.listName || "FocusFlow",
          syncVersion: itemVersion,
          deleted: false,
          syncedAt: new Date().toISOString()
        };
        mapChanged = true;
        ackedSet.add(ackKey);
        needsAckPatch = true;
        continue;
      }
      rem = new Reminder();
      applyFieldsToReminder(rem, item, targetCal);
      await rem.save();
      if (targetCal && remindersByCalTitle[targetCal.title]) {
        remindersByCalTitle[targetCal.title].push(rem);
      }
      createdCount += 1;
    } else {
      applyFieldsToReminder(rem, item, targetCal);
      await rem.save();
      updatedCount += 1;
    }

    syncMap[item.id] = {
      reminderId: rem.identifier || null,
      listName: targetCal ? targetCal.title : item.listName || "FocusFlow",
      syncVersion: itemVersion,
      deleted: false,
      syncedAt: new Date().toISOString()
    };
    mapChanged = true;
    ackedSet.add(ackKey);
    needsAckPatch = true;
  }

  if (mapChanged) {
    fm.writeString(mapPath, JSON.stringify(syncMap, null, 2));
  }

  // 3. Bevestig alle verwerkte mutaties in één PATCH terug naar FocusFlow
  if (needsAckPatch) {
    const mergedAckedStr = "|" + Array.from(ackedSet).join("|") + "|";
    const patchReq = new Request(patchUrl);
    patchReq.method = "PATCH";
    patchReq.headers = { "Content-Type": "application/json" };
    patchReq.body = JSON.stringify({
      fields: {
        ackedIds: { stringValue: mergedAckedStr },
        lastIosSyncAt: { stringValue: new Date().toISOString() }
      }
    });
    await patchReq.loadJSON();
  }

  const parts = [];
  if (createdCount > 0) parts.push(createdCount + " aangemaakt");
  if (updatedCount > 0) parts.push(updatedCount + " bijgewerkt");
  if (deletedCount > 0) parts.push(deletedCount + " verwijderd");
  const summary = parts.length > 0 ? parts.join(", ") + "." : "Geen nieuwe wijzigingen.";

  Script.setShortcutOutput(summary);
  await notifyIfInApp("FocusFlow Sync geslaagd ✓", summary);
}

async function notifyIfInApp(title, message) {
  if (config.runsInApp) {
    const alert = new Alert();
    alert.title = title;
    alert.message = message;
    alert.addAction("OK");
    await alert.presentAlert();
  }
}

try {
  await main();
} catch (err) {
  const msg = err && err.message ? err.message : String(err);
  console.error("FocusFlow Sync fout: " + msg);
  await notifyIfInApp("FocusFlow Sync fout", msg);
} finally {
  Script.complete();
}`;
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

  let statusSubtext = "Zet deze taak in iOS Herinneringen en houd wijzigingen synchroon";
  if (meta.enabled) {
    if (willRequeue || meta.status === "pending_create") {
      statusSubtext = "Staat in de wachtrij om aangemaakt te worden op je iPhone";
    } else if (meta.status === "pending_update") {
      statusSubtext = "Wijziging staat klaar in de wachtrij voor je iPhone";
    } else if (meta.status === "pending_complete") {
      statusSubtext = "Afronding staat klaar in de wachtrij voor je iPhone";
    } else if (meta.status === "synced") {
      statusSubtext =
        "Gesynchroniseerd met iOS • Uitzetten verwijdert de herinnering ook van je iPhone";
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
        title="Gesynchroniseerd met iOS Herinneringen"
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
  const scriptableSnippet = buildScriptableCode(token);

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
              {pendingQueueCount} {pendingQueueCount === 1 ? "actie" : "acties"} in wachtrij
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
              { id: "setup", label: "1. Instellingen & Wachtrij" },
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
                    Cloud Sync-Wachtrij (Firestore Brug)
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Synchroniseert aanmaken, wijzigen, voltooien en verwijderen veilig naar je iPhone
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
                  Scriptable + 1-Blokje Apple Opdracht (Stap 1 &amp; 2 actief)
                </div>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                  <li>
                    Open de gratis app <strong>Scriptable</strong> op je iPhone en vervang de code in{" "}
                    <strong>FocusFlow Sync</strong> door onderstaand script (jouw Sync-sleutel staat
                    er al in ingevuld).
                  </li>
                  <li>
                    Maak in Apple <strong>Opdrachten</strong> één opdracht met het blok{" "}
                    <strong>Scriptable → Voer script uit (FocusFlow Sync)</strong> (zet{" "}
                    <em>Voer uit in app</em> en <em>Toon bij uitvoeren</em> uit).
                  </li>
                  <li>
                    Koppel die opdracht onder <strong>Automatisering</strong> aan{" "}
                    <em>Wanneer Herinneringen wordt geopend</em> (op <strong>Voer direct uit</strong>).
                  </li>
                </ol>
              </div>

              <div className="space-y-2 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    Volledig Scriptable-script (incl. jouw sleutel)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyHelper("scriptable", scriptableSnippet)}
                    className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1 font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/60 dark:text-sky-300"
                  >
                    {copiedField === "scriptable" ? "✓ Script gekopieerd" : "Kopieer Scriptable-code"}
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
                  Wordt onderaan de notitie van je iOS-herinnering gezet zodat je met één tik de
                  taak in FocusFlow opent.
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
  const [pendingDeletes, setPendingDeletes] = useState(() =>
    normalizePendingDeletes(readLocalJson(IOS_PENDING_DELETES_STORAGE_KEY, []))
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

  const pendingDeletesRef = useRef(pendingDeletes);
  useEffect(() => {
    pendingDeletesRef.current = pendingDeletes;
    writeLocalJson(IOS_PENDING_DELETES_STORAGE_KEY, pendingDeletes);
  }, [pendingDeletes]);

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

  const persistPendingDeletesToUserDoc = useCallback(
    (nextDeletes) => {
      if (!fbReady || !FocusFlowFirebase || !user) return;
      const { db, doc, setDoc } = FocusFlowFirebase;
      setDoc(
        doc(db, "focusflow_users", user.uid),
        { iosSyncPendingDeletes: nextDeletes },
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

  // 2. Haal opgeslagen iosSyncSettings & iosSyncPendingDeletes eenmalig op uit focusflow_users/{uid}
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
          setDoc(userDocRef, { iosSyncSettings: settingsRef.current }, { merge: true }).catch(
            () => {}
          );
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
          { iosSyncSettings: autoSettings },
          { merge: true }
        ).catch(() => {});
      }
    }
  }, [fbReady, user]);

  // Helper om bevestigde ack-tokens (versie-acks & delete-acks) toe te passen op taken + tombstones
  const applyAckedTokens = useCallback(
    (parsedAcks) => {
      if (!parsedAcks || parsedAcks.rawTokens.size === 0) return false;
      const { maxVersionByTaskId, legacyTaskIds, deleteAckKeys } = parsedAcks;

      let changedAny = false;
      const nowIso = new Date().toISOString();

      // A. Ruim bevestigde verwijder-tombstones op
      const currentDeletes = pendingDeletesRef.current || [];
      if (currentDeletes.length > 0 && (deleteAckKeys.size > 0 || legacyTaskIds.size > 0)) {
        const remainingDeletes = currentDeletes.filter(
          (d) => !deleteAckKeys.has(d.ackKey) && !legacyTaskIds.has(d.id)
        );
        if (remainingDeletes.length !== currentDeletes.length) {
          pendingDeletesRef.current = remainingDeletes;
          writeLocalJson(IOS_PENDING_DELETES_STORAGE_KEY, remainingDeletes);
          setPendingDeletes(remainingDeletes);
          persistPendingDeletesToUserDoc(remainingDeletes);
          changedAny = true;
        }
      }

      // B. Werk bevestigde taken bij op basis van versie-matching
      const currentTasks = tasksRef.current || [];
      let tasksMutated = false;

      const nextTasks = currentTasks.map((t) => {
        if (!t.iosSync?.enabled) return t;
        const meta = normalizeIosSyncMeta(t.iosSync);
        const currentVer = Math.max(1, meta.syncVersion || 1);
        const ackedVer = maxVersionByTaskId.get(t.id) || 0;
        const hasLegacyAck = legacyTaskIds.has(t.id) && meta.status === "pending_create";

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

        // Als iPhone versie 2 bevestigde terwijl pc al op versie 3 zit: werk lastSyncedVersion bij, maar laat pending staan!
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

      if (tasksMutated) {
        tasksRef.current = nextTasks;
        writeLocalJson("focusflow_tasks_v3", nextTasks);
        setTasks(nextTasks);
        if (typeof callbacksRef.current.saveTasksToCloud === "function") {
          callbacksRef.current.saveTasksToCloud(nextTasks);
        }
        changedAny = true;
      }

      return changedAny;
    },
    [tasksRef, setTasks, persistPendingDeletesToUserDoc]
  );

  // 3. Luister realtime naar het Firestore Sync-brug document
  useEffect(() => {
    remoteBridgeStateRef.current = { loaded: false, outboxJson: null, ackedIds: "" };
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

        const parsedAcks = parseAckedTokens(remoteAckedStr);
        if (parsedAcks.rawTokens.size > 0) {
          applyAckedTokens(parsedAcks);
        }
        setBridgeLoaded(true);
      },
      (err) => {
        console.warn("iOS Sync-brug luisteren mislukt:", err?.message || err);
      }
    );

    return () => unsub();
  }, [fbReady, user, settings.bridgeEnabled, settings.bridgeToken, applyAckedTokens]);

  // 4. Synchroniseer alle openstaande mutaties (create/update/complete + delete-tombstones) naar Firestore
  useEffect(() => {
    if (!bridgeLoaded) return;
    if (!fbReady || !FocusFlowFirebase || !user) return;
    if (!settings.bridgeEnabled || !settings.bridgeToken) return;

    const { db, doc, setDoc } = FocusFlowFirebase;
    const bridgeRef = doc(db, FIRESTORE_BRIDGE_COLLECTION, settings.bridgeToken);

    const parsedAcks = parseAckedTokens(remoteBridgeStateRef.current.ackedIds);

    // Verwerk eerst eventuele openstaande acks voordat we de outbox bijwerken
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

    if (hasUnappliedTaskAck || hasUnappliedDeleteAck) {
      applyAckedTokens(parsedAcks);
      return;
    }

    const activePayloads = tasks
      .filter((t) => t.iosSync?.enabled && isPendingIosStatus(t.iosSync.status))
      .map((t) => buildOutboxTaskPayload(t, settings));

    const deletePayloads = pendingDeletes.map((d) => buildDeleteOutboxPayload(d, settings));

    const combinedPayloads = [...activePayloads, ...deletePayloads];
    const nextOutboxJson = JSON.stringify(combinedPayloads);
    const activeAckKeys = new Set(combinedPayloads.map((p) => p.ackKey));

    // Bewaar alleen ack-tokens die nog steeds in de huidige outbox staan
    const remainingAckTokens = new Set(
      Array.from(parsedAcks.rawTokens).filter((tok) => activeAckKeys.has(tok))
    );
    const nextAckedStr = serializeAckedTokensSet(remainingAckTokens);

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
        pendingCount: combinedPayloads.length,
        updatedAt: new Date().toISOString()
      },
      { merge: true }
    ).catch((err) => {
      console.warn("Kon iOS Sync-wachtrij niet bijwerken:", err?.message || err);
    });
  }, [bridgeLoaded, fbReady, user, tasks, pendingDeletes, settings, applyAckedTokens]);

  // 5. Optionele directe uitgaande Webhook voor create, update, complete & delete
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
      const payload = {
        event: `task.${outboxItem.action}`,
        sentAt: new Date().toISOString(),
        source: "focusflow",
        secret: settings.webhookSecret || undefined,
        task: outboxItem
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
      const payload = {
        event: "task.delete",
        sentAt: new Date().toISOString(),
        source: "focusflow",
        secret: settings.webhookSecret || undefined,
        task: buildDeleteOutboxPayload(tombstone, settings)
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
        // Bij fout laten we tombstone staan
      } finally {
        inFlightWebhookIdsRef.current.delete(tombstone.ackKey);
      }
    });
  }, [tasks, pendingDeletes, settings, tasksRef, setTasks, persistPendingDeletesToUserDoc]);

  // Centrale Diff- & Tombstone-Reconciler voor ALLE taakmutaties in FocusFlow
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

      // 1. Detecteer volledig verwijderde taken die iOS-sync aan hadden staan
      for (const prevTask of prevList) {
        if (!nextIds.has(prevTask.id) && prevTask.iosSync?.enabled) {
          queueDeleteForTask(prevTask);
        }
      }

      // 2. Evalueer alle taken in de nieuwe lijst
      const reconciledTasks = nextList.map((rawTask) => {
        const forceRequeue = Boolean(rawTask?._forceIosRequeue);
        const cleanTask = { ...rawTask };
        delete cleanTask._forceIosRequeue;

        const prevTask = prevById.get(cleanTask.id);
        const nextMeta = normalizeIosSyncMeta(cleanTask.iosSync);

        // Nieuwe taak (bijv. vanuit Nieuwe taak of Undo na aanmaken)
        if (!prevTask) {
          const hadPendingDelete = cancelPendingDeleteForTask(cleanTask.id);
          if (!nextMeta.enabled) {
            return { ...cleanTask, iosSync: nextMeta };
          }
          anyEnabledSync = true;
          // Als de taak terugkomt via Undo nadat hij net verwijderd was, gebruik pending_update (upsert op iOS)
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

        // Geval A: Sync stond uit en blijft uit
        if (!prevMeta.enabled && !nextMeta.enabled) {
          return { ...cleanTask, iosSync: nextMeta };
        }

        // Geval B: Sync stond AAN en wordt nu UIT gezet -> verwijder ook van iPhone!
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

        // Vanaf hier geldt: nextMeta.enabled === true
        anyEnabledSync = true;
        const hadPendingDelete = cancelPendingDeleteForTask(cleanTask.id);
        const baseVersion = Math.max(prevMeta.syncVersion || 0, nextMeta.syncVersion || 0);
        const wasEverSynced =
          Boolean(prevMeta.lastSyncedAt) ||
          (prevMeta.lastSyncedVersion || 0) > 0 ||
          prevMeta.status === "synced";

        // Geval C: Sync stond UIT en wordt nu AAN gezet (of geforceerd opnieuw aangeboden)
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

        // Geval D: Sync stond AAN en blijft AAN -> controleer op iOS-relevante wijzigingen
        const relevantChanged = hasIosRelevantTaskChanges(prevTask, cleanTask);
        if (!relevantChanged && prevMeta.status !== "error") {
          return {
            ...cleanTask,
            iosSync: prevMeta
          };
        }

        // Als de taak nog nooit op iOS was aangemaakt, houd op pending_create maar hoog versie op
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

  // Geeft enkel de gewenste enabled-staat en eventuele forceRequeue door aan reconcileTasksChange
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
          ackedIds: remoteBridgeStateRef.current.ackedIds || "",
          pendingCount: combinedPayloads.length,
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
        message: `Verbinding geslaagd! iPhone kan de wachtrij lezen (${combinedPayloads.length} wachtend).`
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
  }, [settingsDraft]);

  return {
    settings,
    pendingDeletes,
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
