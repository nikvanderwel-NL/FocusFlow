const FIRESTORE_PROJECT_ID = "focusflow-f4a6e";
const FIRESTORE_BRIDGE_COLLECTION = "focusflow_ios_bridges";
const DEFAULT_PUBLIC_APP_URL = "https://focusflow-theta-six.vercel.app/";

export function resolveIosAppBaseUrl(customBaseUrl = "") {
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

export function buildScriptableCode(
  bridgeToken = "",
  watchedLists = ["FocusFlow"],
  customAppBaseUrl = "",
  defaultLinkPlacement = "url_field"
) {
  const displayToken = bridgeToken || "PLAK_HIER_JE_FFB_SLEUTEL";
  const fallbackWatchedLists = JSON.stringify(
    Array.isArray(watchedLists) && watchedLists.length > 0 ? watchedLists : ["FocusFlow"]
  );
  const fallbackBaseUrl = resolveIosAppBaseUrl(customAppBaseUrl);
  const fallbackLinkPlacement = defaultLinkPlacement === "notes" ? "notes" : "url_field";

  return `// ============================================================================
// FocusFlow <-> iOS Herinneringen 2-Weg Sync (Stap 1, 2 & 3)
// - FocusFlow -> iOS: aanmaken, bijwerken, voltooien, heropenen & stil verwijderen
// - iOS -> FocusFlow: nieuwe herinneringen, afvinken, heropenen, wijzigen & verwijderen
// - URL-vakje ondersteuning via Scriptable -> Apple Opdrachten (Bewerk herinnering)
// ============================================================================

const BRIDGE_TOKEN = "${displayToken}";
const PROJECT_ID = "${FIRESTORE_PROJECT_ID}";
const DEFAULT_WATCHED_LISTS = ${fallbackWatchedLists};
const DEFAULT_APP_BASE_URL = "${fallbackBaseUrl}";
const DEFAULT_LINK_PLACEMENT = "${fallbackLinkPlacement}";

async function main() {
  const token = (BRIDGE_TOKEN || "").trim();
  if (!token || token.startsWith("PLAK_HIER")) {
    await notifyIfInApp(
      "Sleutel ontbreekt",
      "Plak eerst je geheime ffb_... Sync-sleutel uit FocusFlow op regel 7."
    );
    return;
  }

  const baseUrl =
    "https://firestore.googleapis.com/v1/projects/" +
    PROJECT_ID +
    "/databases/(default)/documents/${FIRESTORE_BRIDGE_COLLECTION}/" +
    encodeURIComponent(token);

  const patchUrl =
    baseUrl +
    "?updateMask.fieldPaths=ackedIds&updateMask.fieldPaths=inboxJson&updateMask.fieldPaths=lastIosSyncAt";

  // 1. Haal het bridge-document op uit Firestore
  const getReq = new Request(baseUrl);
  getReq.method = "GET";
  const doc = await getReq.loadJSON();

  if (doc && doc.error && doc.error.code !== 404) {
    throw new Error(doc.error.message || "Firestore fout (" + doc.error.code + ")");
  }

  const fields = (doc && doc.fields) || {};
  const rawOutbox =
    fields.outboxJson && typeof fields.outboxJson.stringValue === "string"
      ? fields.outboxJson.stringValue
      : "[]";
  const rawAcked =
    fields.ackedIds && typeof fields.ackedIds.stringValue === "string"
      ? fields.ackedIds.stringValue
      : "";
  const rawInbox =
    fields.inboxJson && typeof fields.inboxJson.stringValue === "string"
      ? fields.inboxJson.stringValue
      : "[]";
  const rawProcessedInbox =
    fields.processedInboxIds && typeof fields.processedInboxIds.stringValue === "string"
      ? fields.processedInboxIds.stringValue
      : "";
  const rawBridgeConfig =
    fields.bridgeConfigJson && typeof fields.bridgeConfigJson.stringValue === "string"
      ? fields.bridgeConfigJson.stringValue
      : "";

  let watchedListNames = DEFAULT_WATCHED_LISTS;
  let appBaseUrl = DEFAULT_APP_BASE_URL;
  let linkPlacement = DEFAULT_LINK_PLACEMENT;
  if (rawBridgeConfig) {
    try {
      const cfg = JSON.parse(rawBridgeConfig);
      if (Array.isArray(cfg.watchedLists) && cfg.watchedLists.length > 0) {
        watchedListNames = cfg.watchedLists;
      }
      if (typeof cfg.appBaseUrl === "string" && cfg.appBaseUrl.startsWith("http")) {
        appBaseUrl = cfg.appBaseUrl;
      }
      if (cfg.linkPlacement === "notes" || cfg.linkPlacement === "url_field") {
        linkPlacement = cfg.linkPlacement;
      }
    } catch (_) {}
  }
  const useUrlField = linkPlacement === "url_field";

  let outboxItems = [];
  try {
    outboxItems = JSON.parse(rawOutbox);
    if (!Array.isArray(outboxItems)) outboxItems = [];
  } catch (_) {
    outboxItems = [];
  }

  let existingInbox = [];
  try {
    existingInbox = JSON.parse(rawInbox);
    if (!Array.isArray(existingInbox)) existingInbox = [];
  } catch (_) {
    existingInbox = [];
  }

  const ackedSet = new Set(
    rawAcked
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const processedInboxSet = new Set(
    rawProcessedInbox
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean)
  );

  let needsBridgePatch = false;

  // Ruim inbox-events op die FocusFlow inmiddels bevestigd heeft
  let nextInbox = existingInbox.filter(
    (ev) => ev && ev.eventId && !processedInboxSet.has(ev.eventId)
  );
  if (nextInbox.length !== existingInbox.length) {
    needsBridgePatch = true;
  }

  // 2. Laad lokale koppeltabel (FocusFlow-ID <-> Apple Reminder UUID + snapshot)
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

  async function resolveCalendar(listName, allowDefaultFallback = true) {
    const cleanName = (listName || "FocusFlow").trim();
    if (Object.prototype.hasOwnProperty.call(calendarCache, cleanName)) {
      return calendarCache[cleanName];
    }
    let cal = null;
    try {
      cal = await Calendar.forRemindersByTitle(cleanName);
    } catch (_) {
      cal = null;
    }
    if (!cal && allowDefaultFallback) {
      cal = await Calendar.defaultForReminders();
    }
    calendarCache[cleanName] = cal;
    return cal;
  }

  async function getRemindersForCalendar(cal) {
    if (!cal) return [];
    const key = cal.title || "__default__";
    if (!remindersByCalTitle[key]) {
      remindersByCalTitle[key] = await Reminder.all([cal]);
    }
    return remindersByCalTitle[key];
  }

  function buildDeepLinkForTask(taskId) {
    const sep = appBaseUrl.includes("?") ? "&" : "?";
    return appBaseUrl + sep + "task=" + encodeURIComponent(String(taskId));
  }

  function extractTaskIdFromNotes(notesText) {
    if (!notesText || typeof notesText !== "string") return null;
    const match = notesText.match(/[?&]task=([A-Za-z0-9_-]+)/);
    return match && match[1] ? decodeURIComponent(match[1]) : null;
  }

  function extractCleanNotes(notesText) {
    if (!notesText || typeof notesText !== "string") return "";
    const lines = notesText.replace(/\\r\\n/g, "\\n").split("\\n");
    const kept = lines.filter(
      (line) => !/https?:\\/\\/[^\\s]*[?&]task=[A-Za-z0-9_%-]+/i.test(line.trim())
    );
    return kept.join("\\n").trim();
  }

  function toLocalYmd(dateObj) {
    if (!dateObj) return "";
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + d;
  }

  function buildReminderSnapshot(rem, listTitle) {
    return {
      title: String(rem.title || "").trim(),
      cleanNotes: extractCleanNotes(rem.notes || ""),
      dueDate: rem.dueDate ? toLocalYmd(rem.dueDate) : "",
      isCompleted: Boolean(rem.isCompleted),
      listName: listTitle || (rem.calendar ? rem.calendar.title : "FocusFlow")
    };
  }

  function matchesTaskLink(rem, taskId) {
    if (!rem || !rem.notes || !taskId) return false;
    return (
      rem.notes.includes("?task=" + encodeURIComponent(taskId)) ||
      rem.notes.includes("&task=" + encodeURIComponent(taskId)) ||
      rem.notes.includes("?task=" + taskId)
    );
  }

  async function findExistingReminder(item, mapEntry, targetCal) {
    const targetId = mapEntry && mapEntry.reminderId ? mapEntry.reminderId : null;
    const calsToCheck = [targetCal];
    if (mapEntry && mapEntry.listName && (!targetCal || mapEntry.listName !== targetCal.title)) {
      const prevCal = await resolveCalendar(mapEntry.listName, false);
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

  const urlUpdatesById = {};
  function queueUrlUpdate(taskId, title, listName, url) {
    if (!useUrlField || !url || !title) return;
    const key = String(taskId || title);
    urlUpdatesById[key] = {
      id: String(taskId || ""),
      title: String(title || "").trim(),
      listName: String(listName || "FocusFlow").trim(),
      url: String(url)
    };
  }

  function applyFieldsToReminder(rem, item, targetCal) {
    if (targetCal) rem.calendar = targetCal;
    rem.title = item.title || "FocusFlow taak";

    const cleanNoteText = item.notes && item.notes.trim() ? item.notes.trim() : "";
    const link = item.deepLink || buildDeepLinkForTask(item.id);
    if (useUrlField) {
      rem.notes = cleanNoteText;
      try {
        if (link && "url" in rem) rem.url = link;
      } catch (_) {}
    } else {
      const noteParts = [];
      if (cleanNoteText) {
        noteParts.push(cleanNoteText);
      }
      if (link) {
        noteParts.push(link);
      }
      rem.notes = noteParts.join("\\n\\n");
    }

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
    return link;
  }

  let createdOnIosCount = 0;
  let updatedOnIosCount = 0;
  let deletedOnIosCount = 0;
  let pushedToFocusFlowCount = 0;
  let mapChanged = false;
  const touchedByOutboxTaskIds = new Set();

  // ==========================================================================
  // STAP A: Verwerk FocusFlow -> iOS mutaties (outboxJson)
  // ==========================================================================
  for (const item of outboxItems) {
    if (!item || !item.id) continue;
    const ackKey = item.ackKey || item.id;
    if (ackedSet.has(ackKey)) continue;

    touchedByOutboxTaskIds.add(item.id);
    const existingEntry = syncMap[item.id] || null;
    const action = item.action || "create";
    const nowIso = new Date().toISOString();

    if (action === "delete") {
      if (existingEntry && existingEntry.deletedAckKey === ackKey) {
        ackedSet.add(ackKey);
        needsBridgePatch = true;
        continue;
      }
      const targetCal = await resolveCalendar(item.listName, true);
      const found = await findExistingReminder(item, existingEntry, targetCal);
      if (found) {
        await found.remove();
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
        deletedOnIosCount += 1;
      }
      syncMap[item.id] = {
        reminderId: null,
        listName: item.listName || "FocusFlow",
        deleted: true,
        deletedAckKey: ackKey,
        snapshot: null,
        syncedAt: nowIso
      };
      nextInbox = nextInbox.filter((ev) => ev.taskId !== item.id);
      mapChanged = true;
      ackedSet.add(ackKey);
      needsBridgePatch = true;
      continue;
    }

    const itemVersion = Number(item.syncVersion) || 1;
    if (existingEntry && !existingEntry.deleted && existingEntry.syncVersion === itemVersion) {
      ackedSet.add(ackKey);
      needsBridgePatch = true;
      continue;
    }

    const targetCal = await resolveCalendar(item.listName, true);
    let rem = await findExistingReminder(item, existingEntry, targetCal);

    let appliedLink = "";
    if (!rem) {
      if (action === "complete" && Boolean(item.isCompleted)) {
        syncMap[item.id] = {
          reminderId: null,
          listName: targetCal ? targetCal.title : item.listName || "FocusFlow",
          syncVersion: itemVersion,
          deleted: true,
          snapshot: null,
          syncedAt: nowIso
        };
        mapChanged = true;
        ackedSet.add(ackKey);
        needsBridgePatch = true;
        continue;
      }
      rem = new Reminder();
      appliedLink = applyFieldsToReminder(rem, item, targetCal);
      await rem.save();
      if (targetCal && remindersByCalTitle[targetCal.title]) {
        remindersByCalTitle[targetCal.title].push(rem);
      }
      createdOnIosCount += 1;
    } else {
      appliedLink = applyFieldsToReminder(rem, item, targetCal);
      await rem.save();
      updatedOnIosCount += 1;
    }

    const listTitle = targetCal ? targetCal.title : item.listName || "FocusFlow";
    if (useUrlField && appliedLink) {
      queueUrlUpdate(item.id, rem.title, listTitle, appliedLink);
    }
    syncMap[item.id] = {
      reminderId: rem.identifier || null,
      listName: listTitle,
      syncVersion: itemVersion,
      deleted: false,
      urlMigrated: useUrlField,
      iosEventSeq: (existingEntry && existingEntry.iosEventSeq) || 0,
      snapshot: buildReminderSnapshot(rem, listTitle),
      syncedAt: nowIso
    };
    mapChanged = true;
    ackedSet.add(ackKey);
    needsBridgePatch = true;
  }

  // ==========================================================================
  // STAP B: Scan gekoppelde iOS-lijst(en) voor iOS -> FocusFlow wijzigingen
  // ==========================================================================
  const reminderIdToTaskId = new Map();
  for (const [tId, entry] of Object.entries(syncMap)) {
    if (entry && !entry.deleted && entry.reminderId) {
      reminderIdToTaskId.set(entry.reminderId, tId);
    }
  }

  const seenLinkedTaskIds = new Set();
  const watchedListNameSet = new Set();

  for (const listName of watchedListNames) {
    const cal = await resolveCalendar(listName, false);
    if (!cal) continue;
    watchedListNameSet.add(cal.title);
    const reminders = await getRemindersForCalendar(cal);

    for (const rem of reminders) {
      const nowIso = new Date().toISOString();
      let taskId = rem.identifier ? reminderIdToTaskId.get(rem.identifier) : null;
      if (!taskId) {
        const linkedFromNotes = extractTaskIdFromNotes(rem.notes);
        if (linkedFromNotes) {
          taskId = linkedFromNotes;
        }
      }

      // 1. NIEUWE HERINNERING OP IOS -> Stuur naar FocusFlow!
      if (!taskId) {
        if (rem.isCompleted) continue;

        const newTaskId =
          "t-ios-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
        const deepLink = buildDeepLinkForTask(newTaskId);
        const cleanNotes = extractCleanNotes(rem.notes || "");
        if (useUrlField) {
          try {
            if ("url" in rem) {
              rem.url = deepLink;
              await rem.save();
            }
          } catch (_) {}
          queueUrlUpdate(newTaskId, rem.title || "Nieuwe iOS herinnering", cal.title, deepLink);
        } else {
          rem.notes = cleanNotes ? cleanNotes + "\\n\\n" + deepLink : deepLink;
          await rem.save();
        }

        const snap = buildReminderSnapshot(rem, cal.title);
        syncMap[newTaskId] = {
          reminderId: rem.identifier || null,
          listName: cal.title,
          syncVersion: 1,
          deleted: false,
          urlMigrated: useUrlField,
          iosEventSeq: 1,
          snapshot: snap,
          syncedAt: nowIso
        };
        if (rem.identifier) {
          reminderIdToTaskId.set(rem.identifier, newTaskId);
        }
        seenLinkedTaskIds.add(newTaskId);
        mapChanged = true;

        nextInbox.push({
          eventId: newTaskId + "@ios_create",
          action: "create_from_ios",
          taskId: newTaskId,
          reminderId: rem.identifier || null,
          title: snap.title || "Nieuwe iOS herinnering",
          notes: snap.cleanNotes,
          dueDate: snap.dueDate || null,
          listName: cal.title,
          createdAt: rem.creationDate ? rem.creationDate.toISOString() : nowIso
        });
        pushedToFocusFlowCount += 1;
        needsBridgePatch = true;
        continue;
      }

      seenLinkedTaskIds.add(taskId);
      if (touchedByOutboxTaskIds.has(taskId)) continue;

      // Migreer bestaande FocusFlow-link eenmalig van notitievakje naar officieel URL-vakje
      if (useUrlField && extractTaskIdFromNotes(rem.notes)) {
        const cleanedNotesOnly = extractCleanNotes(rem.notes || "");
        if (cleanedNotesOnly !== (rem.notes || "")) {
          rem.notes = cleanedNotesOnly;
          try {
            const migratedLink = buildDeepLinkForTask(taskId);
            if ("url" in rem) rem.url = migratedLink;
            queueUrlUpdate(taskId, rem.title, cal.title, migratedLink);
          } catch (_) {}
          await rem.save();
          if (syncMap[taskId]) {
            syncMap[taskId] = {
              ...syncMap[taskId],
              reminderId: rem.identifier || syncMap[taskId].reminderId,
              urlMigrated: true
            };
            mapChanged = true;
          }
        }
      }

      const entry = syncMap[taskId];
      const currSnap = buildReminderSnapshot(rem, cal.title);

      if (!entry || entry.deleted || !entry.snapshot) {
        const wasNewlyCompleted = Boolean(
          entry && !entry.deleted && !entry.snapshot && currSnap.isCompleted
        );
        const nextSeq = ((entry && entry.iosEventSeq) || 0) + 1;
        syncMap[taskId] = {
          reminderId: rem.identifier || (entry && entry.reminderId) || null,
          listName: cal.title,
          syncVersion: (entry && entry.syncVersion) || 1,
          deleted: false,
          iosEventSeq: nextSeq,
          snapshot: currSnap,
          syncedAt: nowIso
        };
        mapChanged = true;

        if (wasNewlyCompleted) {
          nextInbox = nextInbox.filter(
            (ev) => !(ev.taskId === taskId && ev.action === "update_from_ios")
          );
          nextInbox.push({
            eventId: taskId + "@ios_upd_" + Date.now() + "_" + nextSeq,
            action: "update_from_ios",
            taskId: taskId,
            reminderId: rem.identifier || null,
            changedFields: ["isCompleted"],
            title: currSnap.title,
            notes: currSnap.cleanNotes,
            dueDate: currSnap.dueDate || null,
            isCompleted: true,
            completedAt: rem.completionDate ? rem.completionDate.toISOString() : nowIso,
            listName: cal.title,
            updatedAt: nowIso
          });
          pushedToFocusFlowCount += 1;
          needsBridgePatch = true;
        }
        continue;
      }

      // 2. BESTAANDE GEKOPPELDE HERINNERING GEWIJZIGD OF AFGEVINKT OP IOS
      const prevSnap = entry.snapshot;
      const changedFields = [];
      if (currSnap.title && currSnap.title !== prevSnap.title) changedFields.push("title");
      if (currSnap.cleanNotes !== prevSnap.cleanNotes) changedFields.push("notes");
      if (currSnap.dueDate !== prevSnap.dueDate) changedFields.push("dueDate");
      if (currSnap.isCompleted !== prevSnap.isCompleted) changedFields.push("isCompleted");
      if (currSnap.listName !== prevSnap.listName) changedFields.push("listName");

      if (changedFields.length > 0) {
        const nextSeq = (entry.iosEventSeq || 0) + 1;
        syncMap[taskId] = {
          ...entry,
          reminderId: rem.identifier || entry.reminderId,
          listName: cal.title,
          iosEventSeq: nextSeq,
          snapshot: currSnap,
          syncedAt: nowIso
        };
        mapChanged = true;

        nextInbox = nextInbox.filter(
          (ev) => !(ev.taskId === taskId && ev.action === "update_from_ios")
        );
        nextInbox.push({
          eventId: taskId + "@ios_upd_" + Date.now() + "_" + nextSeq,
          action: "update_from_ios",
          taskId: taskId,
          reminderId: rem.identifier || null,
          changedFields: changedFields,
          title: currSnap.title,
          notes: currSnap.cleanNotes,
          dueDate: currSnap.dueDate || null,
          isCompleted: currSnap.isCompleted,
          completedAt:
            currSnap.isCompleted && rem.completionDate
              ? rem.completionDate.toISOString()
              : nowIso,
          listName: cal.title,
          updatedAt: nowIso
        });
        pushedToFocusFlowCount += 1;
        needsBridgePatch = true;
      }
    }
  }

  // 3. CONTROLEER OP OPENSTAANDE TAKEN DIE OP IOS VERWIJDERD ZIJN
  for (const [taskId, entry] of Object.entries(syncMap)) {
    if (!entry || entry.deleted) continue;
    if (seenLinkedTaskIds.has(taskId)) continue;
    if (touchedByOutboxTaskIds.has(taskId)) continue;
    if (entry.listName && !watchedListNameSet.has(entry.listName)) continue;
    if (entry.snapshot && entry.snapshot.isCompleted) continue;

    if (!allRemindersFallback) {
      allRemindersFallback = await Reminder.all();
    }
    const movedElsewhere = allRemindersFallback.find(
      (r) =>
        (entry.reminderId && r.identifier === entry.reminderId) || matchesTaskLink(r, taskId)
    );
    if (movedElsewhere) continue;

    const nowIso = new Date().toISOString();
    const nextSeq = (entry.iosEventSeq || 0) + 1;
    syncMap[taskId] = {
      ...entry,
      deleted: true,
      iosEventSeq: nextSeq,
      syncedAt: nowIso
    };
    mapChanged = true;

    nextInbox = nextInbox.filter((ev) => ev.taskId !== taskId);
    nextInbox.push({
      eventId: taskId + "@ios_del_" + Date.now() + "_" + nextSeq,
      action: "delete_from_ios",
      taskId: taskId,
      deletedAt: nowIso
    });
    pushedToFocusFlowCount += 1;
    needsBridgePatch = true;
  }

  if (mapChanged) {
    fm.writeString(mapPath, JSON.stringify(syncMap, null, 2));
  }

  // ==========================================================================
  // STAP C: Schrijf bevestigingen & nieuwe inbox-events in één PATCH naar Firestore
  // ==========================================================================
  if (needsBridgePatch) {
    const mergedAckedStr =
      ackedSet.size > 0 ? "|" + Array.from(ackedSet).join("|") + "|" : "";
    const patchReq = new Request(patchUrl);
    patchReq.method = "PATCH";
    patchReq.headers = { "Content-Type": "application/json" };
    patchReq.body = JSON.stringify({
      fields: {
        ackedIds: { stringValue: mergedAckedStr },
        inboxJson: { stringValue: JSON.stringify(nextInbox) },
        lastIosSyncAt: { stringValue: new Date().toISOString() }
      }
    });
    await patchReq.loadJSON();
  }

  const urlUpdates = Object.values(urlUpdatesById);
  const parts = [];
  if (createdOnIosCount > 0) parts.push(createdOnIosCount + " naar iPhone");
  if (updatedOnIosCount > 0) parts.push(updatedOnIosCount + " bijgewerkt op iPhone");
  if (deletedOnIosCount > 0) parts.push(deletedOnIosCount + " verwijderd op iPhone");
  if (pushedToFocusFlowCount > 0) parts.push(pushedToFocusFlowCount + " verstuurd naar FocusFlow");
  if (useUrlField && urlUpdates.length > 0) {
    parts.push(urlUpdates.length + " URL-vakje(s) bijwerken");
  }
  const summary = parts.length > 0 ? parts.join(", ") + "." : "Alles is al synchroon.";

  Script.setShortcutOutput(JSON.stringify({ summary, urlUpdates }));
  await notifyIfInApp("FocusFlow 2-Weg Sync ✓", summary);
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
