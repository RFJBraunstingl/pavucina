import { useGraph } from "@/providers/graph-provider";
import { isNodeDone, markNodeDone, reopenNode } from "@/services/event/completion-service";
import type { EventCompletionButtonProps } from "@/types/calendar/events/event";

export default function EventCompletionButton({ eventId }: EventCompletionButtonProps) {
  const { graph, setGraph, today } = useGraph();
  if (!graph?.nodes.some((node) => node.id === eventId && node.type === "event")) {
    return null;
  }

  const done = isNodeDone(graph, eventId);
  const updateCompletion = done ? reopenNode : markNodeDone;

  return (
    <button
      type="button"
      className={`completion-button${done ? " is-reopen" : ""}`}
      onClick={() => setGraph((current) =>
        current ? updateCompletion(current, eventId, today) : current,
      )}
    >
      {done ? "Reopen" : "Mark as done"}
    </button>
  );
}
