import { useRef, useState, type FormEvent } from "react";

import { useGraph } from "@/providers/graph-provider";
import { saveNativeEvent } from "@/services/event/native/native-event-service";
import { EVENT_TEXT_LIMITS } from "@/utils/calendar/events/event";
import { todayIso } from "@/utils/shared/temporal/date";
import type { TodoCreateEventFormProps } from "@/types/timeline/todo";

export default function TodoCreateEventForm({ disabled, onCreated }: TodoCreateEventFormProps) {
  const { setGraph } = useGraph();
  const nameInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");

  function createEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;

    const form = event.currentTarget;
    const fields = new FormData(form);
    const date = todayIso();
    const input = {
      name: String(fields.get("name") ?? ""),
      startTime: String(fields.get("startTime") ?? ""),
      endTime: String(fields.get("endTime") ?? ""),
      startDate: date,
      endDate: date,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      description: "",
      location: "",
    };

    try {
      const id = crypto.randomUUID();
      setGraph((current) => {
        if (!current) throw new Error("Your workspace is no longer available.");
        return saveNativeEvent(current, id, input, true);
      });
      setError("");
      onCreated(date);
      form.reset();
      nameInput.current?.focus();
    } catch (value) {
      setError(value instanceof Error ? value.message : "Could not create the event.");
    }
  }

  return (
    <form className="todo-create-form" aria-label="Create event" onSubmit={createEvent}>
      <label>
        Name
        <input
          ref={nameInput}
          name="name"
          type="text"
          maxLength={EVENT_TEXT_LIMITS.name}
          autoComplete="off"
          required
          disabled={disabled}
        />
      </label>
      <label>
        From
        <input name="startTime" type="time" required disabled={disabled} />
      </label>
      <label>
        To
        <input name="endTime" type="time" required disabled={disabled} />
      </label>
      <button type="submit" disabled={disabled}>Create</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
