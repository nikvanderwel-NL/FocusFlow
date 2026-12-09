import React from "react";
import {
  getProjectBadgeClasses,
  getProjectLabel,
  CheckmarkIcon,
  SortIcon,
  SearchIcon
} from "./ui-icons.jsx";
import {
  toDateStr,
  addDaysStr,
  formatDutchDate,
  formatFullDutchDate,
  formatTimeOnlyNL,
  renderTextWithLinks
} from "./dates-markdown.jsx";
import { ALL_TASKS_SORT_OPTIONS } from "./storage-sync.js";
import { TaskCard, DailyChecklistCard, NewTaskTriggerButton } from "./task-cards.jsx";

export function DailyView({
  dailyMarkedTasks,
  todayPlannedTasks,
  todayStr,
  accent,
  onOpenNewTask,
  dailyCardProps
}) {
  const dailyMarkedTaskIds = dailyMarkedTasks.map((t) => t.id);
  const todayPlannedTaskIds = todayPlannedTasks.map((t) => t.id);

  return (
    <section className="space-y-4 sm:space-y-6">
      <div className="border-0 bg-transparent p-0 shadow-none sm:rounded-2xl sm:border sm:border-slate-200 sm:bg-white sm:p-5 sm:shadow-sm dark:sm:border-slate-800 dark:sm:bg-slate-900">
        <div className="flex items-start justify-between gap-2 sm:gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base sm:text-lg font-bold">Daily — Gemarkeerde &amp; afgeronde taken</h2>
            <p className="mt-0.5 sm:mt-1 text-xs text-slate-500 dark:text-slate-400">
              Overzicht van alle taken met het Daily-kenmerk (inclusief afgeronde taken) om af te
              lopen en notities bij te houden.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${accent.badge}`}>
              {dailyMarkedTasks.length} in Daily
            </span>
            <NewTaskTriggerButton
              options={{ date: toDateStr(), daily: true }}
              label="Nieuwe Daily-taak toevoegen"
              onOpenNewTask={onOpenNewTask}
            />
          </div>
        </div>

        {dailyMarkedTasks.length === 0 ? (
          <p className="mt-3 sm:mt-5 rounded-xl border border-dashed border-slate-200 bg-white/70 p-4 sm:p-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
            Nog geen taken in de Daily. Rond een taak af of klik op het zonnetje bij een taak.
          </p>
        ) : (
          <div className="mt-3 sm:mt-5 space-y-2 sm:space-y-3">
            {dailyMarkedTasks.map((t, idx) => (
              <DailyChecklistCard
                key={`daily-list-${t.id}`}
                task={t}
                sectionTag="daily-list"
                listTaskIds={dailyMarkedTaskIds}
                taskIndex={idx}
                {...dailyCardProps}
              />
            ))}
          </div>
        )}
      </div>

      <div className="border-t border-slate-200/80 pt-4 sm:rounded-2xl sm:border sm:border-slate-200 sm:bg-white sm:p-5 sm:shadow-sm dark:border-slate-800 dark:sm:border-slate-800 dark:sm:bg-slate-900">
        <div className="flex items-start justify-between gap-2 sm:gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base sm:text-lg font-bold">Gepland voor vandaag</h2>
            <p className="mt-0.5 sm:mt-1 text-xs text-slate-500 dark:text-slate-400">
              Taken gepland op {formatFullDutchDate(todayStr)} ({todayStr}) om direct mee te nemen
              in je daily-update.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${accent.badge}`}>
              {todayPlannedTasks.length} gepland vandaag
            </span>
            <NewTaskTriggerButton
              options={{ date: toDateStr(), daily: false }}
              label="Nieuwe taak voor vandaag toevoegen"
              onOpenNewTask={onOpenNewTask}
            />
          </div>
        </div>

        {todayPlannedTasks.length === 0 ? (
          <p className="mt-3 sm:mt-5 rounded-xl border border-dashed border-slate-200 bg-white/70 p-4 sm:p-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
            Geen taken gepland voor vandaag.
          </p>
        ) : (
          <div className="mt-3 sm:mt-5 space-y-2 sm:space-y-3">
            {todayPlannedTasks.map((t, idx) => (
              <DailyChecklistCard
                key={`today-planned-${t.id}`}
                task={t}
                sectionTag="today-planned"
                listTaskIds={todayPlannedTaskIds}
                taskIndex={idx}
                {...dailyCardProps}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function OverdueView({
  overdueTasks,
  todayStr,
  accent,
  onMoveAllOverdueToToday,
  onOpenNewTask,
  taskCardProps
}) {
  const overdueTaskIds = overdueTasks.map((t) => t.id);

  return (
    <section className="border-0 bg-transparent p-0 shadow-none sm:rounded-2xl sm:border sm:border-slate-200 sm:bg-white sm:p-5 sm:shadow-sm dark:sm:border-slate-800 dark:sm:bg-slate-900">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold">Overdue taken ({overdueTasks.length})</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Openstaande taken waarvan de datum vóór vandaag ({todayStr}) ligt.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {overdueTasks.length > 0 && (
            <button
              type="button"
              onClick={onMoveAllOverdueToToday}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${accent.primaryBtn}`}
            >
              Alle taken naar vandaag
            </button>
          )}
          <NewTaskTriggerButton
            options={{ date: toDateStr(), daily: false }}
            onOpenNewTask={onOpenNewTask}
          />
        </div>
      </div>

      {overdueTasks.length === 0 ? (
        <p className="mt-5 rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500 dark:border-slate-800">
          Geen overdue taken. Alles loopt op schema!
        </p>
      ) : (
        <div className="mt-4 sm:mt-5 space-y-2 sm:space-y-2.5">
          {overdueTasks.map((t, idx) => (
            <TaskCard
              key={t.id}
              task={t}
              listKind="overdue"
              listTaskIds={overdueTaskIds}
              taskIndex={idx}
              showScheduleActions
              {...taskCardProps}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export function LogbookView({ logbookEntriesByDate, activeProject, todayStr }) {
  return (
    <section className="border-0 bg-transparent p-0 shadow-none sm:rounded-2xl sm:border sm:border-slate-200 sm:bg-white sm:p-5 sm:shadow-sm dark:sm:border-slate-800 dark:sm:bg-slate-900">
      <h2 className="text-lg font-bold">Logboek — Voltooide taken</h2>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Chronologisch overzicht van wanneer taken zijn afgerond, inclusief herhaalde taken.
      </p>

      {logbookEntriesByDate.length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500 dark:border-slate-800">
          Nog geen afgeronde taken geregistreerd.
        </p>
      ) : (
        <div className="mt-5 space-y-6">
          {logbookEntriesByDate.map(([dtStr, items]) => (
            <div key={dtStr}>
              <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {formatFullDutchDate(dtStr)} ({dtStr})
              </h3>
              <div className="space-y-2">
                {items.map((item) => (
                  <div
                    key={item.key}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-2.5 text-sm dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/15 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                        ✓
                      </span>
                      <span className="font-medium break-words">
                        {renderTextWithLinks(item.title)}
                      </span>
                      {activeProject === "all" && (
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${getProjectBadgeClasses(
                            item.project
                          )}`}
                        >
                          {getProjectLabel(item.project)}
                        </span>
                      )}
                      {item.isRecurring && (
                        <span className="rounded-md bg-slate-200/80 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          Terugkerend
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {item.completedAt ? `Om ${formatTimeOnlyNL(item.completedAt)}` : ""}
                      {item.isRecurring && item.nextDue
                        ? ` • Volgende beurt: ${formatDutchDate(item.nextDue, todayStr)}`
                        : ""}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function AllTasksView({
  allTasksList,
  allTasksCounts,
  allTasksFilter,
  setAllTasksFilter,
  allTasksSort,
  setAllTasksSort,
  allTasksSortOpen,
  setAllTasksSortOpen,
  allTasksSortRef,
  searchOpen,
  setSearchOpen,
  searchQuery,
  setSearchQuery,
  searchInputRef,
  todayStr,
  accent,
  onOpenNewTask,
  taskCardProps
}) {
  const allTasksIds = allTasksList.map((t) => t.id);

  return (
    <section className="border-0 bg-transparent p-0 shadow-none sm:rounded-2xl sm:border sm:border-slate-200 sm:bg-white sm:p-5 sm:shadow-sm dark:sm:border-slate-800 dark:sm:bg-slate-900">
      <div className="flex items-start justify-between gap-2 sm:gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold">Alle taken ({allTasksList.length})</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {allTasksFilter === "upcoming"
              ? `Openstaande taken gepland ná vandaag (${todayStr}).`
              : allTasksFilter === "done"
              ? "Overzicht van alle voltooide taken."
              : "Alle openstaande taken over alle datums en backlog."}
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

          <div className="relative" ref={allTasksSortRef}>
            <button
              type="button"
              onClick={() => setAllTasksSortOpen((o) => !o)}
              aria-label="Alle taken sorteren"
              aria-expanded={allTasksSortOpen}
              title={`Sorteren: ${
                ALL_TASKS_SORT_OPTIONS.find((opt) => opt.id === allTasksSort)?.label ||
                "Datum (oplopend)"
              }`}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                allTasksSort !== "date_asc"
                  ? `${accent.badge} border-transparent`
                  : "border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              }`}
            >
              <SortIcon className="h-4 w-4" />
            </button>

            {allTasksSortOpen && (
              <div className="absolute right-0 top-full z-20 mt-1.5 w-44 rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Sorteren op
                </div>
                {ALL_TASKS_SORT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setAllTasksSort(opt.id);
                      setAllTasksSortOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                      allTasksSort === opt.id
                        ? `${accent.badge} font-semibold`
                        : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    <span>{opt.label}</span>
                    {allTasksSort === opt.id && <CheckmarkIcon className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <NewTaskTriggerButton
            options={{
              date: allTasksFilter === "upcoming" ? addDaysStr(todayStr, 1) : toDateStr(),
              daily: false
            }}
            label="Nieuwe taak toevoegen"
            onOpenNewTask={onOpenNewTask}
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
          { id: "upcoming", label: `Toekomstig (${allTasksCounts.upcoming})` },
          { id: "open", label: `Alle open (${allTasksCounts.open})` },
          { id: "done", label: `Voltooid (${allTasksCounts.done})` }
        ].map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setAllTasksFilter(f.id)}
            className={`rounded-md px-2.5 py-1 ${
              allTasksFilter === f.id ? accent.activeTab : "text-slate-600 dark:text-slate-300"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {allTasksList.length === 0 ? (
        <p className="mt-5 rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500 dark:border-slate-800">
          {allTasksFilter === "upcoming"
            ? "Geen toekomstige taken na vandaag gevonden."
            : allTasksFilter === "done"
            ? "Geen voltooide taken gevonden."
            : "Geen openstaande taken gevonden."}
        </p>
      ) : (
        <div className="mt-3.5 sm:mt-4 space-y-2 sm:space-y-2.5">
          {allTasksList.map((t, idx) => (
            <TaskCard
              key={t.id + (t.status === "done" ? "-done" : "")}
              task={t}
              listKind="all"
              listTaskIds={allTasksIds}
              taskIndex={idx}
              isCompletedEntry={allTasksFilter === "done"}
              showScheduleActions={allTasksFilter !== "done"}
              {...taskCardProps}
            />
          ))}
        </div>
      )}
    </section>
  );
}
