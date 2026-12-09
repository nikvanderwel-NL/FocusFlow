import { getProjectLabel } from "./ui-icons.jsx";
import { toDateStr } from "./dates-markdown.jsx";
import { normalizeTaskIosSync } from "./ios-sync.jsx";

export const LOCAL_STORAGE_KEY = "focusflow_tasks_v3";
export const LOCAL_STORAGE_PENDING_SYNC_KEY = "focusflow_pending_sync_v1";
export const LEGACY_LOCAL_STORAGE_SYNC_KEY = "focusflow_tasks_synced_at";
export const THEME_STORAGE_KEY = "focusflow_theme_v1";
export const FEEDBACK_STORAGE_KEY = "focusflow_feedback_v1";
export const INVOICES_STORAGE_KEY = "focusflow_invoices_v1";
export const INVOICE_DEFAULTS_STORAGE_KEY = "focusflow_invoice_defaults_v1";
export const BACKLOG_SORT_STORAGE_KEY = "focusflow_backlog_sort_v2";
export const ALL_TASKS_SORT_STORAGE_KEY = "focusflow_all_tasks_sort_v1";
export const NEW_TASK_DRAFT_STORAGE_KEY = "focusflow_new_task_draft_v1";

export const BACKLOG_SORT_OPTIONS = [
  { id: "manual", label: "Handmatige volgorde" },
  { id: "newest", label: "Nieuwste eerst" },
  { id: "oldest", label: "Oudste eerst" },
  { id: "title_asc", label: "Titel (A–Z)" },
  { id: "title_desc", label: "Titel (Z–A)" },
  { id: "project", label: "Project" },
  { id: "daily_first", label: "Daily eerst" }
];

export const ALL_TASKS_SORT_OPTIONS = [
  { id: "date_asc", label: "Datum (oplopend)" },
  { id: "date_desc", label: "Datum (aflopend)" },
  ...BACKLOG_SORT_OPTIONS
];

export function compareByBacklogOrder(a, b) {
  const oa =
    typeof a?.backlogOrder === "number" && Number.isFinite(a.backlogOrder)
      ? a.backlogOrder
      : Number.MAX_SAFE_INTEGER;
  const ob =
    typeof b?.backlogOrder === "number" && Number.isFinite(b.backlogOrder)
      ? b.backlogOrder
      : Number.MAX_SAFE_INTEGER;
  if (oa !== ob) return oa - ob;
  const ta = a?.createdAt ? Date.parse(a.createdAt) || 0 : 0;
  const tb = b?.createdAt ? Date.parse(b.createdAt) || 0 : 0;
  return tb - ta;
}

export function sortTasksList(list, sortBy) {
  const copy = [...list];
  const byNewest = (a, b) => {
    const ta = a.createdAt ? Date.parse(a.createdAt) || 0 : 0;
    const tb = b.createdAt ? Date.parse(b.createdAt) || 0 : 0;
    return tb - ta;
  };
  if (sortBy === "manual") {
    return copy.sort(compareByBacklogOrder);
  }
  if (sortBy === "date_asc") {
    return copy.sort((a, b) => {
      const da = a.targetDate || "9999-99-99";
      const db = b.targetDate || "9999-99-99";
      const cmp = da.localeCompare(db);
      return cmp !== 0 ? cmp : compareByBacklogOrder(a, b);
    });
  }
  if (sortBy === "date_desc") {
    return copy.sort((a, b) => {
      const da = a.targetDate || "";
      const db = b.targetDate || "";
      const cmp = db.localeCompare(da);
      return cmp !== 0 ? cmp : compareByBacklogOrder(a, b);
    });
  }
  if (sortBy === "oldest") {
    return copy.sort((a, b) => -byNewest(a, b));
  }
  if (sortBy === "title_asc") {
    return copy.sort((a, b) => (a.title || "").localeCompare(b.title || "", "nl"));
  }
  if (sortBy === "title_desc") {
    return copy.sort((a, b) => (b.title || "").localeCompare(a.title || "", "nl"));
  }
  if (sortBy === "project") {
    return copy.sort((a, b) => {
      const cmp = getProjectLabel(a.project || "werk").localeCompare(
        getProjectLabel(b.project || "werk"),
        "nl"
      );
      return cmp !== 0 ? cmp : compareByBacklogOrder(a, b);
    });
  }
  if (sortBy === "daily_first") {
    return copy.sort((a, b) => {
      const da = a.daily ? 1 : 0;
      const db = b.daily ? 1 : 0;
      return db !== da ? db - da : compareByBacklogOrder(a, b);
    });
  }
  if (sortBy === "newest") {
    return copy.sort(byNewest);
  }
  return copy.sort(compareByBacklogOrder);
}

export function readJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function writeJsonStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function readPendingSync() {
  const raw = readJsonStorage(LOCAL_STORAGE_PENDING_SYNC_KEY, null);
  if (!raw || typeof raw !== "object") return null;
  return {
    uid: typeof raw.uid === "string" ? raw.uid : null,
    tasks: Boolean(raw.tasks),
    feedback: Boolean(raw.feedback),
    invoices: Boolean(raw.invoices),
    invoiceDefaults: Boolean(raw.invoiceDefaults),
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null
  };
}

export function markPendingSync(uid, fields) {
  if (!uid) return;
  const current = readPendingSync();
  const base =
    current && current.uid === uid
      ? current
      : {
          uid,
          tasks: false,
          feedback: false,
          invoices: false,
          invoiceDefaults: false,
          updatedAt: null
        };
  writeJsonStorage(LOCAL_STORAGE_PENDING_SYNC_KEY, {
    ...base,
    ...fields,
    uid,
    updatedAt: new Date().toISOString()
  });
}

export function clearPendingSync(uid, clearedFields = null) {
  const current = readPendingSync();
  if (!current || (uid && current.uid !== uid)) return;
  if (!Array.isArray(clearedFields)) {
    try {
      localStorage.removeItem(LOCAL_STORAGE_PENDING_SYNC_KEY);
    } catch {}
    return;
  }
  const next = { ...current };
  for (const key of clearedFields) {
    next[key] = false;
  }
  const hasAny = next.tasks || next.feedback || next.invoices || next.invoiceDefaults;
  if (!hasAny) {
    try {
      localStorage.removeItem(LOCAL_STORAGE_PENDING_SYNC_KEY);
    } catch {}
  } else {
    writeJsonStorage(LOCAL_STORAGE_PENDING_SYNC_KEY, next);
  }
}

export function cloneValue(value) {
  return JSON.parse(JSON.stringify(value));
}

export function stripUndefinedDeep(value) {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item));
  }
  if (value && typeof value === "object") {
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        clean[k] = stripUndefinedDeep(v);
      }
    }
    return clean;
  }
  return value;
}

export function normalizeTask(task, fallbackIndex = 0) {
  const cleanTask = stripUndefinedDeep(task && typeof task === "object" ? task : {});
  const hasNumericOrder =
    typeof cleanTask.backlogOrder === "number" && Number.isFinite(cleanTask.backlogOrder);
  const safeFallback =
    typeof fallbackIndex === "number" && Number.isFinite(fallbackIndex)
      ? fallbackIndex + 1
      : 1;
  return stripUndefinedDeep(
    normalizeTaskIosSync({
      ...cleanTask,
      project: cleanTask.project || "werk",
      daily: Boolean(cleanTask.daily),
      dailyNote: cleanTask.dailyNote || "",
      backlogOrder: hasNumericOrder ? cleanTask.backlogOrder : safeFallback,
      recurrenceBaseDate: cleanTask.recurrenceBaseDate || cleanTask.targetDate || null
    })
  );
}

export function getNextTopBacklogOrder(tasks = []) {
  if (!Array.isArray(tasks) || tasks.length === 0) return 1;
  let minOrder = Infinity;
  for (const t of tasks) {
    if (typeof t?.backlogOrder === "number" && Number.isFinite(t.backlogOrder)) {
      if (t.backlogOrder < minOrder) minOrder = t.backlogOrder;
    }
  }
  return Number.isFinite(minOrder) ? minOrder - 1 : 1;
}

export function reorderTasksById(
  allTasks = [],
  draggedId,
  targetId,
  position = "before",
  { updateTargetDate = false, nextTargetDate = null } = {}
) {
  if (!Array.isArray(allTasks) || !draggedId || !targetId || draggedId === targetId) {
    return allTasks;
  }
  const ordered = [...allTasks].sort(compareByBacklogOrder);
  const fromIdx = ordered.findIndex((t) => t.id === draggedId);
  if (fromIdx === -1) return allTasks;
  if (!ordered.some((t) => t.id === targetId)) return allTasks;

  let [moved] = ordered.splice(fromIdx, 1);
  if (updateTargetDate) {
    moved = {
      ...moved,
      status: "todo",
      targetDate: nextTargetDate || null
    };
  }

  const targetIdx = ordered.findIndex((t) => t.id === targetId);
  const insertIdx = position === "after" ? targetIdx + 1 : targetIdx;
  ordered.splice(insertIdx, 0, moved);

  return ordered.map((t, idx) => ({
    ...t,
    backlogOrder: idx + 1
  }));
}

export function moveTaskToListEdge(allTasks = [], taskId, visibleTaskIds = [], edge = "top") {
  if (
    !Array.isArray(allTasks) ||
    !taskId ||
    !Array.isArray(visibleTaskIds) ||
    visibleTaskIds.length < 2
  ) {
    return allTasks;
  }
  const uniqueVisibleIds = Array.from(new Set(visibleTaskIds.filter(Boolean)));
  const visibleSet = new Set(uniqueVisibleIds);
  if (!visibleSet.has(taskId)) return allTasks;

  const visibleOthers = uniqueVisibleIds.filter((id) => id !== taskId);
  if (visibleOthers.length === 0) return allTasks;

  const ordered = [...allTasks].sort(compareByBacklogOrder);
  const byId = new Map(ordered.map((t) => [t.id, t]));
  const desiredVisibleOrder =
    edge === "bottom" ? [...visibleOthers, taskId] : [taskId, ...visibleOthers];

  let cursor = 0;
  const rebuilt = ordered.map((t) => {
    if (!visibleSet.has(t.id)) return t;
    const nextId = desiredVisibleOrder[cursor++];
    return byId.get(nextId) || t;
  });

  return rebuilt.map((t, idx) => ({
    ...t,
    backlogOrder: idx + 1
  }));
}

export function normalizeNewTaskDraft(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = typeof raw.title === "string" ? raw.title : "";
  const notes = typeof raw.notes === "string" ? raw.notes : "";
  const project = ["werk", "verburch", "persoonlijk"].includes(raw.project)
    ? raw.project
    : "werk";
  const date = typeof raw.date === "string" ? raw.date : "";
  const daily = Boolean(raw.daily);
  const recType = [
    "none",
    "daily",
    "weekdays",
    "weekly",
    "biweekly",
    "monthly",
    "custom"
  ].includes(raw.recType)
    ? raw.recType
    : "none";
  const recInterval = Math.max(1, Number(raw.recInterval) || 1);
  const recUnit = ["days", "weeks", "months"].includes(raw.recUnit) ? raw.recUnit : "days";
  const recMode = ["from_completion", "from_due"].includes(raw.recMode)
    ? raw.recMode
    : "from_completion";
  const dateTouched = Boolean(raw.dateTouched);
  const dailyTouched = Boolean(raw.dailyTouched);
  const projectTouched = Boolean(raw.projectTouched);
  const recTouched = Boolean(raw.recTouched) && recType !== "none";
  const hasContent =
    title.trim().length > 0 ||
    notes.trim().length > 0 ||
    recTouched ||
    dateTouched ||
    dailyTouched ||
    projectTouched;
  if (!hasContent) return null;
  return {
    title,
    notes,
    project,
    date,
    daily,
    recType,
    recInterval,
    recUnit,
    recMode,
    dateTouched,
    dailyTouched,
    projectTouched,
    recTouched
  };
}

export const INITIAL_TASKS = [
  {
    id: "t-1",
    title: "Weekprioriteiten bepalen in FocusFlow",
    project: "werk",
    status: "todo",
    targetDate: toDateStr(),
    notes: "## Belangrijkste punten\n- Kies maximaal 3 kerntaken voor vandaag\n- Controleer openstaande deadlines",
    daily: false,
    dailyNote: "",
    recurrence: { type: "weekly", interval: 1, unit: "weeks", mode: "from_completion" },
    completions: [],
    recurrenceBaseDate: toDateStr(),
    createdAt: new Date().toISOString()
  },
  {
    id: "t-2",
    title: "Bezoekverslag Verburch verwerken",
    project: "verburch",
    status: "todo",
    targetDate: toDateStr(),
    notes: "- Actiepunten uitzetten\n- Koppelen aan lopende afspraken",
    daily: true,
    dailyNote: "Kort toelichten in de daily.",
    recurrence: { type: "weekdays", interval: 1, unit: "days", mode: "from_completion" },
    completions: [],
    recurrenceBaseDate: toDateStr(),
    createdAt: new Date().toISOString()
  },
  {
    id: "t-3",
    title: "Ideeën voor nieuwe projecten uitwerken",
    project: "persoonlijk",
    status: "todo",
    targetDate: null,
    notes: "Staat in de backlog tot er tijd vrij is.",
    daily: false,
    dailyNote: "",
    recurrence: { type: "none", interval: 1, unit: "days", mode: "from_completion" },
    completions: [],
    recurrenceBaseDate: null,
    createdAt: new Date().toISOString()
  }
];
