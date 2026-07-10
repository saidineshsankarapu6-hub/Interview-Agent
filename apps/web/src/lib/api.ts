// Auth, history, and shared API client. The interview/report endpoints stay
// public; saving sessions and reading history require a bearer token.
import { apiUrl } from "./config";
import type { Report, Turn } from "./interview";

const TOKEN_KEY = "ia_token";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export interface User {
  id: number;
  email: string;
  name: string;
  created_at: string;
  credits?: number;
  is_admin?: boolean;
}

export interface AuthResponse {
  token: string;
  user: User;
}

async function jsonFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(apiUrl(path), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    let detail = `${res.status}`;
    try {
      const body = await res.json();
      detail = body.detail || JSON.stringify(body);
    } catch {
      detail = (await res.text()) || detail;
    }
    throw new Error(detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

// --- Auth -------------------------------------------------------------------
export function register(email: string, password: string, name: string): Promise<AuthResponse> {
  return jsonFetch<AuthResponse>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, password, name }),
  });
}
export function login(email: string, password: string): Promise<AuthResponse> {
  return jsonFetch<AuthResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}
export function fetchMe(): Promise<User> {
  return jsonFetch<User>("/api/auth/me");
}

// --- History ----------------------------------------------------------------
export type SessionKind = "interview" | "group_discussion";

export interface SessionSummary {
  id: number;
  kind: SessionKind;
  role: string;
  topic: string;
  difficulty: string;
  overall_score: number;
  elapsed_seconds: number;
  created_at: string;
}

export interface SessionDetail extends SessionSummary {
  jd: string;
  resume: string;
  transcript: { role?: string; speaker?: string; text: string }[];
  report: Report;
}

export interface SaveSessionInput {
  kind: SessionKind;
  role?: string;
  topic?: string;
  difficulty?: string;
  jd?: string;
  resume?: string;
  transcript: { role?: string; speaker?: string; text: string }[];
  report: Report;
  elapsed_seconds?: number;
}

export function saveSession(input: SaveSessionInput): Promise<SessionDetail> {
  return jsonFetch<SessionDetail>("/api/sessions", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
export function listSessions(): Promise<SessionSummary[]> {
  return jsonFetch<SessionSummary[]>("/api/sessions");
}
export function getSession(id: number): Promise<SessionDetail> {
  return jsonFetch<SessionDetail>(`/api/sessions/${id}`);
}
export function deleteSession(id: number): Promise<void> {
  return jsonFetch<void>(`/api/sessions/${id}`, { method: "DELETE" });
}

// --- Resume -----------------------------------------------------------------
export interface ResumeOut {
  filename: string;
  text: string;
  chars: number;
}

export async function uploadResume(file: File): Promise<ResumeOut> {
  const token = getToken();
  const fd = new FormData();
  fd.append("file", file);
  const res = await fetch(apiUrl("/api/resume"), {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: fd,
  });
  if (!res.ok) {
    let detail = `${res.status}`;
    try {
      detail = (await res.json()).detail || detail;
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }
  return (await res.json()) as ResumeOut;
}

export function getResume(): Promise<ResumeOut> {
  return jsonFetch<ResumeOut>("/api/resume");
}

// Convert an interview transcript to the saved shape.
export function turnsToTranscript(turns: Turn[]): { role: string; text: string }[] {
  return turns.map((t) => ({ role: t.role, text: t.text }));
}

// --- Billing / subscription (credit-based) ----------------------------------
export interface Plan {
  id: string;
  credits: number;
  amount: number;
  label: string;
  tag: string;
}

export interface Entitlement {
  is_admin: boolean;
  credits: number;
  free_used: number;
  free_limit: number;
  free_left: number;
  can_start: boolean;
  plans: Plan[];
}

export interface BillingInfo {
  upi_id: string;
  payee: string;
  plan_id: string;
  credits: number;
  amount: number;
  currency: string;
  upi_uri: string;
  qr_data_url: string;
}

export interface PaymentRequestOut {
  id: number;
  plan_id: string;
  credits: number;
  amount: number;
  txn_ref: string;
  status: string;
  created_at: string;
}

export interface AdminPayment {
  id: number;
  user_id: number;
  user_email: string;
  user_name: string;
  plan_id: string;
  credits: number;
  amount: number;
  txn_ref: string;
  status: string;
  created_at: string;
  user_credits: number;
}

export function getEntitlement(): Promise<Entitlement> {
  return jsonFetch<Entitlement>("/api/billing/entitlement");
}
export function getBillingInfo(planId: string): Promise<BillingInfo> {
  return jsonFetch<BillingInfo>(`/api/billing/info?plan=${encodeURIComponent(planId)}`);
}
export function submitPayment(planId: string, txnRef: string): Promise<PaymentRequestOut> {
  return jsonFetch<PaymentRequestOut>("/api/billing/request", {
    method: "POST",
    body: JSON.stringify({ plan_id: planId, txn_ref: txnRef }),
  });
}
export function myPaymentRequests(): Promise<PaymentRequestOut[]> {
  return jsonFetch<PaymentRequestOut[]>("/api/billing/requests");
}
export function adminListPayments(status = "pending"): Promise<AdminPayment[]> {
  return jsonFetch<AdminPayment[]>(`/api/admin/payments?status=${status}`);
}
export function adminApprove(id: number): Promise<AdminPayment> {
  return jsonFetch<AdminPayment>(`/api/admin/payments/${id}/approve`, { method: "POST" });
}
export function adminReject(id: number): Promise<AdminPayment> {
  return jsonFetch<AdminPayment>(`/api/admin/payments/${id}/reject`, { method: "POST" });
}

// --- Admin: plans + users ---------------------------------------------------
export interface AdminPlan {
  id: number;
  code: string;
  credits: number;
  amount: number;
  label: string;
  tag: string;
  active: boolean;
  sort: number;
}

export interface AdminUser {
  id: number;
  email: string;
  name: string;
  credits: number;
  is_admin: boolean;
  sessions: number;
  created_at: string;
}

export function adminListPlans(): Promise<AdminPlan[]> {
  return jsonFetch<AdminPlan[]>("/api/admin/plans");
}
export function adminCreatePlan(body: Partial<AdminPlan>): Promise<AdminPlan> {
  return jsonFetch<AdminPlan>("/api/admin/plans", { method: "POST", body: JSON.stringify(body) });
}
export function adminUpdatePlan(id: number, body: Partial<AdminPlan>): Promise<AdminPlan> {
  return jsonFetch<AdminPlan>(`/api/admin/plans/${id}`, { method: "PUT", body: JSON.stringify(body) });
}
export function adminDeletePlan(id: number): Promise<void> {
  return jsonFetch<void>(`/api/admin/plans/${id}`, { method: "DELETE" });
}
export function adminListUsers(q = ""): Promise<AdminUser[]> {
  return jsonFetch<AdminUser[]>(`/api/admin/users?q=${encodeURIComponent(q)}`);
}
export function adminGrant(
  userId: number,
  body: { credits?: number; plan_code?: string; mode?: "add" | "set" },
): Promise<AdminUser> {
  return jsonFetch<AdminUser>(`/api/admin/users/${userId}/grant`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}
