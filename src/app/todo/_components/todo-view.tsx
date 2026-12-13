"use client";

import { useMemo, useState } from "react";

import TodoCreateEventForm from "./todo-create-event-form";
import TodoDetailsDialog from "./todo-details-dialog";
import TodoHeader from "./todo-header";
import TodoListItem from "./todo-list-item";
import AppHeader from "@/app/_components/common/app-header";
import { GraphSyncError } from "@/app/_components/sync/graph-state";
import { useExternalCalendars } from "@/app/_components/sync/calendar/use-external-calendars";
import { usePreferences } from "@/app/_components/sync/use-preferences";
import { useGraph } from "@/providers/graph-provider";
import { useCalendarImport } from "@/providers/calendar-import-provider";
import { getTodoItemsForDate } from "@/services/todo/todo-service";
import {
  isNodeDone,
  markNodeDone,
  reopenNode,
} from "@/services/event/completion-service";
import { todayIso } from "@/utils/shared/temporal/date";

export default function TodoView() {
  const { graph, setGraph, hydrated, syncError, retry } = useGraph();
  const [today, setToday] = useState(todayIso);
  const [detailsItemId, setDetailsItemId] = useState<string | null>(null);
  const days = useMemo(() => [today], [today]);
  const calendars = useExternalCalendars(days, undefined, false);
  const calendarImport = useCalendarImport();
  const {
    preferences,
    patchPreferences,
    syncError: preferencesError,
    retry: retryPreferences,
  } = usePreferences();

  const ready = Boolean(hydrated && graph && preferences);
  const loading = ((!hydrated || !graph) && !syncError) ||
    (!preferences && !preferencesError);
  const items = graph && ready
    ? getTodoItemsForDate(graph, today, calendars.data?.connections) : [];
  const doneCount = graph ? items.filter((item) => isNodeDone(graph, item.id)).length : 0;
  const visibleItems = graph && preferences?.hideDone
    ? items.filter((item) => !isNodeDone(graph, item.id))
    : items;
  const detailsItem = items.find((item) => item.id === detailsItemId) ?? null;
  const calendarError = calendars.error || calendars.data?.connections
    .map((connection) => connection.error).filter(Boolean).join("; ") || null;
  const loadingEvents = (!calendars.data && !calendarError) ||
    calendars.busy === "refresh" || calendarImport.busy;

  function updateCompletion(itemId: string, done: boolean) {
    setGraph((current) =>
      current
        ? done
          ? reopenNode(current, itemId, today)
          : markNodeDone(current, itemId, today)
        : current,
    );
  }

  return (
    <main className="app-shell">
      <AppHeader active="todo" title="ToDo" loadingLabel={loading ? "Loading tasks…" : undefined} />
      <GraphSyncError error={syncError} onRetry={retry} />
      <GraphSyncError error={preferencesError} onRetry={retryPreferences} />
      <GraphSyncError error={calendarError} onRetry={() => void calendars.refresh()} />
      <GraphSyncError error={calendarImport.error} onRetry={() =>
        void calendarImport.syncNow().catch(() => undefined)} />
      <section className="todo-card" aria-labelledby="todo-heading">
        <TodoHeader
          date={today}
          doneCount={doneCount}
          itemCount={items.length}
          hideDone={preferences?.hideDone ?? true}
          showFullTaskPath={preferences?.showFullTaskPath ?? false}
          disabled={!ready}
          loading={loadingEvents}
          onHideDoneChange={(hideDone) => patchPreferences({ hideDone })}
          onShowFullTaskPathChange={(showFullTaskPath) =>
            patchPreferences({ showFullTaskPath })
          }
        />

        {graph && visibleItems.length > 0 ? (
          <ul className="todo-list">
            {visibleItems.map((item) => (
              <TodoListItem
                key={item.id}
                graph={graph}
                item={item}
                showFullTaskPath={preferences?.showFullTaskPath ?? false}
                onDetails={setDetailsItemId}
                onCompletion={updateCompletion}
              />
            ))}
          </ul>
        ) : ready && !loadingEvents && !calendarError && !calendarImport.error && (
          <p className="todo-empty">
            {items.length > 0
              ? "All tasks and events scheduled for today are done."
              : "No tasks or events are scheduled for today."}
          </p>
        )}
        <TodoCreateEventForm disabled={!ready} onCreated={setToday} />
      </section>
      {graph && <TodoDetailsDialog
        graph={graph}
        item={detailsItem}
        onClose={() => setDetailsItemId(null)}
      />}
    </main>
  );
}
