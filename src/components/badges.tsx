import { LOW_CONFIDENCE_THRESHOLD, STATUS_LABELS, type Ticket, type TicketStatus } from "@/lib/types";

const STATUS_STYLES: Record<TicketStatus, string> = {
  new: "bg-sky-50 text-sky-700 ring-sky-200",
  in_progress: "bg-amber-50 text-amber-700 ring-amber-200",
  waiting_customer: "bg-violet-50 text-violet-700 ring-violet-200",
  resolved: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};

export function StatusBadge({ status }: { status: TicketStatus }) {
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${STATUS_STYLES[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}

export function ConfidenceBadge({ value }: { value: number | null }) {
  if (value == null) return null;
  const pct = Math.round(value * 100);
  const style =
    value >= 0.9
      ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
      : value >= LOW_CONFIDENCE_THRESHOLD
        ? "bg-amber-50 text-amber-700 ring-amber-200"
        : "bg-red-50 text-red-700 ring-red-200";
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${style}`}>{pct}%</span>;
}

export function ClassificationBadge({ ticket }: { ticket: Pick<Ticket, "classification_status"> }) {
  if (ticket.classification_status === "failed")
    return <span className="inline-flex rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 ring-1 ring-red-200">Sin clasificar</span>;
  if (ticket.classification_status === "pending")
    return <span className="inline-flex rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600 ring-1 ring-zinc-200">Pendiente</span>;
  return null;
}

export function ReviewBadge() {
  return (
    <span className="inline-flex rounded-full bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-700 ring-1 ring-orange-200">
      Revisar
    </span>
  );
}

export function formatDate(iso: string) {
  return new Intl.DateTimeFormat("es-ES", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid",
  }).format(new Date(iso));
}
