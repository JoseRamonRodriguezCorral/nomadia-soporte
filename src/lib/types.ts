export const TICKET_STATUSES = ["new", "in_progress", "waiting_customer", "resolved"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const STATUS_LABELS: Record<TicketStatus, string> = {
  new: "Nuevo",
  in_progress: "En curso",
  waiting_customer: "Esperando al cliente",
  resolved: "Resuelto",
};

export type ClassificationStatus = "pending" | "classified" | "failed";
export type UserRole = "admin" | "owner";

export type Profile = {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
};

export type Category = {
  id: string;
  name: string;
  description: string;
  owner_id: string | null;
  sort_order: number;
};

export type Ticket = {
  id: string;
  external_id: string | null;
  source: "email" | "manual";
  from_name: string | null;
  from_email: string;
  subject: string;
  body: string;
  received_at: string;
  status: TicketStatus;
  category_id: string | null;
  assignee_id: string | null;
  classification_status: ClassificationStatus;
  ai_category_id: string | null;
  ai_confidence: number | null;
  ai_reason: string | null;
  ai_summary: string | null;
  ai_model: string | null;
  ai_injection_suspected: boolean;
  ai_alternative_category_id: string | null;
  classification_error: string | null;
  classified_at: string | null;
  created_at: string;
  updated_at: string;
};

export type TicketEvent = {
  id: number;
  ticket_id: string;
  actor_id: string | null;
  event_type: "created" | "classified" | "classification_failed" | "status_changed" | "category_changed" | "assignee_changed";
  from_value: string | null;
  to_value: string | null;
  created_at: string;
};

/** Umbral por debajo del cual el admin debe revisar la clasificación. */
export const LOW_CONFIDENCE_THRESHOLD = 0.8;

export function needsReview(t: Pick<Ticket, "classification_status" | "ai_confidence" | "ai_injection_suspected">): boolean {
  return (
    t.classification_status === "classified" &&
    (t.ai_injection_suspected || (t.ai_confidence ?? 0) < LOW_CONFIDENCE_THRESHOLD)
  );
}
