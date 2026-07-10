// Backend base URL for all HTTP + WebSocket calls.
//
// Default = SAME ORIGIN (empty): API calls become relative ("/api/...") and the
// WebSocket uses the page's own protocol/host. So when the UI and backend are
// served behind one reverse proxy (e.g. Caddy over HTTPS), it automatically uses
// https + wss with no configuration — and no mixed-content errors.
//
// Set VITE_API_URL only for a SPLIT deployment where the API is on a different
// origin than the UI (e.g. VITE_API_URL=http://localhost:8014 for local dev
// against a separate backend).
const RAW = import.meta.env.VITE_API_URL ?? "";

export const API_BASE = RAW.replace(/\/+$/, "");

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export function wsUrl(path: string): string {
  if (API_BASE) {
    const u = new URL(API_BASE);
    const proto = u.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${u.host}${path}`;
  }
  // Same origin: mirror the page (https -> wss, http -> ws).
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}${path}`;
}
