import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { FocusFlowFirebase } from "./firebase.js";
import {
  PROJECTS,
  getAccentClasses,
  getProjectLabel,
  FocusFlowMark,
  HamburgerMenuIcon,
  CheckmarkIcon,
  SortIcon,
  CalendarIcon,
  ListIcon,
  SearchIcon
} from "./ui-icons.jsx";
import {
  toDateStr,
  parseDateStr,
  addDaysStr,
  computeNextDueDate,
  formatDutchDate,
  formatFullDutchDate,
  formatDateTimeNL,
  hasMarkdownContent
} from "./dates-markdown.jsx";
import {
  LOCAL_STORAGE_KEY,
  LEGACY_LOCAL_STORAGE_SYNC_KEY,
  THEME_STORAGE_KEY,
  FEEDBACK_STORAGE_KEY,
  INVOICES_STORAGE_KEY,
  INVOICE_DEFAULTS_STORAGE_KEY,
  BACKLOG_SORT_STORAGE_KEY,
  ALL_TASKS_SORT_STORAGE_KEY,
  NEW_TASK_DRAFT_STORAGE_KEY,
  BACKLOG_SORT_OPTIONS,
  compareByBacklogOrder,
  getNextTopBacklogOrder,
  reorderTasksById,
  moveTaskToListEdge,
  sortTasksList,
  readJsonStorage,
  writeJsonStorage,
  readPendingSync,
  markPendingSync,
  clearPendingSync,
  cloneValue,
  stripUndefinedDeep,
  normalizeTask,
  normalizeNewTaskDraft,
  INITIAL_TASKS
} from "./storage-sync.js";
import {
  DEFAULT_INVOICE_DEFAULTS,
  normalizeInvoiceDefaults,
  FocusFlowInvoicesSection
} from "./invoices.jsx";
import {
  useIosSyncController,
  IosSyncMenuButton,
  IosSyncSettingsModal
} from "./ios-sync.jsx";
import { TaskCard, NewTaskTriggerButton } from "./task-cards.jsx";
import { NewTaskModal, EditTaskModal } from "./task-modals.jsx";
import { FeedbackListModal, FeedbackCreateModal } from "./feedback-modals.jsx";
import { DailyView, OverdueView, LogbookView, AllTasksView } from "./task-views.jsx";

export default function App() {
  const [tasks, setTasks] = useState(() => {
    const saved = readJsonStorage(LOCAL_STORAGE_KEY, null);
    if (Array.isArray(saved)) return saved.map(normalizeTask);
    return INITIAL_TASKS.map(normalizeTask);
  });

  const [invoices, setInvoices] = useState(() => {
    const saved = readJsonStorage(INVOICES_STORAGE_KEY, []);
    return Array.isArray(saved) ? saved : [];
  });

  const [invoiceDefaults, setInvoiceDefaults] = useState(() => {
    const saved = readJsonStorage(INVOICE_DEFAULTS_STORAGE_KEY, null);
    return normalizeInvoiceDefaults(saved || DEFAULT_INVOICE_DEFAULTS);
  });

  const [feedbackItems, setFeedbackItems] = useState(() => {
    const saved = readJsonStorage(FEEDBACK_STORAGE_KEY, []);
    return Array.isArray(saved) ? saved : [];
  });

  const [undoStack, setUndoStack] = useState([]);

  const [darkMode, setDarkMode] = useState(() => {
    try {
      const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
      if (savedTheme !== null) return savedTheme === "true";
    } catch {}
    return Boolean(
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
    );
  });

  const [activeProject, setActiveProject] = useState("all");
  const [viewMode, setViewMode] = useState(() => (window.innerWidth < 768 ? "day" : "split"));
  const [dayLayout, setDayLayout] = useState("focus");
  const [selectedDate, setSelectedDate] = useState(() => toDateStr());
  const [showDoneInDay, setShowDoneInDay] = useState(true);
  const [backlogFilter, setBacklogFilter] = useState("all");
  const [backlogSort, setBacklogSort] = useState(() =>
    readJsonStorage(BACKLOG_SORT_STORAGE_KEY, "manual")
  );
  const [backlogSortOpen, setBacklogSortOpen] = useState(false);
  const backlogSortRef = useRef(null);
  const [allTasksFilter, setAllTasksFilter] = useState("upcoming");
  const [allTasksSort, setAllTasksSort] = useState(() =>
    readJsonStorage(ALL_TASKS_SORT_STORAGE_KEY, "date_asc")
  );
  const [allTasksSortOpen, setAllTasksSortOpen] = useState(false);
  const allTasksSortRef = useRef(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const pullStartRef = useRef(null);
  const pullActiveRef = useRef(false);
  const pullDistanceRef = useRef(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [feedbackListModalOpen, setFeedbackListModalOpen] = useState(false);
  const [feedbackListTab, setFeedbackListTab] = useState("active");
  const [listFeedbackDraft, setListFeedbackDraft] = useState("");
  const [feedbackCopied, setFeedbackCopied] = useState(false);
  const [feedbackText, setFeedbackText] = useState("");
  const [editingFeedbackId, setEditingFeedbackId] = useState(null);
  const [editingFeedbackText, setEditingFeedbackText] = useState("");

  const [newTaskModalOpen, setNewTaskModalOpen] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskProject, setNewTaskProject] = useState("werk");
  const [newTaskDate, setNewTaskDate] = useState(() => toDateStr());
  const [newTaskNotes, setNewTaskNotes] = useState("");
  const [newTaskDaily, setNewTaskDaily] = useState(false);
  const [newTaskRecType, setNewTaskRecType] = useState("none");
  const [newTaskRecInterval, setNewTaskRecInterval] = useState(1);
  const [newTaskRecUnit, setNewTaskRecUnit] = useState("days");
  const [newTaskRecMode, setNewTaskRecMode] = useState("from_completion");
  const [showNewTaskOptions, setShowNewTaskOptions] = useState(false);
  const [savedNewTaskDraft, setSavedNewTaskDraft] = useState(() =>
    normalizeNewTaskDraft(readJsonStorage(NEW_TASK_DRAFT_STORAGE_KEY, null))
  );
  const [newTaskOpenContext, setNewTaskOpenContext] = useState(() => ({
    date: toDateStr(),
    daily: false,
    project: "werk"
  }));
  const [newTaskFieldTouched, setNewTaskFieldTouched] = useState({
    date: false,
    daily: false,
    project: false,
    rec: false
  });
  const [isRestoredDraftActive, setIsRestoredDraftActive] = useState(false);

  const [editingTask, setEditingTask] = useState(null);
  const [expandedHistoryIds, setExpandedHistoryIds] = useState({});
  const [expandedNotesIds, setExpandedNotesIds] = useState({});
  const [openMoveMenuKey, setOpenMoveMenuKey] = useState(null);
  const [draggedTaskId, setDraggedTaskId] = useState(null);
  const [dragOverTarget, setDragOverTarget] = useState(null);
  const [dragOverTaskInfo, setDragOverTaskInfo] = useState(null);
  const dragOverTargetRef = useRef(null);
  const dragOverTaskInfoRef = useRef(null);
  const pointerDragCleanupRef = useRef(null);
  const [toast, setToast] = useState(null);

  const fbReady = true;
  const [user, setUser] = useState(null);
  const [syncStatus, setSyncStatus] = useState("Lokaal");
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState("");

  const tasksRef = useRef(tasks);
  const feedbackItemsRef = useRef(feedbackItems);
  const invoicesRef = useRef(invoices);
  const invoiceDefaultsRef = useRef(invoiceDefaults);
  const userRef = useRef(user);
  const fieldWriteSeqRef = useRef({
    tasks: 0,
    feedback: 0,
    invoices: 0,
    invoiceDefaults: 0
  });
  const inFlightWritesRef = useRef(0);
  const flushedPendingUidRef = useRef(null);

  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);
  useEffect(() => {
    feedbackItemsRef.current = feedbackItems;
  }, [feedbackItems]);
  useEffect(() => {
    invoicesRef.current = invoices;
  }, [invoices]);
  useEffect(() => {
    invoiceDefaultsRef.current = invoiceDefaults;
  }, [invoiceDefaults]);
  useEffect(() => {
    userRef.current = user;
  }, [user]);
  useEffect(() => {
    dragOverTargetRef.current = dragOverTarget;
  }, [dragOverTarget]);
  useEffect(() => {
    dragOverTaskInfoRef.current = dragOverTaskInfo;
  }, [dragOverTaskInfo]);
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_LOCAL_STORAGE_SYNC_KEY);
    } catch {}
    return () => {
      if (typeof pointerDragCleanupRef.current === "function") {
        pointerDragCleanupRef.current();
      }
    };
  }, []);

  const fileInputRef = useRef(null);
  const menuRef = useRef(null);
  const editFormRef = useRef(null);
  const feedbackInputRef = useRef(null);
  const newTaskTitleRef = useRef(null);
  const handleAddTaskFromModalRef = useRef(null);
  const resetNewTaskModalRef = useRef(null);
  const newTaskDraftSnapshotRef = useRef(null);
  newTaskDraftSnapshotRef.current = {
    title: newTaskTitle,
    notes: newTaskNotes,
    project: newTaskProject,
    date: newTaskDate,
    daily: newTaskDaily,
    recType: newTaskRecType,
    recInterval: newTaskRecInterval,
    recUnit: newTaskRecUnit,
    recMode: newTaskRecMode,
    touched: newTaskFieldTouched
  };

  const todayStr = useMemo(() => toDateStr(), []);
  const accent = useMemo(() => getAccentClasses(activeProject), [activeProject]);

  function showToast(message, canUndo = false) {
    setToast({ message, canUndo });
  }

  const iosSync = useIosSyncController({
    tasks,
    setTasks,
    tasksRef,
    saveTasksToCloud,
    fbReady,
    user,
    showToast,
    setEditingTask,
    setUndoStack
  });

  useEffect(() => {
    if (activeProject !== "verburch" && viewMode === "invoices") {
      setViewMode(window.innerWidth < 768 ? "day" : "split");
    }
  }, [activeProject, viewMode]);

  const closeFeedbackModalWithoutSave = useCallback(() => {
    setFeedbackModalOpen(false);
  }, []);

  const closeFeedbackListModalWithoutSave = useCallback(() => {
    setFeedbackListModalOpen(false);
    setFeedbackCopied(false);
    setFeedbackListTab("active");
    setEditingFeedbackId(null);
    setEditingFeedbackText("");
  }, []);

  const closeEditModalWithoutSave = useCallback(() => {
    setEditingTask(null);
  }, []);

  const clearSavedNewTaskDraft = useCallback(() => {
    setSavedNewTaskDraft(null);
    try {
      localStorage.removeItem(NEW_TASK_DRAFT_STORAGE_KEY);
    } catch {}
  }, []);

  const closeNewTaskModalWithoutSave = useCallback(() => {
    const snap = newTaskDraftSnapshotRef.current;
    if (snap) {
      const hasText = snap.title.trim().length > 0 || snap.notes.trim().length > 0;
      const effectiveRecTouched = snap.recType !== "none" && (snap.touched.rec || hasText);
      const candidate = normalizeNewTaskDraft({
        title: snap.title,
        notes: snap.notes,
        project: snap.project,
        date: snap.date,
        daily: snap.daily,
        recType: effectiveRecTouched ? snap.recType : "none",
        recInterval: snap.recInterval,
        recUnit: snap.recUnit,
        recMode: snap.recMode,
        dateTouched: snap.touched.date,
        dailyTouched: snap.touched.daily,
        projectTouched: snap.touched.project,
        recTouched: effectiveRecTouched
      });
      if (candidate) {
        setSavedNewTaskDraft(candidate);
        writeJsonStorage(NEW_TASK_DRAFT_STORAGE_KEY, candidate);
      } else {
        clearSavedNewTaskDraft();
      }
      iosSync.onCloseNewTaskWithoutSave(Boolean(candidate));
    }
    setNewTaskModalOpen(false);
  }, [clearSavedNewTaskDraft, iosSync]);

  useEffect(() => {
    const hasOpenModal =
      feedbackModalOpen ||
      feedbackListModalOpen ||
      Boolean(editingTask) ||
      newTaskModalOpen;
    if (!hasOpenModal) return;

    function handleModalEscape(e) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();

      if (feedbackModalOpen) {
        closeFeedbackModalWithoutSave();
      } else if (feedbackListModalOpen) {
        closeFeedbackListModalWithoutSave();
      } else if (editingTask) {
        closeEditModalWithoutSave();
      } else if (newTaskModalOpen) {
        closeNewTaskModalWithoutSave();
      }
    }

    window.addEventListener("keydown", handleModalEscape, true);
    return () => window.removeEventListener("keydown", handleModalEscape, true);
  }, [
    feedbackModalOpen,
    feedbackListModalOpen,
    editingTask,
    newTaskModalOpen,
    closeFeedbackModalWithoutSave,
    closeFeedbackListModalWithoutSave,
    closeEditModalWithoutSave,
    closeNewTaskModalWithoutSave
  ]);

  useEffect(() => {
    if (!editingTask) return;
    function handleEditTaskShortcut(e) {
      if (feedbackModalOpen || feedbackListModalOpen) return;
      if (e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key === "Enter") {
        e.preventDefault();
        if (editFormRef.current?.requestSubmit) {
          editFormRef.current.requestSubmit();
        }
      }
    }
    window.addEventListener("keydown", handleEditTaskShortcut);
    return () => window.removeEventListener("keydown", handleEditTaskShortcut);
  }, [Boolean(editingTask), feedbackModalOpen, feedbackListModalOpen]);

  useEffect(() => {
    if (!newTaskModalOpen) return;
    function handleNewTaskShortcut(e) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        !e.altKey &&
        e.key === "Backspace"
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof resetNewTaskModalRef.current === "function") {
          resetNewTaskModalRef.current();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === "Enter") {
        e.preventDefault();
        if (typeof handleAddTaskFromModalRef.current === "function") {
          handleAddTaskFromModalRef.current(Boolean(e.shiftKey));
        }
      }
    }
    window.addEventListener("keydown", handleNewTaskShortcut, true);
    return () => window.removeEventListener("keydown", handleNewTaskShortcut, true);
  }, [newTaskModalOpen]);

  useEffect(() => {
    function handleGlobalNewTaskKey(e) {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.key || "").toLowerCase() !== "n") return;
      const target = e.target;
      const tagName = target && target.tagName ? target.tagName.toUpperCase() : "";
      if (
        tagName === "INPUT" ||
        tagName === "TEXTAREA" ||
        tagName === "SELECT" ||
        (target && target.isContentEditable)
      ) {
        return;
      }
      if (
        newTaskModalOpen ||
        editingTask ||
        feedbackModalOpen ||
        feedbackListModalOpen ||
        document.querySelector('[role="dialog"], .fixed.inset-0')
      ) {
        return;
      }
      e.preventDefault();
      const options =
        viewMode === "backlog"
          ? { date: "", daily: false }
          : viewMode === "daily"
          ? { date: toDateStr(), daily: true }
          : { date: selectedDate || toDateStr(), daily: false };
      openNewTaskModal(options);
    }
    window.addEventListener("keydown", handleGlobalNewTaskKey);
    return () => window.removeEventListener("keydown", handleGlobalNewTaskKey);
  }, [
    newTaskModalOpen,
    editingTask,
    feedbackModalOpen,
    feedbackListModalOpen,
    viewMode,
    selectedDate,
    activeProject,
    savedNewTaskDraft
  ]);

  useEffect(() => {
    if (searchOpen && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [searchOpen]);

  useEffect(() => {
    function handleGlobalFeedbackShortcut(e) {
      const isFeedbackCombo =
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        !e.altKey &&
        String(e.key || "").toLowerCase() === "f";

      if (!isFeedbackCombo) return;

      e.preventDefault();
      e.stopPropagation();
      setMenuOpen(false);
      setFeedbackModalOpen(true);
    }

    window.addEventListener("keydown", handleGlobalFeedbackShortcut, true);
    return () => window.removeEventListener("keydown", handleGlobalFeedbackShortcut, true);
  }, []);

  useEffect(() => {
    if (!feedbackModalOpen) return;
    const timer = setTimeout(() => {
      feedbackInputRef.current?.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, [feedbackModalOpen]);

  useEffect(() => {
    if (!newTaskModalOpen) return;
    const timer = setTimeout(() => {
      newTaskTitleRef.current?.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, [newTaskModalOpen]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, String(darkMode));
    } catch {}
  }, [darkMode]);

  useEffect(() => {
    writeJsonStorage(LOCAL_STORAGE_KEY, tasks);
  }, [tasks]);

  useEffect(() => {
    writeJsonStorage(INVOICES_STORAGE_KEY, invoices);
  }, [invoices]);

  useEffect(() => {
    writeJsonStorage(INVOICE_DEFAULTS_STORAGE_KEY, invoiceDefaults);
  }, [invoiceDefaults]);

  useEffect(() => {
    writeJsonStorage(FEEDBACK_STORAGE_KEY, feedbackItems);
  }, [feedbackItems]);

  useEffect(() => {
    writeJsonStorage(BACKLOG_SORT_STORAGE_KEY, backlogSort);
  }, [backlogSort]);

  useEffect(() => {
    writeJsonStorage(ALL_TASKS_SORT_STORAGE_KEY, allTasksSort);
  }, [allTasksSort]);

  useEffect(() => {
    if (!allTasksSortOpen) return;
    function onDocClick(e) {
      if (allTasksSortRef.current && !allTasksSortRef.current.contains(e.target)) {
        setAllTasksSortOpen(false);
      }
    }
    function onKeyDown(e) {
      if (e.key === "Escape") setAllTasksSortOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [allTasksSortOpen]);

  useEffect(() => {
    if (!backlogSortOpen) return;
    function onDocClick(e) {
      if (backlogSortRef.current && !backlogSortRef.current.contains(e.target)) {
        setBacklogSortOpen(false);
      }
    }
    function onKeyDown(e) {
      if (e.key === "Escape") setBacklogSortOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [backlogSortOpen]);

  useEffect(() => {
    const PULL_THRESHOLD = 68;
    const resetPull = () => {
      pullStartRef.current = null;
      pullActiveRef.current = false;
      pullDistanceRef.current = 0;
      setPullDistance(0);
    };

    function onTouchStart(e) {
      if (isPullRefreshing) return;
      if (!e.touches || e.touches.length !== 1) return;
      if (
        editingTask ||
        newTaskModalOpen ||
        feedbackModalOpen ||
        feedbackListModalOpen ||
        draggedTaskId
      ) {
        return;
      }
      if (
        e.target &&
        e.target.closest &&
        e.target.closest('[role="dialog"], .fixed.inset-0, [data-drag-handle]')
      ) {
        return;
      }
      const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
      if (scrollTop > 0) return;

      const touch = e.touches[0];
      pullStartRef.current = { x: touch.clientX, y: touch.clientY };
      pullActiveRef.current = false;
      pullDistanceRef.current = 0;
    }

    function onTouchMove(e) {
      if (!pullStartRef.current || isPullRefreshing) return;
      if (!e.touches || e.touches.length !== 1) {
        resetPull();
        return;
      }
      const touch = e.touches[0];
      const dx = Math.abs(touch.clientX - pullStartRef.current.x);
      const dy = touch.clientY - pullStartRef.current.y;

      if (!pullActiveRef.current) {
        if (dy <= 0 || dx > dy) {
          pullStartRef.current = null;
          return;
        }
        if (dy < 10) return;
        const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
        if (scrollTop > 0) {
          pullStartRef.current = null;
          return;
        }
        pullActiveRef.current = true;
      }

      if (dy > 0) {
        if (e.cancelable) e.preventDefault();
        const damped = Math.min(110, Math.round(dy * 0.55));
        pullDistanceRef.current = damped;
        setPullDistance(damped);
      } else {
        resetPull();
      }
    }

    function onTouchEnd() {
      if (!pullActiveRef.current) {
        pullStartRef.current = null;
        return;
      }
      const finalDist = pullDistanceRef.current;
      pullStartRef.current = null;
      pullActiveRef.current = false;
      pullDistanceRef.current = 0;

      if (finalDist >= PULL_THRESHOLD) {
        setIsPullRefreshing(true);
        setPullDistance(52);
        setTimeout(() => {
          window.location.reload();
        }, 150);
      } else {
        setPullDistance(0);
      }
    }

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", resetPull, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", resetPull);
    };
  }, [
    isPullRefreshing,
    editingTask,
    newTaskModalOpen,
    feedbackModalOpen,
    feedbackListModalOpen,
    draggedTaskId
  ]);

  useEffect(() => {
    if (!menuOpen) return;
    function onDocClick(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    }
    function onKeyDown(e) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    const { auth, onAuthStateChanged, signInAnonymously } = FocusFlowFirebase;

    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      if (currentUser) {
        userRef.current = currentUser;
        setUser(currentUser);
        setSyncError("");
      } else {
        userRef.current = null;
        setUser(null);
        try {
          setSyncStatus("Verbinden...");
          await signInAnonymously(auth);
        } catch {
          setSyncStatus("Alleen lokaal");
        }
      }
    });

    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user) return;
    const { db, doc, onSnapshot } = FocusFlowFirebase;

    flushedPendingUidRef.current = null;
    setSyncStatus("Synchroniseren...");
    const userDocRef = doc(db, "focusflow_users", user.uid);

    const unsub = onSnapshot(
      userDocRef,
      (snap) => {
        setSyncError("");
        const pending = readPendingSync();
        const hasPendingForUser = Boolean(pending && pending.uid === user.uid);
        const hasPendingTasks = hasPendingForUser && pending.tasks;
        const hasPendingFeedback = hasPendingForUser && pending.feedback;
        const hasPendingInvoices = hasPendingForUser && pending.invoices;
        const hasPendingDefaults = hasPendingForUser && pending.invoiceDefaults;

        if (snap.exists()) {
          const data = snap.data();

          if (Array.isArray(data.tasks) && !hasPendingTasks) {
            const normalizedTasks = data.tasks.map(normalizeTask);
            tasksRef.current = normalizedTasks;
            setTasks(normalizedTasks);
          }
          if (Array.isArray(data.invoices) && !hasPendingInvoices) {
            invoicesRef.current = data.invoices;
            setInvoices(data.invoices);
          }
          if (
            data.invoiceDefaults &&
            typeof data.invoiceDefaults === "object" &&
            !hasPendingDefaults
          ) {
            const normalizedDefaults = normalizeInvoiceDefaults(data.invoiceDefaults);
            invoiceDefaultsRef.current = normalizedDefaults;
            setInvoiceDefaults(normalizedDefaults);
          }
          if (Array.isArray(data.feedback) && !hasPendingFeedback) {
            feedbackItemsRef.current = data.feedback;
            setFeedbackItems(data.feedback);
          }
        }

        if (
          hasPendingForUser &&
          inFlightWritesRef.current === 0 &&
          flushedPendingUidRef.current !== user.uid
        ) {
          flushedPendingUidRef.current = user.uid;
          saveTasksToCloud(
            tasksRef.current,
            hasPendingFeedback ? feedbackItemsRef.current : null,
            hasPendingInvoices ? invoicesRef.current : null,
            hasPendingDefaults ? invoiceDefaultsRef.current : null,
            { userOverride: user }
          );
          return;
        }

        if (inFlightWritesRef.current === 0) {
          setSyncStatus(user.isAnonymous ? "Cloud (anoniem)" : "Cloud");
        }
      },
      (err) => {
        console.error("Firestore fout:", err);
        setSyncStatus("Fout bij sync");
        setSyncError(err.message || "Geen toegang tot Firestore. Controleer je Firestore Rules.");
      }
    );

    return () => unsub();
  }, [user]);

  async function saveTasksToCloud(
    nextTasks,
    nextFeedback = null,
    nextInvoices = null,
    nextInvoiceDefaults = null,
    options = {}
  ) {
    const activeUser = options.userOverride || userRef.current;
    if (!activeUser) return;
    const { db, doc, setDoc } = FocusFlowFirebase;
    const targetUid = activeUser.uid;

    const syncedFields = ["tasks"];
    const pendingPatch = { tasks: true };
    if (Array.isArray(nextFeedback)) {
      syncedFields.push("feedback");
      pendingPatch.feedback = true;
    }
    if (Array.isArray(nextInvoices)) {
      syncedFields.push("invoices");
      pendingPatch.invoices = true;
    }
    if (nextInvoiceDefaults && typeof nextInvoiceDefaults === "object") {
      syncedFields.push("invoiceDefaults");
      pendingPatch.invoiceDefaults = true;
    }

    markPendingSync(targetUid, pendingPatch);
    const myFieldSeqs = {};
    for (const field of syncedFields) {
      fieldWriteSeqRef.current[field] = (fieldWriteSeqRef.current[field] || 0) + 1;
      myFieldSeqs[field] = fieldWriteSeqRef.current[field];
    }
    inFlightWritesRef.current += 1;

    try {
      setSyncStatus("Opslaan...");
      const userDocRef = doc(db, "focusflow_users", targetUid);
      const payload = stripUndefinedDeep({
        tasks: nextTasks,
        updatedAt: new Date().toISOString(),
        ownerEmail: activeUser.email || null
      });
      if (Array.isArray(nextFeedback)) payload.feedback = stripUndefinedDeep(nextFeedback);
      if (Array.isArray(nextInvoices)) payload.invoices = stripUndefinedDeep(nextInvoices);
      if (nextInvoiceDefaults && typeof nextInvoiceDefaults === "object") {
        payload.invoiceDefaults = stripUndefinedDeep(nextInvoiceDefaults);
      }
      await setDoc(userDocRef, payload, { merge: true });
      const fieldsToClear = syncedFields.filter(
        (field) => fieldWriteSeqRef.current[field] === myFieldSeqs[field]
      );
      if (fieldsToClear.length > 0) {
        clearPendingSync(targetUid, fieldsToClear);
      }
      if (userRef.current && userRef.current.uid === targetUid) {
        setSyncStatus(activeUser.isAnonymous ? "Cloud (anoniem)" : "Cloud");
        setSyncError("");
      }
    } catch (err) {
      console.error("Opslaan mislukt:", err);
      if (userRef.current && userRef.current.uid === targetUid) {
        setSyncStatus("Fout bij opslaan");
        setSyncError(err.message || "Kon niet opslaan in Firestore.");
      }
    } finally {
      inFlightWritesRef.current = Math.max(0, inFlightWritesRef.current - 1);
    }
  }

  function updateInvoicesState(updater, nextDefaultsOverride = null) {
    setInvoices((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      invoicesRef.current = next;
      writeJsonStorage(INVOICES_STORAGE_KEY, next);
      saveTasksToCloud(tasksRef.current, null, next, nextDefaultsOverride);
      return next;
    });
  }

  function handleSaveInvoice(record, isNew) {
    updateInvoicesState((prev) => {
      if (isNew) return [record, ...prev];
      const exists = prev.some((item) => item.id === record.id);
      return exists
        ? prev.map((item) => (item.id === record.id ? record : item))
        : [record, ...prev];
    });
    showToast(
      isNew
        ? `Factuur ${record.invoiceNumber} aangemaakt`
        : `Factuur ${record.invoiceNumber} opgeslagen`
    );
  }

  function handleDeleteInvoice(invoiceId) {
    const target = invoices.find((item) => item.id === invoiceId);
    updateInvoicesState((prev) => prev.filter((item) => item.id !== invoiceId));
    showToast(`Factuur ${target?.invoiceNumber || ""} verwijderd`);
  }

  function handleUpdateInvoiceQuick(invoiceId, patch) {
    updateInvoicesState((prev) =>
      prev.map((item) =>
        item.id === invoiceId
          ? { ...item, ...patch, updatedAt: new Date().toISOString() }
          : item
      )
    );
    showToast("Factuurstatus bijgewerkt");
  }

  function handleSaveInvoiceDefaults(nextDefaults) {
    invoiceDefaultsRef.current = nextDefaults;
    setInvoiceDefaults(nextDefaults);
    writeJsonStorage(INVOICE_DEFAULTS_STORAGE_KEY, nextDefaults);
    saveTasksToCloud(tasksRef.current, null, invoicesRef.current, nextDefaults);
    showToast("Standaardinstellingen voor facturen opgeslagen");
  }

  function updateFeedbackState(updater) {
    setFeedbackItems((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      feedbackItemsRef.current = next;
      writeJsonStorage(FEEDBACK_STORAGE_KEY, next);
      saveTasksToCloud(tasksRef.current, next);
      return next;
    });
  }

  function createFeedbackEntry(rawText) {
    const trimmed = (rawText || "").trim();
    if (!trimmed) return null;
    return {
      id: `fb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: trimmed,
      createdAt: new Date().toISOString(),
      processed: false,
      processedAt: null,
      contextProject: activeProject,
      contextView: viewMode
    };
  }

  function handleSubmitFeedbackModal(e) {
    if (e && e.preventDefault) e.preventDefault();
    const entry = createFeedbackEntry(feedbackText);
    if (!entry) return;
    updateFeedbackState((prev) => [entry, ...prev]);
    setFeedbackText("");
    setFeedbackModalOpen(false);
    showToast("Feedback opgeslagen in je feedbacklijst");
  }

  function handleAddFeedbackInList(e) {
    e.preventDefault();
    const entry = createFeedbackEntry(listFeedbackDraft);
    if (!entry) return;
    updateFeedbackState((prev) => [entry, ...prev]);
    setListFeedbackDraft("");
    showToast("Feedback toegevoegd");
  }

  function handleToggleFeedbackProcessed(id) {
    const nowIso = new Date().toISOString();
    updateFeedbackState((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextProcessed = !item.processed;
        return {
          ...item,
          processed: nextProcessed,
          processedAt: nextProcessed ? nowIso : null
        };
      })
    );
  }

  function handleDeleteFeedback(id) {
    if (editingFeedbackId === id) {
      setEditingFeedbackId(null);
      setEditingFeedbackText("");
    }
    updateFeedbackState((prev) => prev.filter((item) => item.id !== id));
  }

  function handleStartEditFeedback(item) {
    setEditingFeedbackId(item.id);
    setEditingFeedbackText(item.text);
  }

  function handleCancelEditFeedback() {
    setEditingFeedbackId(null);
    setEditingFeedbackText("");
  }

  function handleSaveFeedbackEdit(id) {
    const trimmed = (editingFeedbackText || "").trim();
    if (!trimmed) return;
    updateFeedbackState((prev) =>
      prev.map((item) => (item.id === id ? { ...item, text: trimmed } : item))
    );
    setEditingFeedbackId(null);
    setEditingFeedbackText("");
    showToast("Feedback bijgewerkt");
  }

  function copySingleFeedbackFallback(text) {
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
      showToast("Feedback gekopieerd naar klembord");
    } catch {
      showToast("Kon feedback niet kopiëren");
    }
  }

  function handleCopySingleFeedback(text) {
    if (!text) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => showToast("Feedback gekopieerd naar klembord"))
        .catch(() => copySingleFeedbackFallback(text));
    } else {
      copySingleFeedbackFallback(text);
    }
  }

  function handleCopyFeedbackForGemini() {
    const openItems = feedbackItems.filter((f) => !f.processed);
    const targetList = openItems.length > 0 ? openItems : feedbackItems;
    if (targetList.length === 0) return;

    const lines = [
      "Hier is mijn feedbacklijst uit FocusFlow om te verwerken:",
      ...targetList.map((item, idx) => {
        const statusText = item.processed
          ? `verwerkt op ${formatDateTimeNL(item.processedAt)}`
          : "nog niet verwerkt";
        return `${idx + 1}. ${item.text} (toegevoegd: ${formatDateTimeNL(item.createdAt)}, status: ${statusText})`;
      })
    ];
    const output = lines.join("\n");

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(output)
        .then(() => {
          setFeedbackCopied(true);
          setTimeout(() => setFeedbackCopied(false), 2500);
        })
        .catch((err) => {
          console.error("Kopiëren mislukt:", err);
          showToast("Kopiëren mislukt — probeer handmatig te selecteren");
        });
    } else {
      const temp = document.createElement("textarea");
      temp.value = output;
      temp.setAttribute("readonly", "");
      temp.style.position = "absolute";
      temp.style.left = "-9999px";
      document.body.appendChild(temp);
      temp.select();
      try {
        document.execCommand("copy");
        setFeedbackCopied(true);
        setTimeout(() => setFeedbackCopied(false), 2500);
      } catch (err) {
        console.error("Kopiëren mislukt:", err);
      }
      document.body.removeChild(temp);
    }
  }

  function commitTasksChange(updater, actionLabel = "Wijziging") {
    const prev = tasksRef.current;
    const snapshot = cloneValue(prev);
    const rawNext = typeof updater === "function" ? updater(prev) : updater;
    const next = iosSync.reconcileTasksChange(prev, rawNext);
    tasksRef.current = next;
    writeJsonStorage(LOCAL_STORAGE_KEY, next);
    setTasks(next);
    setUndoStack((stack) => [...stack.slice(-19), { tasks: snapshot, label: actionLabel }]);
    saveTasksToCloud(next);
  }

  function applyDirectTasksState(rawNextTasks) {
    const nextTasks = iosSync.reconcileTasksChange(tasksRef.current, rawNextTasks);
    tasksRef.current = nextTasks;
    writeJsonStorage(LOCAL_STORAGE_KEY, nextTasks);
    setTasks(nextTasks);
    saveTasksToCloud(nextTasks);
  }

  function handleUndo() {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const lastEntry = stack[stack.length - 1];
      const currentSnapshot = cloneValue(tasksRef.current);
      applyDirectTasksState(lastEntry.tasks);
      setToast({
        message: `Ongedaan gemaakt: ${lastEntry.label}`,
        redoTasks: currentSnapshot
      });
      return stack.slice(0, -1);
    });
  }

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  async function handleGoogleLogin() {
    const { auth, googleProvider, signInWithPopup } = FocusFlowFirebase;
    try {
      setSyncError("");
      await signInWithPopup(auth, googleProvider);
      showToast("Ingelogd met Google");
    } catch (err) {
      setSyncError(err.message || "Inloggen met Google is geannuleerd of mislukt.");
    }
  }

  async function handleGoogleLogout() {
    const { auth, signOut } = FocusFlowFirebase;
    try {
      setMenuOpen(false);
      await signOut(auth);
      showToast("Uitgelogd bij Google");
    } catch (err) {
      setSyncError(err.message || "Uitloggen mislukt.");
    }
  }

  function openNewTaskModal({ date = toDateStr(), daily = false } = {}) {
    const context = {
      date: date || "",
      daily: Boolean(daily),
      project: activeProject === "all" ? "werk" : activeProject
    };
    setNewTaskOpenContext(context);
    iosSync.onOpenNewTask(Boolean(savedNewTaskDraft));

    if (savedNewTaskDraft) {
      setNewTaskTitle(savedNewTaskDraft.title);
      setNewTaskNotes(savedNewTaskDraft.notes);
      setNewTaskProject(
        savedNewTaskDraft.projectTouched ? savedNewTaskDraft.project : context.project
      );
      setNewTaskDate(savedNewTaskDraft.dateTouched ? savedNewTaskDraft.date : context.date);
      setNewTaskDaily(
        savedNewTaskDraft.dailyTouched ? savedNewTaskDraft.daily : context.daily
      );
      setNewTaskRecType(savedNewTaskDraft.recType);
      setNewTaskRecInterval(savedNewTaskDraft.recInterval);
      setNewTaskRecUnit(savedNewTaskDraft.recUnit);
      setNewTaskRecMode(savedNewTaskDraft.recMode);
      setShowNewTaskOptions(savedNewTaskDraft.recType !== "none");
      setNewTaskFieldTouched({
        date: savedNewTaskDraft.dateTouched,
        daily: savedNewTaskDraft.dailyTouched,
        project: savedNewTaskDraft.projectTouched,
        rec: savedNewTaskDraft.recTouched
      });
      setIsRestoredDraftActive(true);
    } else {
      setNewTaskTitle("");
      setNewTaskNotes("");
      setNewTaskProject(context.project);
      setNewTaskDate(context.date);
      setNewTaskDaily(context.daily);
      setNewTaskRecType("none");
      setNewTaskRecInterval(1);
      setNewTaskRecUnit("days");
      setNewTaskRecMode("from_completion");
      setShowNewTaskOptions(false);
      setNewTaskFieldTouched({
        date: false,
        daily: false,
        project: false,
        rec: false
      });
      setIsRestoredDraftActive(false);
    }

    setNewTaskModalOpen(true);
  }

  function resetNewTaskDraftToDefault() {
    clearSavedNewTaskDraft();
    iosSync.onResetNewTask();
    const fallbackProject = activeProject === "all" ? newTaskOpenContext.project : activeProject;
    setNewTaskTitle("");
    setNewTaskNotes("");
    setNewTaskProject(fallbackProject);
    setNewTaskDate(newTaskOpenContext.date);
    setNewTaskDaily(newTaskOpenContext.daily);
    setNewTaskRecType("none");
    setNewTaskRecInterval(1);
    setNewTaskRecUnit("days");
    setNewTaskRecMode("from_completion");
    setShowNewTaskOptions(false);
    setNewTaskFieldTouched({
      date: false,
      daily: false,
      project: false,
      rec: false
    });
    setIsRestoredDraftActive(false);
    showToast("Concept leeggemaakt");
    setTimeout(() => {
      newTaskTitleRef.current?.focus();
    }, 0);
  }

  function handleAddTaskFromModal(keepOpen = false) {
    const trimmed = newTaskTitle.trim();
    if (!trimmed) return;

    const targetProj = activeProject === "all" ? newTaskProject : activeProject;
    const recurrence = {
      type: newTaskRecType,
      interval: Math.max(1, Number(newTaskRecInterval) || 1),
      unit: newTaskRecUnit,
      mode: newTaskRecMode
    };

    const created = iosSync.decorateCreatedTask({
      id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: trimmed,
      project: targetProj,
      status: "todo",
      targetDate: newTaskDate || null,
      notes: newTaskNotes.trim(),
      daily: Boolean(newTaskDaily),
      dailyNote: "",
      backlogOrder: getNextTopBacklogOrder(tasksRef.current),
      recurrence,
      recurrenceBaseDate: newTaskDate || null,
      completions: [],
      createdAt: new Date().toISOString()
    });

    commitTasksChange((prev) => [created, ...prev], `Taak "${trimmed}" toevoegen`);
    clearSavedNewTaskDraft();
    setIsRestoredDraftActive(false);
    setNewTaskFieldTouched({
      date: false,
      daily: false,
      project: false,
      rec: false
    });
    setNewTaskTitle("");
    setNewTaskNotes("");
    if (!keepOpen) {
      setNewTaskModalOpen(false);
    } else {
      setTimeout(() => {
        newTaskTitleRef.current?.focus();
      }, 0);
    }
    showToast(
      created.targetDate
        ? `Taak gepland op ${formatDutchDate(created.targetDate, todayStr)} (${getProjectLabel(targetProj)})`
        : `Taak toegevoegd aan backlog (${getProjectLabel(targetProj)})`,
      true
    );
  }

  handleAddTaskFromModalRef.current = handleAddTaskFromModal;
  resetNewTaskModalRef.current = resetNewTaskDraftToDefault;

  function handleToggleComplete(taskId) {
    const target = tasks.find((t) => t.id === taskId);
    if (!target) return;

    const nowIso = new Date().toISOString();
    const completedOnStr = target.targetDate || todayStr;
    const hasRecurrence = target.recurrence && target.recurrence.type !== "none";

    commitTasksChange(
      (prev) =>
        prev.map((t) => {
          if (t.id !== taskId) return t;

          if (t.status === "done") {
            const nextCompletions = Array.isArray(t.completions) ? t.completions.slice(0, -1) : [];
            return {
              ...t,
              status: "todo",
              targetDate: t.targetDate || todayStr,
              completions: nextCompletions
            };
          }

          const prevCompletions = Array.isArray(t.completions) ? t.completions : [];
          const nextCompletions = [
            ...prevCompletions,
            {
              completedAt: nowIso,
              scheduledDate: t.targetDate || todayStr
            }
          ];

          const nextDaily = true;

          if (hasRecurrence) {
            const nextDue = computeNextDueDate(t, completedOnStr);
            return {
              ...t,
              status: "todo",
              targetDate: nextDue,
              recurrenceBaseDate: nextDue,
              daily: nextDaily,
              lastCompletedAt: nowIso,
              completions: nextCompletions
            };
          }

          return {
            ...t,
            status: "done",
            targetDate: t.targetDate || todayStr,
            daily: nextDaily,
            completedAt: nowIso,
            completions: nextCompletions
          };
        }),
      `Status van "${target.title}"`
    );

    if (target.status === "todo" && hasRecurrence) {
      const nextDue = computeNextDueDate(target, completedOnStr);
      showToast(
        `"${target.title}" afgerond en op Daily gezet • Volgende datum: ${formatDutchDate(
          nextDue,
          todayStr
        )}`,
        true
      );
    } else if (target.status === "todo") {
      showToast(`"${target.title}" afgerond en toegevoegd aan Daily`, true);
    } else {
      showToast(`"${target.title}" weer op To do gezet`, true);
    }
  }

  function handleToggleDaily(taskId) {
    const target = tasks.find((t) => t.id === taskId);
    if (!target) return;
    const nextDaily = !Boolean(target.daily);
    commitTasksChange(
      (prev) => prev.map((t) => (t.id === taskId ? { ...t, daily: nextDaily } : t)),
      `Daily ${nextDaily ? "aan" : "uit"} voor "${target.title}"`
    );
    showToast(
      nextDaily
        ? `"${target.title}" gemarkeerd voor Daily`
        : `"${target.title}" uit Daily gehaald`,
      true
    );
  }

  function handleDailyNoteChange(taskId, noteText) {
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, dailyNote: noteText } : t)));
  }

  function handleDailyNoteBlur(taskId, noteText) {
    commitTasksChange(
      (prev) => prev.map((t) => (t.id === taskId ? { ...t, dailyNote: noteText } : t)),
      "Daily-notitie bijgewerkt"
    );
  }

  function handleSetTargetDate(taskId, nextDate) {
    const target = tasks.find((t) => t.id === taskId);
    commitTasksChange(
      (prev) =>
        prev.map((t) =>
          t.id === taskId
            ? {
                ...t,
                status: "todo",
                targetDate: nextDate || null
              }
            : t
        ),
      `Datum van "${target?.title || "taak"}"`
    );
    if (nextDate) {
      showToast(`Gepland op ${formatDutchDate(nextDate, todayStr)}`, true);
    } else {
      showToast("Verplaatst naar de backlog", true);
    }
  }

  function handleMoveTaskToListEdge(taskId, visibleTaskIds = [], edge = "top", listKind = "") {
    if (!taskId || !Array.isArray(visibleTaskIds) || visibleTaskIds.length < 2) return;
    const currentTasks = tasksRef.current || [];
    const targetTask = currentTasks.find((t) => t.id === taskId);
    if (!targetTask) return;

    if (listKind === "backlog" && backlogSort !== "manual") {
      setBacklogSort("manual");
    } else if (listKind === "all" && allTasksSort !== "manual") {
      setAllTasksSort("manual");
    }

    commitTasksChange(
      (prev) => moveTaskToListEdge(prev, taskId, visibleTaskIds, edge),
      `${edge === "bottom" ? "Onderaan" : "Bovenaan"} geplaatst: "${targetTask.title}"`
    );
    showToast(
      edge === "bottom" ? "Taak helemaal onderaan geplaatst" : "Taak helemaal bovenaan geplaatst",
      true
    );
  }

  function handleReorderTaskDrop(
    draggedId,
    targetId,
    position = "before",
    listKind = "",
    rawListDate = ""
  ) {
    if (!draggedId || !targetId || draggedId === targetId) return;
    const currentTasks = tasksRef.current || [];
    const draggedTask = currentTasks.find((t) => t.id === draggedId);
    const targetTask = currentTasks.find((t) => t.id === targetId);
    if (!draggedTask || !targetTask) return;

    const hasExplicitDateContext =
      rawListDate === "__backlog__" || (typeof rawListDate === "string" && rawListDate.length > 0);
    const nextTargetDate = rawListDate === "__backlog__" ? null : rawListDate || null;
    const shouldUpdateDate =
      hasExplicitDateContext && (draggedTask.targetDate || null) !== nextTargetDate;

    if (listKind === "backlog" && backlogSort !== "manual") {
      setBacklogSort("manual");
    } else if (listKind === "all" && allTasksSort !== "manual") {
      const sameDate = (draggedTask.targetDate || "") === (targetTask.targetDate || "");
      const isDateSort = allTasksSort === "date_asc" || allTasksSort === "date_desc";
      if (!isDateSort || !sameDate) {
        setAllTasksSort("manual");
      }
    }

    commitTasksChange(
      (prev) =>
        reorderTasksById(prev, draggedId, targetId, position, {
          updateTargetDate: shouldUpdateDate,
          nextTargetDate
        }),
      `Volgorde van "${draggedTask.title}"`
    );

    if (shouldUpdateDate) {
      showToast(
        nextTargetDate
          ? `Gepland op ${formatDutchDate(nextTargetDate, todayStr)} en volgorde bijgewerkt`
          : "Verplaatst naar backlog en volgorde bijgewerkt",
        true
      );
    } else {
      showToast("Volgorde bijgewerkt", true);
    }
  }

  const handleReorderTaskDropRef = useRef(null);
  const handleSetTargetDateRef = useRef(null);
  handleReorderTaskDropRef.current = handleReorderTaskDrop;
  handleSetTargetDateRef.current = handleSetTargetDate;

  const handleStartPointerDrag = useCallback((e, taskId) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    if (typeof pointerDragCleanupRef.current === "function") {
      pointerDragCleanupRef.current();
    }

    const pointerId = e.pointerId;
    const startY = e.clientY;
    let moved = false;
    let lastClientY = e.clientY;
    let autoScrollRaf = null;

    setDraggedTaskId(taskId);
    setDragOverTarget(null);
    setDragOverTaskInfo(null);
    dragOverTargetRef.current = null;
    dragOverTaskInfoRef.current = null;

    const runAutoScroll = () => {
      if (!moved) {
        autoScrollRaf = null;
        return;
      }
      const EDGE = 72;
      const vh = window.innerHeight || document.documentElement.clientHeight || 0;
      let delta = 0;
      if (lastClientY < EDGE) {
        delta = -Math.ceil(((EDGE - lastClientY) / EDGE) * 10);
      } else if (vh > 0 && lastClientY > vh - EDGE) {
        delta = Math.ceil(((lastClientY - (vh - EDGE)) / EDGE) * 10);
      }
      if (delta !== 0) {
        window.scrollBy(0, delta);
        autoScrollRaf = window.requestAnimationFrame(runAutoScroll);
      } else {
        autoScrollRaf = null;
      }
    };

    const onPointerMove = (ev) => {
      if (ev.pointerId !== pointerId) return;
      if (!moved && Math.abs(ev.clientY - startY) < 4) return;
      moved = true;
      lastClientY = ev.clientY;
      if (ev.cancelable) ev.preventDefault();

      if (!autoScrollRaf) {
        const EDGE = 72;
        const vh = window.innerHeight || document.documentElement.clientHeight || 0;
        if (lastClientY < EDGE || (vh > 0 && lastClientY > vh - EDGE)) {
          autoScrollRaf = window.requestAnimationFrame(runAutoScroll);
        }
      }

      const hit = document.elementFromPoint(ev.clientX, ev.clientY);
      const cardEl = hit?.closest?.("[data-task-id]");
      if (cardEl) {
        const overId = cardEl.getAttribute("data-task-id");
        if (overId && overId !== taskId) {
          const rect = cardEl.getBoundingClientRect();
          const position = ev.clientY < rect.top + rect.height / 2 ? "before" : "after";
          const listKind = cardEl.getAttribute("data-list-kind") || "";
          const rawListDate = cardEl.getAttribute("data-list-date") || "";
          const sectionTag = cardEl.getAttribute("data-section-tag") || "";
          const nextInfo = { taskId: overId, position, listKind, rawListDate, sectionTag };
          dragOverTargetRef.current = null;
          dragOverTaskInfoRef.current = nextInfo;
          setDragOverTarget((prev) => (prev === null ? prev : null));
          setDragOverTaskInfo((prev) =>
            prev &&
            prev.taskId === overId &&
            prev.position === position &&
            prev.sectionTag === sectionTag
              ? prev
              : nextInfo
          );
          return;
        }
      }

      const dayEl = hit?.closest?.("[data-drop-day]");
      if (dayEl) {
        const dropDay = dayEl.getAttribute("data-drop-day");
        dragOverTaskInfoRef.current = null;
        dragOverTargetRef.current = dropDay;
        setDragOverTaskInfo((prev) => (prev === null ? prev : null));
        setDragOverTarget((prev) => (prev === dropDay ? prev : dropDay));
        return;
      }

      const backlogEl = hit?.closest?.('[data-drop-zone="backlog"]');
      if (backlogEl) {
        dragOverTaskInfoRef.current = null;
        dragOverTargetRef.current = "backlog";
        setDragOverTaskInfo((prev) => (prev === null ? prev : null));
        setDragOverTarget((prev) => (prev === "backlog" ? prev : "backlog"));
        return;
      }

      dragOverTaskInfoRef.current = null;
      dragOverTargetRef.current = null;
      setDragOverTaskInfo((prev) => (prev === null ? prev : null));
      setDragOverTarget((prev) => (prev === null ? prev : null));
    };

    const cleanup = () => {
      if (autoScrollRaf) {
        window.cancelAnimationFrame(autoScrollRaf);
        autoScrollRaf = null;
      }
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("blur", onWindowBlur);
      pointerDragCleanupRef.current = null;
    };

    const finishDrag = (commit) => {
      const finalTaskInfo = dragOverTaskInfoRef.current;
      const finalTarget = dragOverTargetRef.current;
      cleanup();
      dragOverTaskInfoRef.current = null;
      dragOverTargetRef.current = null;
      setDraggedTaskId(null);
      setDragOverTarget(null);
      setDragOverTaskInfo(null);

      if (!commit || !moved) return;
      if (finalTaskInfo && finalTaskInfo.taskId && finalTaskInfo.taskId !== taskId) {
        handleReorderTaskDropRef.current?.(
          taskId,
          finalTaskInfo.taskId,
          finalTaskInfo.position,
          finalTaskInfo.listKind,
          finalTaskInfo.rawListDate
        );
      } else if (finalTarget === "backlog") {
        handleSetTargetDateRef.current?.(taskId, null);
      } else if (finalTarget) {
        handleSetTargetDateRef.current?.(taskId, finalTarget);
      }
    };

    const onPointerUp = (ev) => {
      if (ev.pointerId !== pointerId) return;
      finishDrag(true);
    };

    const onPointerCancel = (ev) => {
      if (ev.pointerId !== pointerId) return;
      finishDrag(false);
    };

    const onWindowBlur = () => {
      finishDrag(false);
    };

    pointerDragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", onWindowBlur);
  }, []);

  const projectTasks = useMemo(() => {
    if (activeProject === "all") return tasks;
    return tasks.filter((t) => (t.project || "werk") === activeProject);
  }, [tasks, activeProject]);

  function handleMoveRemainingDayTasksToTomorrow(sourceDateStr) {
    const tomorrowStr = addDaysStr(sourceDateStr, 1);
    const matchingIds = new Set(
      projectTasks
        .filter((t) => t.status === "todo" && t.targetDate === sourceDateStr)
        .map((t) => t.id)
    );
    if (matchingIds.size === 0) return;

    commitTasksChange(
      (prev) =>
        prev.map((t) => (matchingIds.has(t.id) ? { ...t, targetDate: tomorrowStr } : t)),
      `Resterende taken van ${formatDutchDate(sourceDateStr, todayStr)} naar morgen`
    );
    showToast(
      `${matchingIds.size} resterende ${
        matchingIds.size === 1 ? "taak" : "taken"
      } verplaatst naar ${formatDutchDate(tomorrowStr, todayStr)}`,
      true
    );
  }

  const weekDays = useMemo(() => {
    const base = parseDateStr(selectedDate) || new Date();
    const list = [];
    for (let i = -1; i <= 5; i++) {
      const d = new Date(base);
      d.setDate(base.getDate() + i);
      list.push(toDateStr(d));
    }
    return list;
  }, [selectedDate]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return projectTasks;
    return projectTasks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.notes && t.notes.toLowerCase().includes(q)) ||
        (t.dailyNote && t.dailyNote.toLowerCase().includes(q))
    );
  }, [projectTasks, searchQuery]);

  const overdueTasks = useMemo(() => {
    return filteredTasks
      .filter((t) => t.status === "todo" && t.targetDate && t.targetDate < todayStr)
      .sort(compareByBacklogOrder);
  }, [filteredTasks, todayStr]);

  function handleMoveAllOverdueToToday() {
    const overdueIds = new Set(overdueTasks.map((t) => t.id));
    if (overdueIds.size === 0) return;
    commitTasksChange(
      (prev) =>
        prev.map((t) =>
          overdueIds.has(t.id) ? { ...t, targetDate: todayStr, status: "todo" } : t
        ),
      "Alle overdue taken naar vandaag"
    );
    showToast(`${overdueIds.size} overdue taken verplaatst naar Vandaag`, true);
  }

  function handleDeleteTask(taskId) {
    const deleted = tasks.find((t) => t.id === taskId);
    commitTasksChange(
      (prev) => prev.filter((t) => t.id !== taskId),
      `"${deleted?.title || "Taak"}" verwijderen`
    );
    if (editingTask?.id === taskId) setEditingTask(null);
    showToast(`"${deleted?.title || "Taak"}" verwijderd`, true);
  }

  function handleSaveEdit(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (!editingTask || !editingTask.title.trim()) return;

    const nowIso = new Date().toISOString();
    commitTasksChange(
      (prev) =>
        prev.map((t) => {
          if (t.id !== editingTask.id) return t;
          const nextStatus = editingTask.status || "todo";
          const transitionedToDone = t.status !== "done" && nextStatus === "done";
          const nextCompletedAt = transitionedToDone
            ? nowIso
            : t.completedAt || null;
          return iosSync.decorateEditedTask(
            t,
            {
              ...t,
              title: editingTask.title.trim(),
              project: editingTask.project || "werk",
              targetDate: editingTask.targetDate || null,
              recurrenceBaseDate: editingTask.targetDate || null,
              notes: (editingTask.notes || "").trim(),
              daily: Boolean(editingTask.daily),
              dailyNote: editingTask.dailyNote || "",
              status: nextStatus,
              ...(nextCompletedAt ? { completedAt: nextCompletedAt } : {}),
              recurrence: editingTask.recurrence || {
                type: "none",
                interval: 1,
                unit: "days",
                mode: "from_completion"
              }
            },
            editingTask
          );
        }),
      `Bewerken van "${editingTask.title.trim()}"`
    );
    setEditingTask(null);
    showToast("Taak bijgewerkt", true);
  }

  function toggleHistoryExpand(taskId) {
    setExpandedHistoryIds((prev) => ({ ...prev, [taskId]: !prev[taskId] }));
  }

  function toggleNotesExpand(taskId) {
    setExpandedNotesIds((prev) => ({ ...prev, [taskId]: !prev[taskId] }));
  }

  function handleExportJson() {
    setMenuOpen(false);
    const blob = new Blob([JSON.stringify(tasks, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `focusflow-backup-${todayStr}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Backup (JSON) gedownload");
  }

  function handleImportJson(e) {
    setMenuOpen(false);
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        if (!Array.isArray(parsed)) throw new Error("Ongeldig formaat");
        const normalized = parsed.map(normalizeTask);
        commitTasksChange(normalized, "JSON-import");
        showToast(`${normalized.length} taken geïmporteerd`, true);
      } catch {
        setSyncError("Kon het JSON-bestand niet inlezen.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  const selectedDateTodoTasks = useMemo(() => {
    return filteredTasks
      .filter((t) => t.status === "todo" && t.targetDate === selectedDate)
      .sort(compareByBacklogOrder);
  }, [filteredTasks, selectedDate]);

  const selectedDateDoneTasks = useMemo(() => {
    return filteredTasks.filter((t) => {
      if (
        t.status === "done" &&
        (t.targetDate === selectedDate || (!t.targetDate && selectedDate === todayStr))
      ) {
        return true;
      }
      if (Array.isArray(t.completions)) {
        return t.completions.some((c) => {
          const cDate = c.completedAt ? toDateStr(new Date(c.completedAt)) : c.scheduledDate;
          return cDate === selectedDate;
        });
      }
      return false;
    });
  }, [filteredTasks, selectedDate, todayStr]);

  const dailyMarkedTasks = useMemo(() => {
    return filteredTasks.filter((t) => Boolean(t.daily)).sort(compareByBacklogOrder);
  }, [filteredTasks]);

  const todayPlannedTasks = useMemo(() => {
    return filteredTasks
      .filter((t) => t.targetDate === todayStr)
      .sort(compareByBacklogOrder);
  }, [filteredTasks, todayStr]);

  const backlogTasks = useMemo(() => {
    const filtered = filteredTasks
      .filter((t) => t.status === "todo" && !t.targetDate)
      .filter((t) => {
        if (backlogFilter === "recurring") return t.recurrence && t.recurrence.type !== "none";
        if (backlogFilter === "notes") return hasMarkdownContent(t.notes);
        return true;
      });
    return sortTasksList(filtered, backlogSort);
  }, [filteredTasks, backlogFilter, backlogSort]);

  const allTasksCounts = useMemo(() => {
    let upcoming = 0;
    let open = 0;
    let done = 0;
    for (const t of filteredTasks) {
      if (t.status === "done") {
        done += 1;
      } else {
        open += 1;
        if (t.targetDate && t.targetDate > todayStr) {
          upcoming += 1;
        }
      }
    }
    return { upcoming, open, done };
  }, [filteredTasks, todayStr]);

  const allTasksList = useMemo(() => {
    const filtered = filteredTasks.filter((t) => {
      if (allTasksFilter === "done") return t.status === "done";
      if (allTasksFilter === "open") return t.status === "todo";
      return t.status === "todo" && Boolean(t.targetDate && t.targetDate > todayStr);
    });
    return sortTasksList(filtered, allTasksSort);
  }, [filteredTasks, allTasksFilter, allTasksSort, todayStr]);

  const upcomingDaysList = useMemo(() => {
    return Array.from({ length: 7 }, (_, idx) => addDaysStr(todayStr, idx));
  }, [todayStr]);

  const logbookEntriesByDate = useMemo(() => {
    const entries = [];
    for (const t of filteredTasks) {
      if (Array.isArray(t.completions) && t.completions.length > 0) {
        t.completions.forEach((c, idx) => {
          const dtStr = c.completedAt
            ? toDateStr(new Date(c.completedAt))
            : c.scheduledDate || todayStr;
          entries.push({
            key: `${t.id}-${idx}-${c.completedAt || idx}`,
            taskId: t.id,
            title: t.title,
            project: t.project || "werk",
            completedAt: c.completedAt,
            dateStr: dtStr,
            isRecurring: Boolean(t.recurrence && t.recurrence.type !== "none"),
            nextDue: t.targetDate
          });
        });
      } else if (t.status === "done") {
        const dtStr = t.completedAt ? toDateStr(new Date(t.completedAt)) : t.targetDate || todayStr;
        entries.push({
          key: `${t.id}-done`,
          taskId: t.id,
          title: t.title,
          project: t.project || "werk",
          completedAt: t.completedAt,
          dateStr: dtStr,
          isRecurring: false,
          nextDue: null
        });
      }
    }

    entries.sort((a, b) => {
      if (a.completedAt && b.completedAt) {
        return new Date(b.completedAt) - new Date(a.completedAt);
      }
      return b.dateStr.localeCompare(a.dateStr);
    });

    const grouped = new Map();
    for (const item of entries) {
      if (!grouped.has(item.dateStr)) grouped.set(item.dateStr, []);
      grouped.get(item.dateStr).push(item);
    }
    return Array.from(grouped.entries());
  }, [filteredTasks, todayStr]);

  const {
    openFeedbackCount,
    activeFeedbackItems,
    archivedFeedbackItems,
    processedTodayFeedbackCount
  } = useMemo(() => {
    const active = [];
    const archived = [];
    let openCount = 0;
    let processedToday = 0;

    for (const item of feedbackItems) {
      if (!item.processed) {
        active.push(item);
        openCount += 1;
        continue;
      }
      const processedDate = item.processedAt ? new Date(item.processedAt) : null;
      const isValidDate = processedDate && !Number.isNaN(processedDate.getTime());
      if (isValidDate && toDateStr(processedDate) >= todayStr) {
        active.push(item);
        processedToday += 1;
      } else {
        archived.push(item);
      }
    }

    return {
      openFeedbackCount: openCount,
      activeFeedbackItems: active,
      archivedFeedbackItems: archived,
      processedTodayFeedbackCount: processedToday
    };
  }, [feedbackItems, todayStr]);

  const visibleFeedbackItems =
    feedbackListTab === "archive" ? archivedFeedbackItems : activeFeedbackItems;

  const openInvoicesCount = useMemo(
    () => invoices.filter((inv) => inv.status !== "betaald").length,
    [invoices]
  );

  const navTabs = useMemo(() => {
    const baseTabs = [
      { id: "split", label: "Beide" },
      { id: "day", label: "Per Dag" },
      { id: "daily", label: `Daily (${dailyMarkedTasks.length})` },
      { id: "backlog", label: `Backlog (${backlogTasks.length})` },
      { id: "all", label: `Alle taken (${allTasksCounts.upcoming})` },
      { id: "overdue", label: `Overdue (${overdueTasks.length})` }
    ];
    if (activeProject === "verburch") {
      return [...baseTabs, { id: "invoices", label: `Facturen (${openInvoicesCount})` }];
    }
    return baseTabs;
  }, [
    activeProject,
    dailyMarkedTasks.length,
    backlogTasks.length,
    allTasksCounts.upcoming,
    overdueTasks.length,
    openInvoicesCount
  ]);

  const accountLabel =
    user && !user.isAnonymous
      ? user.displayName || user.email || "Google-account"
      : "Niet ingelogd met Google";

  const sharedTaskCardProps = {
    activeProject,
    todayStr,
    accent,
    iosSync,
    expandedHistoryIds,
    expandedNotesIds,
    openMoveMenuKey,
    setOpenMoveMenuKey,
    onMoveTaskToListEdge: handleMoveTaskToListEdge,
    draggedTaskId,
    dragOverTaskInfo,
    setDraggedTaskId,
    setDragOverTarget,
    setDragOverTaskInfo,
    onStartPointerDrag: handleStartPointerDrag,
    onReorderTaskDrop: handleReorderTaskDrop,
    setEditingTask,
    onToggleComplete: handleToggleComplete,
    onToggleDaily: handleToggleDaily,
    onDeleteTask: handleDeleteTask,
    onSetTargetDate: handleSetTargetDate,
    onToggleNotesExpand: toggleNotesExpand,
    onToggleHistoryExpand: toggleHistoryExpand
  };

  const sharedDailyCardProps = {
    activeProject,
    todayStr,
    accent,
    expandedNotesIds,
    openMoveMenuKey,
    setOpenMoveMenuKey,
    onMoveTaskToListEdge: handleMoveTaskToListEdge,
    draggedTaskId,
    dragOverTaskInfo,
    setDraggedTaskId,
    setDragOverTarget,
    setDragOverTaskInfo,
    onStartPointerDrag: handleStartPointerDrag,
    onReorderTaskDrop: handleReorderTaskDrop,
    setEditingTask,
    onToggleComplete: handleToggleComplete,
    onToggleDaily: handleToggleDaily,
    onToggleNotesExpand: toggleNotesExpand,
    onDailyNoteChange: handleDailyNoteChange,
    onDailyNoteBlur: handleDailyNoteBlur
  };

  const overdueTaskIds = useMemo(() => overdueTasks.map((t) => t.id), [overdueTasks]);
  const selectedDateTodoTaskIds = useMemo(
    () => selectedDateTodoTasks.map((t) => t.id),
    [selectedDateTodoTasks]
  );
  const backlogTaskIds = useMemo(() => backlogTasks.map((t) => t.id), [backlogTasks]);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip pb-24">
      {(pullDistance > 0 || isPullRefreshing) && (
        <div
          className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center transition-transform duration-150"
          style={{
            transform: `translateY(${Math.max(8, pullDistance - 34)}px)`
          }}
          aria-live="polite"
        >
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-md backdrop-blur dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200">
            <span
              className={`inline-block text-sm leading-none ${
                isPullRefreshing ? "animate-spin" : "transition-transform duration-150"
              }`}
              style={
                !isPullRefreshing
                  ? { transform: `rotate(${pullDistance >= 68 ? 180 : 0}deg)` }
                  : undefined
              }
            >
              ↻
            </span>
            <span>
              {isPullRefreshing
                ? "Vernieuwen..."
                : pullDistance >= 68
                ? "Laat los om te vernieuwen"
                : "Sleep omlaag om te vernieuwen"}
            </span>
          </div>
        </div>
      )}

      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto max-w-7xl px-2.5 py-2 space-y-2 sm:px-4 sm:py-3 sm:space-y-2.5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 sm:pb-2.5 dark:border-slate-800">
            <div
              className="no-scrollbar ff-scroll-x flex min-w-0 flex-1 items-center gap-1 overflow-x-auto sm:flex-wrap sm:gap-1.5"
              role="group"
              aria-label="Projecten"
            >
              <button
                type="button"
                onClick={() => setActiveProject("all")}
                className={`shrink-0 inline-flex items-center gap-1.5 sm:gap-2 rounded-xl border px-2.5 py-1 sm:px-3.5 sm:py-1.5 text-xs font-bold transition ${
                  activeProject === "all"
                    ? "border-transparent bg-purple-600 text-white shadow-sm"
                    : "border-purple-200 bg-purple-50/70 text-purple-800 hover:bg-purple-100 dark:border-purple-900/70 dark:bg-purple-950/30 dark:text-purple-300 dark:hover:bg-purple-950/60"
                }`}
              >
                <span>Alle</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    activeProject === "all"
                      ? "bg-white/20 text-white"
                      : "bg-white/80 text-purple-800 dark:bg-slate-900/80 dark:text-purple-200"
                  }`}
                >
                  {tasks.filter((t) => t.status === "todo").length}
                </span>
              </button>

              {PROJECTS.map((proj) => {
                const isActive = activeProject === proj.id;
                const activeStyles =
                  proj.id === "werk"
                    ? "bg-blue-600 text-white shadow-sm"
                    : proj.id === "verburch"
                    ? "bg-orange-600 text-white shadow-sm"
                    : "bg-emerald-600 text-white shadow-sm";
                const inactiveStyles =
                  proj.id === "werk"
                    ? "border-blue-200 bg-blue-50/70 text-blue-800 hover:bg-blue-100 dark:border-blue-900/70 dark:bg-blue-950/30 dark:text-blue-300 dark:hover:bg-blue-950/60"
                    : proj.id === "verburch"
                    ? "border-orange-200 bg-orange-50/70 text-orange-800 hover:bg-orange-100 dark:border-orange-900/70 dark:bg-orange-950/30 dark:text-orange-300 dark:hover:bg-orange-950/60"
                    : "border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/70 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/60";

                const count = tasks.filter(
                  (t) => (t.project || "werk") === proj.id && t.status === "todo"
                ).length;

                return (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => setActiveProject(proj.id)}
                    className={`shrink-0 inline-flex items-center gap-1.5 sm:gap-2 rounded-xl border px-2.5 py-1 sm:px-3.5 sm:py-1.5 text-xs font-bold transition ${
                      isActive ? `${activeStyles} border-transparent` : inactiveStyles
                    }`}
                  >
                    <span>{proj.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                        isActive
                          ? "bg-white/20 text-white"
                          : "bg-white/80 text-slate-700 dark:bg-slate-900/80 dark:text-slate-200"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <div
                className={`relative flex h-7 w-7 items-center justify-center rounded-lg shadow-sm ${accent.primaryBtn}`}
                title={`FocusFlow (${syncStatus})`}
              >
                <FocusFlowMark className="h-4 w-4" />
                {syncStatus.includes("Fout") && (
                  <span
                    className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900 sm:hidden"
                    aria-hidden="true"
                  />
                )}
              </div>
              <span className="hidden text-sm font-bold sm:inline">FocusFlow</span>
              <span
                className={`hidden text-xs font-medium sm:inline ${
                  isSyncing
                    ? "text-amber-500 dark:text-amber-400 animate-pulse"
                    : syncStatus === "Lokaal" || syncStatus === "Alleen lokaal"
                    ? "text-slate-500 dark:text-slate-500"
                    : syncStatus.includes("Fout")
                    ? "text-rose-500 dark:text-rose-400"
                    : "text-emerald-500 dark:text-emerald-400"
                }`}
              >
                {syncStatus}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-2">
              <div ref={menuRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-expanded={menuOpen}
                  aria-label="Menu"
                  title="Menu"
                  className="relative inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <HamburgerMenuIcon className="h-4 w-4" />
                  {openFeedbackCount > 0 && (
                    <span
                      className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white dark:ring-slate-900"
                      aria-hidden="true"
                    />
                  )}
                </button>

                {menuOpen && (
                  <div className="absolute left-0 z-30 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-800 dark:bg-slate-900">
                    <div className="border-b border-slate-100 px-3 py-2.5 dark:border-slate-800">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Account
                      </div>
                      <div className="mt-0.5 truncate text-xs font-medium text-slate-800 dark:text-slate-100">
                        {accountLabel}
                      </div>
                      {user && !user.isAnonymous && user.email && user.displayName && (
                        <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {user.email}
                        </div>
                      )}
                    </div>

                    <div className="py-1 space-y-0.5">
                      <button
                        type="button"
                        onClick={handleUndo}
                        disabled={undoStack.length === 0}
                        title={
                          undoStack.length > 0
                            ? `Ongedaan maken: ${undoStack[undoStack.length - 1].label}`
                            : "Niets om ongedaan te maken"
                        }
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium ${
                          undoStack.length > 0
                            ? "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                            : "cursor-not-allowed text-slate-400 opacity-50 dark:text-slate-600"
                        }`}
                      >
                        <span>Ongedaan maken</span>
                        {undoStack.length > 0 ? (
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] dark:bg-slate-800">
                            {undoStack.length}
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-600">↺</span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setViewMode("logbook");
                          setMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium ${
                          viewMode === "logbook"
                            ? accent.badge
                            : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        }`}
                      >
                        <span>Logboek</span>
                        <span>✓</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setFeedbackModalOpen(true);
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <span>Feedback geven</span>
                        <span className="text-slate-400">✎</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setFeedbackCopied(false);
                          setFeedbackListTab("active");
                          setFeedbackListModalOpen(true);
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <span>Alle feedback</span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] dark:bg-slate-800">
                          {openFeedbackCount} open / {feedbackItems.length}
                        </span>
                      </button>

                      <IosSyncMenuButton
                        controller={iosSync}
                        onSelect={() => setMenuOpen(false)}
                      />

                      <button
                        type="button"
                        onClick={() => {
                          setDarkMode((d) => !d);
                          setMenuOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <span>Dark mode</span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] dark:bg-slate-800">
                          {darkMode ? "Aan (🌙)" : "Uit (☀)"}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={handleExportJson}
                        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <span>Export (JSON)</span>
                        <span className="text-slate-400">↓</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          fileInputRef.current?.click();
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <span>Import (JSON)</span>
                        <span className="text-slate-400">↑</span>
                      </button>
                    </div>

                    {user && !user.isAnonymous && (
                      <div className="border-t border-slate-100 pt-1 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={handleGoogleLogout}
                          className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                        >
                          <span>Uitloggen</span>
                          <span>→|</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <nav className="no-scrollbar ff-scroll-x flex min-w-0 flex-nowrap items-center overflow-x-auto whitespace-nowrap rounded-xl bg-slate-100 p-1 text-xs font-medium dark:bg-slate-800">
                {navTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setViewMode(tab.id)}
                    className={`shrink-0 rounded-lg px-3 py-1.5 transition ${
                      viewMode === tab.id
                        ? accent.activeTab
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </nav>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {(!user || user.isAnonymous) && (
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${accent.primaryBtn}`}
                >
                  Inloggen met Google
                </button>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleImportJson}
                className="hidden"
              />
            </div>
          </div>
        </div>
      </header>

      {syncError && (
        <div className="mx-auto mt-3 max-w-7xl px-4">
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200">
            <strong>Melding:</strong> {syncError}
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-7xl px-2.5 pt-2.5 sm:px-4 sm:pt-5">
        {viewMode === "invoices" && activeProject === "verburch" && (
          <FocusFlowInvoicesSection
            invoices={invoices}
            invoiceDefaults={invoiceDefaults}
            todayStr={todayStr}
            accent={accent}
            onSaveInvoice={handleSaveInvoice}
            onDeleteInvoice={handleDeleteInvoice}
            onUpdateInvoiceQuick={handleUpdateInvoiceQuick}
            onSaveDefaults={handleSaveInvoiceDefaults}
            onShowToast={showToast}
          />
        )}

        {viewMode === "daily" && (
          <DailyView
            dailyMarkedTasks={dailyMarkedTasks}
            todayPlannedTasks={todayPlannedTasks}
            todayStr={todayStr}
            accent={accent}
            onOpenNewTask={openNewTaskModal}
            dailyCardProps={sharedDailyCardProps}
          />
        )}

        {viewMode === "overdue" && (
          <OverdueView
            overdueTasks={overdueTasks}
            todayStr={todayStr}
            accent={accent}
            onMoveAllOverdueToToday={handleMoveAllOverdueToToday}
            onOpenNewTask={openNewTaskModal}
            taskCardProps={sharedTaskCardProps}
          />
        )}

        {viewMode === "logbook" && (
          <LogbookView
            logbookEntriesByDate={logbookEntriesByDate}
            activeProject={activeProject}
            todayStr={todayStr}
          />
        )}

        {viewMode === "all" && (
          <AllTasksView
            allTasksList={allTasksList}
            allTasksCounts={allTasksCounts}
            allTasksFilter={allTasksFilter}
            setAllTasksFilter={setAllTasksFilter}
            allTasksSort={allTasksSort}
            setAllTasksSort={setAllTasksSort}
            allTasksSortOpen={allTasksSortOpen}
            setAllTasksSortOpen={setAllTasksSortOpen}
            allTasksSortRef={allTasksSortRef}
            searchOpen={searchOpen}
            setSearchOpen={setSearchOpen}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            searchInputRef={searchInputRef}
            todayStr={todayStr}
            accent={accent}
            onOpenNewTask={openNewTaskModal}
            taskCardProps={sharedTaskCardProps}
          />
        )}

        {!["daily", "overdue", "logbook", "invoices", "all"].includes(viewMode) && (
          <div
            className={`grid gap-4 sm:gap-6 ${
              viewMode === "split" ? "lg:grid-cols-12" : "grid-cols-1"
            }`}
          >
            {(viewMode === "split" || viewMode === "day") && (
              <section
                className={`min-w-0 border-0 bg-transparent p-0 shadow-none sm:rounded-2xl sm:border sm:border-slate-200 sm:bg-white sm:p-5 sm:shadow-sm dark:sm:border-slate-800 dark:sm:bg-slate-900 ${
                  viewMode === "split" ? "lg:col-span-7" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-bold">Dagplanning</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {formatFullDutchDate(selectedDate)}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedDate(todayStr)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      Vandaag
                    </button>
                    <div className="flex flex-row items-center rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setDayLayout("focus")}
                        aria-label="Dagfocus"
                        title="Dagfocus"
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition ${
                          dayLayout === "focus"
                            ? accent.activeTab
                            : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                        }`}
                      >
                        <CalendarIcon className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDayLayout("agenda")}
                        aria-label="Per dag onder elkaar"
                        title="Per dag onder elkaar"
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition ${
                          dayLayout === "agenda"
                            ? accent.activeTab
                            : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                        }`}
                      >
                        <ListIcon className="h-4 w-4" />
                      </button>
                    </div>
                    <NewTaskTriggerButton
                      options={{ date: selectedDate || toDateStr(), daily: false }}
                      label="Nieuwe taak voor deze dag toevoegen"
                      onOpenNewTask={openNewTaskModal}
                    />
                  </div>
                </div>

                {overdueTasks.length > 0 && (
                  <div className="mt-3 sm:mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-2.5 sm:p-3.5 dark:border-amber-900/70 dark:bg-amber-950/30">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                        Verlopen taken ({overdueTasks.length})
                      </span>
                      <button
                        type="button"
                        onClick={handleMoveAllOverdueToToday}
                        className="rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-700"
                      >
                        Alles naar vandaag
                      </button>
                    </div>
                    <div className="space-y-2">
                      {overdueTasks.map((t, idx) => (
                        <TaskCard
                          key={t.id}
                          task={t}
                          listKind="overdue"
                          listTaskIds={overdueTaskIds}
                          taskIndex={idx}
                          showScheduleActions
                          {...sharedTaskCardProps}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {dayLayout === "focus" ? (
                  <>
                    <div className="mt-3 sm:mt-4 grid grid-cols-7 gap-1 sm:gap-1.5">
                      {weekDays.map((dStr) => {
                        const isSelected = dStr === selectedDate;
                        const isToday = dStr === todayStr;
                        const count = projectTasks.filter(
                          (t) => t.status === "todo" && t.targetDate === dStr
                        ).length;
                        const dObj = parseDateStr(dStr);
                        const wd = dObj
                          ? dObj.toLocaleDateString("nl-NL", { weekday: "short" })
                          : "";

                        return (
                          <button
                            key={dStr}
                            type="button"
                            data-drop-day={dStr}
                            onClick={() => setSelectedDate(dStr)}
                            onDragOver={(e) => {
                              e.preventDefault();
                              setDragOverTarget(dStr);
                            }}
                            onDragLeave={() => setDragOverTarget(null)}
                            onDrop={(e) => {
                              e.preventDefault();
                              setDragOverTarget(null);
                              if (draggedTaskId) {
                                handleSetTargetDate(draggedTaskId, dStr);
                                setDraggedTaskId(null);
                              }
                            }}
                            className={`flex min-w-0 flex-col items-center rounded-xl border p-1 sm:p-2 text-center transition ${
                              isSelected
                                ? accent.selectedDay
                                : dragOverTarget === dStr
                                ? "border-slate-400 bg-slate-100 dark:bg-slate-800"
                                : `border-slate-200 bg-white sm:bg-slate-50/70 ${accent.borderHover} dark:border-slate-800 dark:bg-slate-900 sm:dark:bg-slate-950/50`
                            }`}
                          >
                            <span className="text-[11px] uppercase opacity-80">{wd}</span>
                            <span className="mt-0.5 text-sm font-bold">
                              {dObj ? dObj.getDate() : dStr}
                            </span>
                            <span
                              className={`mt-1 rounded-full px-1.5 text-[10px] font-medium ${
                                isSelected
                                  ? "bg-white/20 text-white"
                                  : count > 0
                                  ? accent.badge
                                  : "text-slate-400"
                              }`}
                            >
                              {count}
                            </span>
                            {isToday && !isSelected && (
                              <span className="mt-0.5 h-1 w-1 rounded-full bg-current opacity-60" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-3 sm:mt-5 space-y-2 sm:space-y-2.5">
                      {selectedDateTodoTasks.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-200 bg-white/70 p-4 sm:p-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
                          Geen openstaande taken gepland voor{" "}
                          {formatDutchDate(selectedDate, todayStr).toLowerCase()}.
                        </div>
                      ) : (
                        selectedDateTodoTasks.map((t, idx) => (
                          <TaskCard
                            key={t.id}
                            task={t}
                            listKind="day"
                            listDate={selectedDate}
                            listTaskIds={selectedDateTodoTaskIds}
                            taskIndex={idx}
                            showScheduleActions
                            {...sharedTaskCardProps}
                          />
                        ))
                      )}
                    </div>

                    {selectedDateTodoTasks.length > 0 && (
                      <div className="mt-4 flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleMoveRemainingDayTasksToTomorrow(selectedDate)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${accent.badge}`}
                        >
                          Resterende naar morgen ({selectedDateTodoTasks.length})
                        </button>
                      </div>
                    )}

                    <div className="mt-4 border-t border-slate-200/80 pt-3 sm:mt-6 sm:border-slate-100 sm:pt-4 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => setShowDoneInDay((v) => !v)}
                        className="flex w-full items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                      >
                        <span>Afgerond op deze dag ({selectedDateDoneTasks.length})</span>
                        <span>{showDoneInDay ? "Verberg ▲" : "Toon ▼"}</span>
                      </button>
                      {showDoneInDay && selectedDateDoneTasks.length > 0 && (
                        <div className="mt-3 space-y-2">
                          {selectedDateDoneTasks.map((t) => (
                            <TaskCard
                              key={`${t.id}-done`}
                              task={t}
                              isCompletedEntry
                              {...sharedTaskCardProps}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="mt-3 sm:mt-4 space-y-3 sm:space-y-5">
                    {upcomingDaysList.map((dStr) => {
                      const dayItems = filteredTasks
                        .filter((t) => t.status === "todo" && t.targetDate === dStr)
                        .sort(compareByBacklogOrder);
                      const dayItemIds = dayItems.map((t) => t.id);
                      return (
                        <div
                          key={dStr}
                          data-drop-day={dStr}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDragOverTarget(dStr);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            setDragOverTarget(null);
                            if (draggedTaskId) {
                              handleSetTargetDate(draggedTaskId, dStr);
                              setDraggedTaskId(null);
                            }
                          }}
                          className={`rounded-xl border p-2.5 sm:p-3.5 ${
                            dragOverTarget === dStr
                              ? "border-slate-400 bg-slate-100/70 dark:bg-slate-800/50"
                              : "border-slate-200/80 bg-white/70 sm:bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/50 sm:dark:bg-slate-950/40"
                          }`}
                        >
                          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-bold">
                              {formatDutchDate(dStr, todayStr)}{" "}
                              <span className="font-normal text-xs text-slate-500">({dStr})</span>
                            </h3>
                            <div className="flex items-center gap-2">
                              {dayItems.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleMoveRemainingDayTasksToTomorrow(dStr)}
                                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${accent.badge}`}
                                >
                                  Resterende naar morgen
                                </button>
                              )}
                              <span className="text-xs text-slate-500">{dayItems.length} taken</span>
                            </div>
                          </div>
                          {dayItems.length === 0 ? (
                            <p className="text-xs text-slate-400">Geen taken gepland.</p>
                          ) : (
                            <div className="space-y-2">
                              {dayItems.map((t, idx) => (
                                <TaskCard
                                  key={t.id}
                                  task={t}
                                  listKind="day"
                                  listDate={dStr}
                                  listTaskIds={dayItemIds}
                                  taskIndex={idx}
                                  showScheduleActions
                                  {...sharedTaskCardProps}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {(viewMode === "split" || viewMode === "backlog") && (
              <section
                data-drop-zone="backlog"
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverTarget("backlog");
                }}
                onDragLeave={() => setDragOverTarget(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverTarget(null);
                  if (draggedTaskId) {
                    handleSetTargetDate(draggedTaskId, null);
                    setDraggedTaskId(null);
                  }
                }}
                className={`min-w-0 transition sm:rounded-2xl sm:border sm:p-5 sm:shadow-sm ${
                  dragOverTarget === "backlog"
                    ? "rounded-xl border border-slate-400 bg-slate-100/60 p-2 dark:bg-slate-800/40"
                    : "border-0 bg-transparent p-0 shadow-none sm:border-slate-200 sm:bg-white dark:sm:border-slate-800 dark:sm:bg-slate-900"
                } ${viewMode === "split" ? "lg:col-span-5" : ""}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-bold">Backlog</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Nog niet gepland werk ({backlogTasks.length})
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (searchOpen || searchQuery) {
                          setSearchQuery("");
                          setSearchOpen(false);
                        } else {
                          setSearchOpen(true);
                        }
                      }}
                      aria-label="Zoek taken"
                      aria-expanded={searchOpen || Boolean(searchQuery)}
                      title={searchOpen || searchQuery ? "Zoekbalk sluiten" : "Zoeken"}
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                        searchOpen || searchQuery
                          ? `${accent.badge} border-transparent`
                          : "border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      }`}
                    >
                      <SearchIcon className="h-4 w-4" />
                    </button>
                    <div className="relative" ref={backlogSortRef}>
                      <button
                        type="button"
                        onClick={() => setBacklogSortOpen((o) => !o)}
                        aria-label="Backlog sorteren"
                        aria-expanded={backlogSortOpen}
                        title={`Sorteren: ${
                          BACKLOG_SORT_OPTIONS.find((opt) => opt.id === backlogSort)?.label ||
                          "Handmatige volgorde"
                        }`}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                          backlogSort !== "manual"
                            ? `${accent.badge} border-transparent`
                            : "border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        }`}
                      >
                        <SortIcon className="h-4 w-4" />
                      </button>

                      {backlogSortOpen && (
                        <div className="absolute right-0 top-full z-20 mt-1.5 w-44 rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                          <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                            Sorteren op
                          </div>
                          {BACKLOG_SORT_OPTIONS.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setBacklogSort(opt.id);
                                setBacklogSortOpen(false);
                              }}
                              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                                backlogSort === opt.id
                                  ? `${accent.badge} font-semibold`
                                  : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                              }`}
                            >
                              <span>{opt.label}</span>
                              {backlogSort === opt.id && (
                                <CheckmarkIcon className="h-3.5 w-3.5 shrink-0" />
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <NewTaskTriggerButton
                      options={{ date: "", daily: false }}
                      label="Nieuwe taak in backlog toevoegen"
                      onOpenNewTask={openNewTaskModal}
                    />
                  </div>
                </div>

                {(searchOpen || searchQuery) && (
                  <div className="mt-3 flex items-center gap-1.5">
                    <div className="relative flex flex-1 items-center">
                      <SearchIcon className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            setSearchQuery("");
                            setSearchOpen(false);
                          }
                        }}
                        placeholder="Filter op titel of notitie..."
                        aria-label="Zoek taken op titel of notitie"
                        className={`w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs outline-none ${accent.focusRing} dark:border-slate-700 dark:bg-slate-950`}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setSearchOpen(false);
                      }}
                      aria-label="Zoekbalk sluiten"
                      title="Sluiten"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      ✕
                    </button>
                  </div>
                )}

                <div className="mt-3 inline-flex rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800">
                  {[
                    { id: "all", label: "Alles" },
                    { id: "recurring", label: "Terugkerend" },
                    { id: "notes", label: "Met notitie" }
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setBacklogFilter(f.id)}
                      className={`rounded-md px-2.5 py-1 ${
                        backlogFilter === f.id
                          ? accent.activeTab
                          : "text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="mt-3 sm:mt-4 space-y-2 sm:space-y-2.5">
                  {backlogTasks.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-white/70 p-4 sm:p-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
                      Geen taken in de backlog voor dit filter.
                    </div>
                  ) : (
                    backlogTasks.map((t, idx) => (
                      <TaskCard
                        key={t.id}
                        task={t}
                        listKind="backlog"
                        listDate={null}
                        listTaskIds={backlogTaskIds}
                        taskIndex={idx}
                        showScheduleActions
                        {...sharedTaskCardProps}
                      />
                    ))
                  )}
                </div>
              </section>
            )}
          </div>
        )}

        <NewTaskModal
          open={newTaskModalOpen}
          activeProject={activeProject}
          todayStr={todayStr}
          accent={accent}
          iosSync={iosSync}
          isRestoredDraftActive={isRestoredDraftActive}
          newTaskTitleRef={newTaskTitleRef}
          newTaskTitle={newTaskTitle}
          setNewTaskTitle={setNewTaskTitle}
          newTaskProject={newTaskProject}
          setNewTaskProject={setNewTaskProject}
          newTaskDate={newTaskDate}
          setNewTaskDate={setNewTaskDate}
          newTaskNotes={newTaskNotes}
          setNewTaskNotes={setNewTaskNotes}
          newTaskDaily={newTaskDaily}
          setNewTaskDaily={setNewTaskDaily}
          newTaskRecType={newTaskRecType}
          setNewTaskRecType={setNewTaskRecType}
          newTaskRecInterval={newTaskRecInterval}
          setNewTaskRecInterval={setNewTaskRecInterval}
          newTaskRecUnit={newTaskRecUnit}
          setNewTaskRecUnit={setNewTaskRecUnit}
          newTaskRecMode={newTaskRecMode}
          setNewTaskRecMode={setNewTaskRecMode}
          showNewTaskOptions={showNewTaskOptions}
          setShowNewTaskOptions={setShowNewTaskOptions}
          setNewTaskFieldTouched={setNewTaskFieldTouched}
          onResetDraft={resetNewTaskDraftToDefault}
          onCloseWithoutSave={closeNewTaskModalWithoutSave}
          onAddTask={handleAddTaskFromModal}
        />
      </main>

      <FeedbackListModal
        open={feedbackListModalOpen}
        accent={accent}
        feedbackItems={feedbackItems}
        openFeedbackCount={openFeedbackCount}
        processedTodayFeedbackCount={processedTodayFeedbackCount}
        activeFeedbackItems={activeFeedbackItems}
        archivedFeedbackItems={archivedFeedbackItems}
        visibleFeedbackItems={visibleFeedbackItems}
        feedbackListTab={feedbackListTab}
        setFeedbackListTab={setFeedbackListTab}
        listFeedbackDraft={listFeedbackDraft}
        setListFeedbackDraft={setListFeedbackDraft}
        feedbackCopied={feedbackCopied}
        editingFeedbackId={editingFeedbackId}
        editingFeedbackText={editingFeedbackText}
        setEditingFeedbackText={setEditingFeedbackText}
        onCloseWithoutSave={closeFeedbackListModalWithoutSave}
        onCopyAllForGemini={handleCopyFeedbackForGemini}
        onAddFeedbackInList={handleAddFeedbackInList}
        onCopySingleFeedback={handleCopySingleFeedback}
        onStartEditFeedback={handleStartEditFeedback}
        onCancelEditFeedback={handleCancelEditFeedback}
        onSaveFeedbackEdit={handleSaveFeedbackEdit}
        onToggleFeedbackProcessed={handleToggleFeedbackProcessed}
        onDeleteFeedback={handleDeleteFeedback}
      />

      <EditTaskModal
        editingTask={editingTask}
        setEditingTask={setEditingTask}
        editFormRef={editFormRef}
        accent={accent}
        onCloseWithoutSave={closeEditModalWithoutSave}
        onSaveEdit={handleSaveEdit}
      />

      <FeedbackCreateModal
        open={feedbackModalOpen}
        accent={accent}
        feedbackInputRef={feedbackInputRef}
        feedbackText={feedbackText}
        setFeedbackText={setFeedbackText}
        onCloseWithoutSave={closeFeedbackModalWithoutSave}
        onSubmit={handleSubmitFeedbackModal}
      />

      <IosSyncSettingsModal controller={iosSync} accent={accent} />

      {toast && (
        <div className="fixed bottom-4 left-1/2 z-50 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-3 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg dark:bg-slate-100 dark:text-slate-900">
          <span>{toast.message}</span>
          {toast.canUndo && (
            <button
              type="button"
              onClick={() => {
                handleUndo();
                setToast(null);
              }}
              className="underline font-bold"
            >
              Ongedaan maak
            </button>
          )}
        </div>
      )}
    </div>
  );
}
