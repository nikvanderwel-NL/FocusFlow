import React from "react";
import {
  getProjectBadgeClasses,
  getProjectLabel,
  DailySunIcon,
  EditPencilIcon,
  DeleteTrashIcon,
  RepeatIcon,
  ArchiveBoxIcon,
  DragGripIcon
} from "./ui-icons.jsx";
import {
  toDateStr,
  addDaysStr,
  formatRecurrenceLabel,
  formatDutchDate,
  formatDateTimeNL,
  markdownToEditorHtml,
  hasMarkdownContent,
  renderTextWithLinks
} from "./dates-markdown.jsx";
import { cloneValue } from "./storage-sync.js";
import { IosSyncTaskBadge } from "./ios-sync.jsx";

function isInteractiveCardChild(e) {
  const el = e.target && e.target.nodeType === 1 ? e.target : e.target?.parentElement;
  return Boolean(
    el && el.closest("button, a, input, select, textarea, label, .ff-notes-editor")
  );
}

export function NewTaskTriggerButton({
  options = {},
  label = "Nieuwe taak toevoegen",
  onOpenNewTask
}) {
  return (
    <button
      type="button"
      onClick={() => onOpenNewTask(options)}
      aria-label={label}
      title={label}
      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
    >
      +
    </button>
  );
}

export function TaskCard({
  task,
  showScheduleActions = false,
  isCompletedEntry = false,
  listKind = "",
  listDate,
  activeProject,
  todayStr,
  accent,
  iosSync,
  expandedHistoryIds,
  expandedNotesIds,
  draggedTaskId,
  dragOverTaskInfo,
  setDraggedTaskId,
  setDragOverTarget,
  setDragOverTaskInfo,
  onStartPointerDrag,
  onReorderTaskDrop,
  setEditingTask,
  onToggleComplete,
  onToggleDaily,
  onDeleteTask,
  onSetTargetDate,
  onToggleNotesExpand,
  onToggleHistoryExpand
}) {
  const hasRecurrence = task.recurrence && task.recurrence.type !== "none";
  const completionsCount = Array.isArray(task.completions) ? task.completions.length : 0;
  const isHistoryOpen = Boolean(expandedHistoryIds[task.id]);
  const hasNotes = hasMarkdownContent(task.notes);
  const isNotesOpen = Boolean(expandedNotesIds[task.id]);
  const isDone = isCompletedEntry || task.status === "done";
  const isDaily = Boolean(task.daily);
  const rawListDate =
    listDate === undefined ? "" : listDate === null ? "__backlog__" : String(listDate);
  const isDropTarget = Boolean(
    !isCompletedEntry &&
      dragOverTaskInfo &&
      dragOverTaskInfo.taskId === task.id &&
      dragOverTaskInfo.taskId !== draggedTaskId &&
      (!dragOverTaskInfo.sectionTag || dragOverTaskInfo.sectionTag === listKind)
  );
  const isDropBefore = isDropTarget && dragOverTaskInfo.position === "before";
  const isDropAfter = isDropTarget && dragOverTaskInfo.position === "after";

  function handleDoubleClick(e) {
    if (isInteractiveCardChild(e)) return;
    window.getSelection?.()?.removeAllRanges?.();
    setEditingTask(cloneValue(task));
  }

  return (
    <div
      data-task-id={!isCompletedEntry ? task.id : undefined}
      data-list-kind={!isCompletedEntry ? listKind : undefined}
      data-list-date={!isCompletedEntry ? rawListDate : undefined}
      data-section-tag={!isCompletedEntry ? listKind : undefined}
      draggable={!isCompletedEntry}
      onDragStart={(e) => {
        if (isCompletedEntry) return;
        e.dataTransfer?.setData?.("text/plain", task.id);
        setDraggedTaskId?.(task.id);
      }}
      onDragOver={(e) => {
        if (isCompletedEntry || !draggedTaskId || draggedTaskId === task.id) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        const position = e.clientY < rect.top + rect.height / 2 ? "before" : "after";
        setDragOverTarget?.(null);
        setDragOverTaskInfo?.((prev) =>
          prev &&
          prev.taskId === task.id &&
          prev.position === position &&
          prev.sectionTag === listKind
            ? prev
            : {
                taskId: task.id,
                position,
                listKind,
                rawListDate,
                sectionTag: listKind
              }
        );
      }}
      onDrop={(e) => {
        if (isCompletedEntry || !draggedTaskId) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        const position = e.clientY < rect.top + rect.height / 2 ? "before" : "after";
        if (draggedTaskId !== task.id) {
          onReorderTaskDrop?.(draggedTaskId, task.id, position, listKind, rawListDate);
        }
        setDraggedTaskId?.(null);
        setDragOverTarget?.(null);
        setDragOverTaskInfo?.(null);
      }}
      onDragEnd={() => {
        setDraggedTaskId?.(null);
        setDragOverTarget?.(null);
        setDragOverTaskInfo?.(null);
      }}
      onDoubleClick={handleDoubleClick}
      className={`group relative rounded-xl border p-2.5 sm:p-3.5 transition ${
        isDone
          ? "border-slate-200/80 bg-slate-100/70 dark:border-slate-800 dark:bg-slate-900/50"
          : `border-slate-200 bg-white ${accent.borderHover} dark:border-slate-800 dark:bg-slate-900`
      } ${draggedTaskId === task.id ? "opacity-50" : ""}`}
    >
      {isDropBefore && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-2 -top-1.5 z-20 h-1 rounded-full bg-indigo-500 shadow-sm"
        />
      )}
      {isDropAfter && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-2 -bottom-1.5 z-20 h-1 rounded-full bg-indigo-500 shadow-sm"
        />
      )}
      <div className="flex items-start gap-2 sm:gap-2.5">
        {!isCompletedEntry && (
          <button
            type="button"
            data-drag-handle="true"
            aria-label="Sleep om volgorde te wijzigen"
            title="Sleep om volgorde te wijzigen"
            onPointerDown={(e) => onStartPointerDrag?.(e, task.id)}
            onClick={(e) => e.stopPropagation()}
            className="-ml-1 mt-0 flex h-6 w-5 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded text-slate-300 transition hover:bg-slate-100 hover:text-slate-500 active:cursor-grabbing dark:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-400"
          >
            <DragGripIcon className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          disabled={isCompletedEntry && hasRecurrence}
          onClick={() => onToggleComplete(task.id)}
          title={
            isCompletedEntry && hasRecurrence
              ? "Afgerond op deze dag • Volgende instantie is ingepland"
              : isDone && !hasRecurrence
              ? "Zet terug op To do"
              : "Markeer als gedaan"
          }
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
            isDone
              ? "border-emerald-500 bg-emerald-500 text-white"
              : "border-slate-300 hover:border-slate-500 dark:border-slate-600 dark:hover:border-slate-400"
          } ${isCompletedEntry && hasRecurrence ? "cursor-default opacity-90" : ""}`}
        >
          {isDone && (
            <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                clipRule="evenodd"
              />
            </svg>
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <span
              className={`min-w-0 flex-1 break-words pt-0.5 text-sm font-medium leading-5 ${
                isDone
                  ? "line-through text-slate-400 dark:text-slate-500"
                  : "text-slate-900 dark:text-slate-100"
              }`}
            >
              {renderTextWithLinks(task.title)}
            </span>

            <div className="-mt-0.5 flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onToggleDaily(task.id)}
                aria-pressed={isDaily}
                aria-label={isDaily ? "Uit Daily halen" : "Meenemen in Daily"}
                title={isDaily ? "Uit Daily halen (actief in Daily)" : "Meenemen in Daily"}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition ${
                  isDaily
                    ? "border-amber-400/80 bg-amber-100 text-amber-600 shadow-inner ring-1 ring-amber-400/50 hover:bg-amber-200/80 dark:border-amber-600/70 dark:bg-amber-900/60 dark:text-amber-300 dark:hover:bg-amber-900/80"
                    : "border-transparent text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                }`}
              >
                <DailySunIcon active={isDaily} className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setEditingTask(cloneValue(task))}
                aria-label="Bewerken"
                title="Bewerken"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <EditPencilIcon className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onDeleteTask(task.id)}
                aria-label="Verwijderen"
                title="Verwijderen"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
              >
                <DeleteTrashIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            {activeProject === "all" && (
              <span
                className={`inline-flex items-center rounded-md px-2 py-0.5 font-medium ${getProjectBadgeClasses(
                  task.project || "werk"
                )}`}
              >
                {getProjectLabel(task.project || "werk")}
              </span>
            )}

            {task.targetDate && (!isCompletedEntry || hasRecurrence) && (
              <span
                className={`inline-flex items-center rounded-md px-2 py-0.5 font-medium ${
                  task.status === "todo" && task.targetDate < todayStr
                    ? "bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300"
                    : isDone
                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/70 dark:text-emerald-400"
                    : accent.badge
                }`}
              >
                {isDone && hasRecurrence ? "Volgende: " : ""}
                {formatDutchDate(task.targetDate, todayStr)} ({task.targetDate})
              </span>
            )}

            {hasRecurrence && (
              <span
                tabIndex={0}
                title={formatRecurrenceLabel(task.recurrence)}
                aria-label={`Herhaling: ${formatRecurrenceLabel(task.recurrence)}`}
                className="group/rec relative inline-flex items-center justify-center rounded-md bg-slate-100 px-1.5 py-1 text-slate-600 transition hover:bg-slate-200 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-400/50 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-slate-100"
              >
                <RepeatIcon className="h-3.5 w-3.5" />
                <span
                  role="tooltip"
                  className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover/rec:opacity-100 group-focus/rec:opacity-100 dark:bg-slate-100 dark:text-slate-900"
                >
                  {formatRecurrenceLabel(task.recurrence)}
                </span>
              </span>
            )}

            {isDaily && (
              <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                <DailySunIcon active className="h-3 w-3" />
                <span>Daily</span>
              </span>
            )}

            <IosSyncTaskBadge controller={iosSync} task={task} />

            {hasNotes && (
              <button
                type="button"
                onClick={() => onToggleNotesExpand(task.id)}
                className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                📝 Notities {isNotesOpen ? "▲" : "▼"}
              </button>
            )}

            {completionsCount > 0 && (
              <button
                type="button"
                onClick={() => onToggleHistoryExpand(task.id)}
                className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
              >
                ✓ {completionsCount}x gedaan {isHistoryOpen ? "▲" : "▼"}
              </button>
            )}
          </div>

          {isNotesOpen && hasNotes && (
            <div
              className="ff-notes-editor mt-2.5 rounded-lg border border-slate-200/80 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/70"
              dangerouslySetInnerHTML={{ __html: markdownToEditorHtml(task.notes) }}
            />
          )}

          {isHistoryOpen && completionsCount > 0 && (
            <div className="mt-2.5 rounded-lg border border-slate-200/80 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/70">
              <div className="mb-1.5 font-semibold text-slate-600 dark:text-slate-300">
                Voltooiingshistorie:
              </div>
              <ul className="space-y-1 text-slate-500 dark:text-slate-400">
                {[...task.completions].reverse().map((c, idx) => (
                  <li key={idx} className="flex items-center justify-between gap-2">
                    <span>Gedaan op {formatDateTimeNL(c.completedAt)}</span>
                    {c.scheduledDate && (
                      <span className="text-[11px] text-slate-400">
                        (gepland: {c.scheduledDate})
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {showScheduleActions && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => onSetTargetDate(task.id, todayStr)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${accent.badge}`}
              >
                Vandaag
              </button>
              <button
                type="button"
                onClick={() => onSetTargetDate(task.id, addDaysStr(todayStr, 1))}
                className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Morgen
              </button>
              {task.targetDate && (
                <button
                  type="button"
                  onClick={() => onSetTargetDate(task.id, null)}
                  aria-label="Verplaats naar backlog"
                  title="Verplaats naar backlog"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <ArchiveBoxIcon className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function DailyChecklistCard({
  task,
  sectionTag,
  activeProject,
  todayStr,
  accent,
  expandedNotesIds,
  draggedTaskId,
  dragOverTaskInfo,
  setDraggedTaskId,
  setDragOverTarget,
  setDragOverTaskInfo,
  onStartPointerDrag,
  onReorderTaskDrop,
  setEditingTask,
  onToggleComplete,
  onToggleDaily,
  onToggleNotesExpand,
  onDailyNoteChange,
  onDailyNoteBlur
}) {
  const hasRecurrence = task.recurrence && task.recurrence.type !== "none";
  const isCompletedToday =
    hasRecurrence &&
    Array.isArray(task.completions) &&
    task.completions.some((c) => {
      const cDate = c.completedAt ? toDateStr(new Date(c.completedAt)) : c.scheduledDate;
      return cDate === todayStr;
    });
  const isDone = task.status === "done" || isCompletedToday;
  const hasNotes = hasMarkdownContent(task.notes);
  const isNotesOpen = Boolean(expandedNotesIds[`daily-${sectionTag}-${task.id}`]);
  const isDropTarget = Boolean(
    dragOverTaskInfo &&
      dragOverTaskInfo.taskId === task.id &&
      dragOverTaskInfo.taskId !== draggedTaskId &&
      (!dragOverTaskInfo.sectionTag || dragOverTaskInfo.sectionTag === sectionTag)
  );
  const isDropBefore = isDropTarget && dragOverTaskInfo.position === "before";
  const isDropAfter = isDropTarget && dragOverTaskInfo.position === "after";

  function handleDoubleClick(e) {
    if (isInteractiveCardChild(e)) return;
    window.getSelection?.()?.removeAllRanges?.();
    setEditingTask(cloneValue(task));
  }

  return (
    <div
      data-task-id={task.id}
      data-list-kind="daily"
      data-list-date=""
      data-section-tag={sectionTag}
      draggable
      onDragStart={(e) => {
        e.dataTransfer?.setData?.("text/plain", task.id);
        setDraggedTaskId?.(task.id);
      }}
      onDragOver={(e) => {
        if (!draggedTaskId || draggedTaskId === task.id) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        const position = e.clientY < rect.top + rect.height / 2 ? "before" : "after";
        setDragOverTarget?.(null);
        setDragOverTaskInfo?.((prev) =>
          prev &&
          prev.taskId === task.id &&
          prev.position === position &&
          prev.sectionTag === sectionTag
            ? prev
            : {
                taskId: task.id,
                position,
                listKind: "daily",
                rawListDate: "",
                sectionTag
              }
        );
      }}
      onDrop={(e) => {
        if (!draggedTaskId) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        const position = e.clientY < rect.top + rect.height / 2 ? "before" : "after";
        if (draggedTaskId !== task.id) {
          onReorderTaskDrop?.(draggedTaskId, task.id, position, "daily", "");
        }
        setDraggedTaskId?.(null);
        setDragOverTarget?.(null);
        setDragOverTaskInfo?.(null);
      }}
      onDragEnd={() => {
        setDraggedTaskId?.(null);
        setDragOverTarget?.(null);
        setDragOverTaskInfo?.(null);
      }}
      onDoubleClick={handleDoubleClick}
      className={`relative rounded-xl border p-2.5 sm:p-3.5 transition ${
        isDone
          ? "border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20"
          : `border-slate-200 bg-white ${accent.borderHover} dark:border-slate-800 dark:bg-slate-900`
      } ${draggedTaskId === task.id ? "opacity-50" : ""}`}
    >
      {isDropBefore && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-2 -top-1.5 z-20 h-1 rounded-full bg-indigo-500 shadow-sm"
        />
      )}
      {isDropAfter && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-2 -bottom-1.5 z-20 h-1 rounded-full bg-indigo-500 shadow-sm"
        />
      )}
      <div className="flex items-start gap-2 sm:gap-2.5">
        <button
          type="button"
          data-drag-handle="true"
          aria-label="Sleep om volgorde te wijzigen"
          title="Sleep om volgorde te wijzigen"
          onPointerDown={(e) => onStartPointerDrag?.(e, task.id)}
          onClick={(e) => e.stopPropagation()}
          className="-ml-1 mt-0 flex h-6 w-5 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded text-slate-300 transition hover:bg-slate-100 hover:text-slate-500 active:cursor-grabbing dark:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-400"
        >
          <DragGripIcon className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={isCompletedToday && hasRecurrence}
          onClick={() => onToggleComplete(task.id)}
          title={
            isCompletedToday && hasRecurrence
              ? "Vandaag afgerond • Volgende instantie is ingepland"
              : isDone && !hasRecurrence
              ? "Zet terug op To do"
              : "Markeer als gedaan"
          }
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
            isDone
              ? "border-emerald-500 bg-emerald-500 text-white"
              : "border-slate-300 hover:border-slate-500 dark:border-slate-600 dark:hover:border-slate-400"
          } ${isCompletedToday && hasRecurrence ? "cursor-default opacity-90" : ""}`}
        >
          {isDone && (
            <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                clipRule="evenodd"
              />
            </svg>
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 pt-0.5">
              <span className="min-w-0 break-words text-sm font-semibold text-slate-900 dark:text-slate-100">
                {renderTextWithLinks(task.title)}
              </span>
              {activeProject === "all" && (
                <span
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${getProjectBadgeClasses(
                    task.project || "werk"
                  )}`}
                >
                  {getProjectLabel(task.project || "werk")}
                </span>
              )}
              <span
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                  isDone
                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                    : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {isDone ? "Afgerond" : "Openstaand"}
              </span>
              {isDone && hasRecurrence && task.targetDate && (
                <span className="rounded-md px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  Volgende: {formatDutchDate(task.targetDate, todayStr)}
                </span>
              )}
            </div>

            <div className="-mt-0.5 flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setEditingTask(cloneValue(task))}
                aria-label="Bewerken"
                title="Bewerken"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <EditPencilIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            {hasNotes && (
              <button
                type="button"
                onClick={() => onToggleNotesExpand(`daily-${sectionTag}-${task.id}`)}
                className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                📝 Notities {isNotesOpen ? "▲" : "▼"}
              </button>
            )}
            <button
              type="button"
              onClick={() => onToggleDaily(task.id)}
              aria-pressed={Boolean(task.daily)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                task.daily
                  ? "border-amber-400/80 bg-amber-100 text-amber-800 shadow-inner ring-1 ring-amber-400/50 hover:bg-amber-200 dark:border-amber-600/70 dark:bg-amber-900/60 dark:text-amber-300 dark:hover:bg-amber-900/80"
                  : "border-transparent bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              <DailySunIcon active={Boolean(task.daily)} className="h-3.5 w-3.5" />
              <span>{task.daily ? "Daily actief" : "Zet op Daily"}</span>
            </button>
          </div>

          {isNotesOpen && hasNotes && (
            <div
              className="ff-notes-editor mt-2 rounded-lg border border-slate-200/80 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/70"
              dangerouslySetInnerHTML={{ __html: markdownToEditorHtml(task.notes) }}
            />
          )}
        </div>
      </div>

      <div className="mt-2.5 pl-0 sm:mt-3 sm:pl-12">
        <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Daily-notitie / update
        </label>
        <input
          type="text"
          value={task.dailyNote || ""}
          onChange={(e) => onDailyNoteChange(task.id, e.target.value)}
          onBlur={(e) => onDailyNoteBlur(task.id, e.target.value)}
          placeholder="Wat wil je hierover zeggen in de daily? (bijv. afgerond, blokkade, vervolgstap...)"
          className={`w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none ${accent.focusRing} dark:border-slate-700 dark:bg-slate-950`}
        />
      </div>
    </div>
  );
}
