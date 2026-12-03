import React from "react";
import {
  EditPencilIcon,
  DeleteTrashIcon,
  CheckmarkIcon,
  CopyIcon
} from "./ui-icons.jsx";
import { formatDateTimeNL } from "./dates-markdown.jsx";

export function FeedbackListModal({
  open,
  accent,
  feedbackItems,
  openFeedbackCount,
  processedTodayFeedbackCount,
  activeFeedbackItems,
  archivedFeedbackItems,
  visibleFeedbackItems,
  feedbackListTab,
  setFeedbackListTab,
  listFeedbackDraft,
  setListFeedbackDraft,
  feedbackCopied,
  editingFeedbackId,
  editingFeedbackText,
  setEditingFeedbackText,
  onCloseWithoutSave,
  onCopyAllForGemini,
  onAddFeedbackInList,
  onCopySingleFeedback,
  onStartEditFeedback,
  onCancelEditFeedback,
  onSaveFeedbackEdit,
  onToggleFeedbackProcessed,
  onDeleteFeedback
}) {
  if (!open) return null;

  return (
    <div
      onClick={onCloseWithoutSave}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <div>
            <h3 className="text-base font-bold">Alle feedback ({feedbackItems.length})</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {openFeedbackCount} nog niet verwerkt • {processedTodayFeedbackCount} vandaag verwerkt •{" "}
              {archivedFeedbackItems.length} in archief
            </p>
          </div>

          <div className="flex items-center gap-2">
            {feedbackItems.length > 0 && (
              <button
                type="button"
                onClick={onCopyAllForGemini}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {feedbackCopied ? "✓ Gekopieerd" : "Kopieer"}
              </button>
            )}
            <button
              type="button"
              onClick={onCloseWithoutSave}
              className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-6 py-2.5 dark:border-slate-800">
          <div className="inline-flex items-center rounded-xl bg-slate-100 p-1 text-xs font-medium dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setFeedbackListTab("active")}
              className={`rounded-lg px-3 py-1.5 transition ${
                feedbackListTab === "active"
                  ? accent.activeTab
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              }`}
            >
              Open &amp; Vandaag ({activeFeedbackItems.length})
            </button>
            <button
              type="button"
              onClick={() => setFeedbackListTab("archive")}
              className={`rounded-lg px-3 py-1.5 transition ${
                feedbackListTab === "archive"
                  ? accent.activeTab
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              }`}
            >
              Archief ({archivedFeedbackItems.length})
            </button>
          </div>
        </div>

        {feedbackListTab === "active" && (
          <form
            onSubmit={onAddFeedbackInList}
            className="flex shrink-0 gap-2 border-b border-slate-100 bg-slate-50/70 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950/40"
          >
            <input
              type="text"
              value={listFeedbackDraft}
              onChange={(e) => setListFeedbackDraft(e.target.value)}
              placeholder="Nieuwe feedback toevoegen..."
              className={`flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs outline-none ${accent.focusRing} dark:border-slate-700 dark:bg-slate-900`}
            />
            <button
              type="submit"
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${accent.primaryBtn}`}
            >
              Toevoegen
            </button>
          </form>
        )}

        <div className="flex-1 space-y-2.5 overflow-y-auto px-6 py-4">
          {visibleFeedbackItems.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500 dark:border-slate-800">
              {feedbackItems.length === 0
                ? "Nog geen feedback opgeslagen."
                : feedbackListTab === "archive"
                ? "Nog geen gearchiveerde feedback (verwerkt vóór vandaag)."
                : "Geen open of vandaag verwerkte feedback."}
            </p>
          ) : (
            visibleFeedbackItems.map((item) => {
              const isProcessed = Boolean(item.processed);
              const isEditing = editingFeedbackId === item.id;
              return (
                <div
                  key={item.id}
                  className={`rounded-xl border p-3.5 transition ${
                    isProcessed
                      ? "border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                      : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            isProcessed
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                              : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                          }`}
                        >
                          {isProcessed ? "Verwerkt" : "Niet verwerkt"}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          Toegevoegd: {formatDateTimeNL(item.createdAt)}
                        </span>
                        {isProcessed && item.processedAt && (
                          <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                            • Verwerkt op: {formatDateTimeNL(item.processedAt)}
                          </span>
                        )}
                      </div>

                      {isEditing ? (
                        <div className="mt-2.5 space-y-2">
                          <textarea
                            rows="3"
                            value={editingFeedbackText}
                            onChange={(e) => setEditingFeedbackText(e.target.value)}
                            onKeyDown={(e) => {
                              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                                e.preventDefault();
                                onSaveFeedbackEdit(item.id);
                              } else if (e.key === "Escape") {
                                e.preventDefault();
                                onCancelEditFeedback();
                              }
                            }}
                            className={`w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs outline-none ${accent.focusRing} dark:border-slate-700 dark:bg-slate-950`}
                            autoFocus
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={onCancelEditFeedback}
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                            >
                              Annuleren
                            </button>
                            <button
                              type="button"
                              onClick={() => onSaveFeedbackEdit(item.id)}
                              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${accent.primaryBtn}`}
                            >
                              Opslaan
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="mt-2 whitespace-pre-line text-sm text-slate-800 dark:text-slate-100">
                          {item.text}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onCopySingleFeedback(item.text)}
                        aria-label="Feedback kopiëren"
                        title="Feedback kopiëren"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <CopyIcon className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onStartEditFeedback(item)}
                        aria-label="Feedback bewerken"
                        title="Feedback bewerken"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <EditPencilIcon className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleFeedbackProcessed(item.id)}
                        aria-label={
                          isProcessed ? "Markeer als openstaand" : "Markeer als verwerkt"
                        }
                        title={
                          isProcessed ? "Markeer als openstaand" : "Markeer als verwerkt"
                        }
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition ${
                          isProcessed
                            ? "border-emerald-500/80 bg-emerald-100 text-emerald-700 shadow-inner dark:border-emerald-700/80 dark:bg-emerald-950/70 dark:text-emerald-300"
                            : "border-slate-300 bg-white text-slate-500 hover:border-slate-400 hover:bg-slate-50 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:border-slate-600"
                        }`}
                      >
                        <CheckmarkIcon className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteFeedback(item.id)}
                        aria-label="Feedback verwijderen"
                        title="Feedback verwijderen"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                      >
                        <DeleteTrashIcon className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex shrink-0 justify-end border-t border-slate-100 px-6 py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={onCloseWithoutSave}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            Sluiten
          </button>
        </div>
      </div>
    </div>
  );
}

export function FeedbackCreateModal({
  open,
  accent,
  feedbackInputRef,
  feedbackText,
  setFeedbackText,
  onCloseWithoutSave,
  onSubmit
}) {
  if (!open) return null;

  return (
    <div
      onClick={onCloseWithoutSave}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={onSubmit}
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">Feedback geven</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sneltoets: Ctrl+Shift+F (of Cmd+Shift+F) • Noteer een verbeterpunt of wens
            </p>
          </div>
          <button
            type="button"
            onClick={onCloseWithoutSave}
            className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            ✕
          </button>
        </div>

        <div className="mt-4">
          <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
            Jouw feedback of idee voor FocusFlow
          </label>
          <textarea
            ref={feedbackInputRef}
            rows="5"
            value={feedbackText}
            onChange={(e) => setFeedbackText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                onSubmit(e);
              }
            }}
            placeholder="Beschrijf wat je wilt verbeteren of toevoegen..."
            className={`w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none ${accent.focusRing} dark:border-slate-700 dark:bg-slate-950`}
            required
          />
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCloseWithoutSave}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            Annuleren
          </button>
          <button
            type="submit"
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${accent.primaryBtn}`}
          >
            Feedback opslaan
          </button>
        </div>
      </form>
    </div>
  );
}
