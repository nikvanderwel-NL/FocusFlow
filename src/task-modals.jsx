import React from "react";
import { PROJECTS, getProjectLabel, ResetDefaultIcon } from "./ui-icons.jsx";
import { formatDutchDate, DirectMarkdownEditor } from "./dates-markdown.jsx";
import { IosSyncNewTaskToggle, IosSyncEditTaskToggle } from "./ios-sync.jsx";

export function NewTaskModal({
  open,
  activeProject,
  todayStr,
  accent,
  iosSync,
  isRestoredDraftActive,
  newTaskTitleRef,
  newTaskTitle,
  setNewTaskTitle,
  newTaskProject,
  setNewTaskProject,
  newTaskDate,
  setNewTaskDate,
  newTaskNotes,
  setNewTaskNotes,
  newTaskDaily,
  setNewTaskDaily,
  newTaskRecType,
  setNewTaskRecType,
  newTaskRecInterval,
  setNewTaskRecInterval,
  newTaskRecUnit,
  setNewTaskRecUnit,
  newTaskRecMode,
  setNewTaskRecMode,
  showNewTaskOptions,
  setShowNewTaskOptions,
  setNewTaskFieldTouched,
  onResetDraft,
  onCloseWithoutSave,
  onAddTask
}) {
  if (!open) return null;

  return (
    <div
      onClick={onCloseWithoutSave}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold">Nieuwe taak</h3>
              {isRestoredDraftActive && (
                <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                  Concept
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {newTaskDate
                ? `Gepland op ${formatDutchDate(newTaskDate, todayStr)}`
                : "Wordt toegevoegd aan de backlog"}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onResetDraft}
              title="Concept leegmaken / standaardwaarden herstellen (Ctrl+Shift+Backspace)"
              aria-label="Concept leegmaken en standaardwaarden herstellen"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <ResetDefaultIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onCloseWithoutSave}
              aria-label="Sluiten"
              title="Sluiten (Esc)"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-xs text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="space-y-4 overflow-y-auto px-6 py-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Titel
            </label>
            <input
              ref={newTaskTitleRef}
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder={
                activeProject === "all"
                  ? "Nieuwe taak toevoegen..."
                  : `Nieuwe taak in ${getProjectLabel(activeProject)}...`
              }
              autoFocus
              className={`w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none ${accent.focusRing} dark:border-slate-700 dark:bg-slate-950`}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {activeProject === "all" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Project
                </label>
                <select
                  value={newTaskProject}
                  onChange={(e) => {
                    setNewTaskProject(e.target.value);
                    setNewTaskFieldTouched((prev) => ({ ...prev, project: true }));
                  }}
                  aria-label="Project voor nieuwe taak"
                  className={`w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none ${accent.focusRing} dark:border-slate-700 dark:bg-slate-950`}
                >
                  {PROJECTS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={activeProject === "all" ? "" : "sm:col-span-2"}>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                Geplande datum
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={newTaskDate || ""}
                  onChange={(e) => {
                    setNewTaskDate(e.target.value);
                    setNewTaskFieldTouched((prev) => ({ ...prev, date: true }));
                  }}
                  className={`flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none ${accent.focusRing} dark:border-slate-700 dark:bg-slate-950`}
                />
                {newTaskDate && (
                  <button
                    type="button"
                    onClick={() => {
                      setNewTaskDate("");
                      setNewTaskFieldTouched((prev) => ({ ...prev, date: true }));
                    }}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Backlog
                  </button>
                )}
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Notitie (optioneel)
            </label>
            <textarea
              rows={2}
              value={newTaskNotes}
              onChange={(e) => setNewTaskNotes(e.target.value)}
              placeholder="Korte notitie (je kunt later in Bewerken markdown & plaatjes gebruiken)..."
              className={`w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none ${accent.focusRing} dark:border-slate-700 dark:bg-slate-950`}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={newTaskDaily}
                  onChange={(e) => {
                    setNewTaskDaily(e.target.checked);
                    setNewTaskFieldTouched((prev) => ({ ...prev, daily: true }));
                  }}
                  className="rounded border-slate-300"
                />
                <span>Meenemen in Daily</span>
              </label>
              <IosSyncNewTaskToggle controller={iosSync} />
            </div>

            <button
              type="button"
              onClick={() => setShowNewTaskOptions((v) => !v)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {showNewTaskOptions ? "Herhaling verbergen ▲" : "Herhaling instellen ▼"}
            </button>
          </div>

          {showNewTaskOptions && (
            <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Herhaling
                </label>
                <select
                  value={newTaskRecType}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewTaskRecType(val);
                    setNewTaskFieldTouched((prev) => ({
                      ...prev,
                      rec: val !== "none"
                    }));
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="none">Niet herhalend</option>
                  <option value="daily">Dagelijks</option>
                  <option value="weekdays">Werkdagen (ma–vr)</option>
                  <option value="weekly">Wekelijks</option>
                  <option value="biweekly">Elke 2 weken</option>
                  <option value="monthly">Maandelijks</option>
                  <option value="custom">Aangepast interval...</option>
                </select>
              </div>

              {newTaskRecType !== "none" && (
                <>
                  {newTaskRecType === "custom" && (
                    <div className="flex gap-2">
                      <div className="w-24">
                        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Elke
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={newTaskRecInterval}
                          onChange={(e) => {
                            setNewTaskRecInterval(e.target.value);
                            setNewTaskFieldTouched((prev) => ({ ...prev, rec: true }));
                          }}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                        />
                      </div>
                      <div className="flex-1">
                        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Eenheid
                        </label>
                        <select
                          value={newTaskRecUnit}
                          onChange={(e) => {
                            setNewTaskRecUnit(e.target.value);
                            setNewTaskFieldTouched((prev) => ({ ...prev, rec: true }));
                          }}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                        >
                          <option value="days">Dagen</option>
                          <option value="weeks">Weken</option>
                          <option value="months">Maanden</option>
                        </select>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Nieuwe datum berekenen
                    </label>
                    <select
                      value={newTaskRecMode}
                      onChange={(e) => {
                        setNewTaskRecMode(e.target.value);
                        setNewTaskFieldTouched((prev) => ({ ...prev, rec: true }));
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="from_completion">Vanaf afronddatum</option>
                      <option value="from_due">Vaste cadans vanaf geplande datum</option>
                    </select>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-6 py-3 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onAddTask(false)}
              disabled={!newTaskTitle.trim()}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition disabled:opacity-50 ${accent.primaryBtn}`}
            >
              Toevoegen
            </button>
            <button
              type="button"
              onClick={() => onAddTask(true)}
              disabled={!newTaskTitle.trim()}
              className="rounded-xl px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-200/70 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Toevoegen &amp; nieuwe
            </button>
          </div>
          <span className="text-[10px] text-slate-400 dark:text-slate-500">
            Ctrl+Enter • Ctrl+Shift+Enter • Ctrl+Shift+Backspace • Esc
          </span>
        </div>
      </div>
    </div>
  );
}

export function EditTaskModal({
  editingTask,
  setEditingTask,
  editFormRef,
  accent,
  onCloseWithoutSave,
  onSaveEdit
}) {
  if (!editingTask) return null;

  return (
    <div
      onClick={onCloseWithoutSave}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <form
        ref={editFormRef}
        onClick={(e) => e.stopPropagation()}
        onSubmit={onSaveEdit}
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <h3 className="text-base font-bold">Taak bewerken</h3>
          <button
            type="button"
            onClick={onCloseWithoutSave}
            aria-label="Sluiten"
            title="Sluiten (Esc)"
            className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              Titel
            </label>
            <input
              type="text"
              value={editingTask.title}
              onChange={(e) =>
                setEditingTask({ ...editingTask, title: e.target.value })
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              required
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                Project
              </label>
              <select
                value={editingTask.project || "werk"}
                onChange={(e) =>
                  setEditingTask({ ...editingTask, project: e.target.value })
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
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                Status
              </label>
              <select
                value={editingTask.status || "todo"}
                onChange={(e) => {
                  const nextStatus = e.target.value;
                  setEditingTask({
                    ...editingTask,
                    status: nextStatus,
                    daily: nextStatus === "done" ? true : editingTask.daily
                  });
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="todo">To do</option>
                <option value="done">Done</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                Datum (leeg = backlog)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={editingTask.targetDate || ""}
                  onChange={(e) =>
                    setEditingTask({
                      ...editingTask,
                      targetDate: e.target.value || null
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
                {editingTask.targetDate && (
                  <button
                    type="button"
                    onClick={() => setEditingTask({ ...editingTask, targetDate: null })}
                    className="shrink-0 rounded-xl border border-slate-200 px-2.5 py-2 text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Backlog
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                Herhaling (cadans)
              </label>
              <select
                value={editingTask.recurrence?.type || "none"}
                onChange={(e) =>
                  setEditingTask({
                    ...editingTask,
                    recurrence: {
                      ...(editingTask.recurrence || {
                        interval: 1,
                        unit: "days",
                        mode: "from_completion"
                      }),
                      type: e.target.value
                    }
                  })
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="none">Niet herhalend</option>
                <option value="daily">Dagelijks</option>
                <option value="weekdays">Werkdagen (ma–vr)</option>
                <option value="weekly">Wekelijks</option>
                <option value="biweekly">Elke 2 weken</option>
                <option value="monthly">Maandelijks</option>
                <option value="custom">Aangepast interval...</option>
              </select>
            </div>
          </div>

          {editingTask.recurrence?.type && editingTask.recurrence.type !== "none" && (
            <div className="grid gap-3 sm:grid-cols-2">
              {editingTask.recurrence?.type === "custom" ? (
                <div className="flex gap-2">
                  <div className="w-24">
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Elke
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={editingTask.recurrence?.interval || 1}
                      onChange={(e) =>
                        setEditingTask({
                          ...editingTask,
                          recurrence: {
                            ...editingTask.recurrence,
                            interval: Math.max(1, Number(e.target.value) || 1)
                          }
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div className="flex-1">
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Eenheid
                    </label>
                    <select
                      value={editingTask.recurrence?.unit || "days"}
                      onChange={(e) =>
                        setEditingTask({
                          ...editingTask,
                          recurrence: {
                            ...editingTask.recurrence,
                            unit: e.target.value
                          }
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="days">Dagen</option>
                      <option value="weeks">Weken</option>
                      <option value="months">Maanden</option>
                    </select>
                  </div>
                </div>
              ) : (
                <div className="hidden sm:block" />
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Nieuwe datum berekenen
                </label>
                <select
                  value={editingTask.recurrence?.mode || "from_completion"}
                  onChange={(e) =>
                    setEditingTask({
                      ...editingTask,
                      recurrence: {
                        ...editingTask.recurrence,
                        mode: e.target.value
                      }
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="from_completion">Vanaf afronddatum</option>
                  <option value="from_due">Vaste cadans vanaf geplande datum</option>
                </select>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div>
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Daily
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Toon deze taak in het Daily-overzicht voor je dagelijkse update
              </div>
            </div>
            <input
              type="checkbox"
              checked={Boolean(editingTask.daily)}
              onChange={(e) =>
                setEditingTask({ ...editingTask, daily: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-300"
            />
          </div>

          <IosSyncEditTaskToggle task={editingTask} onChange={setEditingTask} />

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Notities
              </label>
            </div>
            <DirectMarkdownEditor
              value={editingTask.notes || ""}
              onChange={(nextNotes) =>
                setEditingTask((prev) => (prev ? { ...prev, notes: nextNotes } : null))
              }
              onSaveShortcut={() => editFormRef.current?.requestSubmit()}
            />
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950">
          <span className="text-[11px] text-slate-400 dark:text-slate-500">
            Ctrl+Enter • Esc
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCloseWithoutSave}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
            >
              Annuleren
            </button>
            <button
              type="submit"
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${accent.primaryBtn}`}
            >
              Opslaan
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
