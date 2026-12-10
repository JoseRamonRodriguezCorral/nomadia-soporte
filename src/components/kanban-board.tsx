"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  DndContext, PointerSensor, KeyboardSensor, useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { moveTicket } from "@/app/actions/tickets";
import { ConfidenceBadge, ReviewBadge, formatDate } from "@/components/badges";
import { LOW_CONFIDENCE_THRESHOLD, STATUS_LABELS, TICKET_STATUSES, type Ticket, type TicketStatus } from "@/lib/types";

export type KanbanTicket = Pick<
  Ticket,
  "id" | "subject" | "from_name" | "from_email" | "received_at" | "status" | "ai_confidence" | "ai_injection_suspected" | "ai_summary"
>;

const COLUMN_ACCENT: Record<TicketStatus, string> = {
  new: "border-t-sky-500",
  in_progress: "border-t-amber-500",
  waiting_customer: "border-t-violet-500",
  resolved: "border-t-emerald-500",
};

export function KanbanBoard({ initialTickets }: { initialTickets: KanbanTicket[] }) {
  const [tickets, setTickets] = useState(initialTickets);
  const [error, setError] = useState<string | null>(null);
  const [isMoving, startTransition] = useTransition();

  // Tiempo real: cuando el servidor manda datos nuevos (otro usuario movió o se
  // reasignó un ticket), se adoptan, salvo mientras hay un movimiento propio en curso.
  // Patrón de React "ajustar estado cuando cambia una prop" (sin useEffect).
  const [lastInitial, setLastInitial] = useState(initialTickets);
  if (initialTickets !== lastInitial && !isMoving) {
    setLastInitial(initialTickets);
    setTickets(initialTickets);
  }

  // distance: 6px para distinguir entre "arrastrar" y "hacer clic" en la tarjeta
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  function onDragEnd(event: DragEndEvent) {
    const id = String(event.active.id);
    const to = event.over?.id as TicketStatus | undefined;
    const current = tickets.find((t) => t.id === id);
    if (!to || !current || current.status === to) return;

    // Actualización optimista: se mueve al instante y se revierte si falla.
    const previous = current.status;
    setTickets((ts) => ts.map((t) => (t.id === id ? { ...t, status: to } : t)));
    setError(null);
    startTransition(async () => {
      const res = await moveTicket(id, to);
      if (!res.ok) {
        setTickets((ts) => ts.map((t) => (t.id === id ? { ...t, status: previous } : t)));
        setError(res.error);
      }
    });
  }

  return (
    <>
      {error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">No se pudo mover: {error}</p>}
      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {TICKET_STATUSES.map((status) => (
            <Column key={status} status={status} tickets={tickets.filter((t) => t.status === status)} />
          ))}
        </div>
      </DndContext>
    </>
  );
}

function Column({ status, tickets }: { status: TicketStatus; tickets: KanbanTicket[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section
      ref={setNodeRef}
      className={`flex min-h-64 flex-col rounded-xl border border-t-4 border-zinc-200 bg-zinc-50 ${COLUMN_ACCENT[status]} ${isOver ? "ring-2 ring-teal-500" : ""}`}
    >
      <header className="flex items-center justify-between px-3 py-2">
        <h2 className="text-sm font-semibold">{STATUS_LABELS[status]}</h2>
        <span className="rounded-full bg-white px-2 text-xs text-zinc-500 ring-1 ring-zinc-200">{tickets.length}</span>
      </header>
      <div className="flex flex-1 flex-col gap-2 p-2">
        {tickets.map((t) => <Card key={t.id} ticket={t} />)}
        {tickets.length === 0 && <p className="px-2 py-6 text-center text-xs text-zinc-400">Sin tickets</p>}
      </div>
    </section>
  );
}

function Card({ ticket }: { ticket: KanbanTicket }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: ticket.id });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined;
  const review = ticket.ai_injection_suspected || (ticket.ai_confidence ?? 1) < LOW_CONFIDENCE_THRESHOLD;

  return (
    <article
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      className={`cursor-grab rounded-lg border border-zinc-200 bg-white p-3 shadow-sm active:cursor-grabbing ${isDragging ? "z-10 opacity-80 shadow-lg" : ""}`}
    >
      <Link href={`/tickets/${ticket.id}`} className="block text-sm font-medium hover:text-teal-700" draggable={false}>
        {ticket.subject}
      </Link>
      {ticket.ai_summary && <p className="mt-1 line-clamp-2 text-xs text-zinc-600">{ticket.ai_summary}</p>}
      <p className="mt-1 truncate text-xs text-zinc-500">{ticket.from_name ?? ticket.from_email}</p>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-xs text-zinc-400">{formatDate(ticket.received_at)}</span>
        <span className="flex gap-1">
          {review && <ReviewBadge />}
          <ConfidenceBadge value={ticket.ai_confidence} />
        </span>
      </div>
    </article>
  );
}
