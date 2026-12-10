"use client";

import { FormEvent, useEffect, useMemo, useState, useRef, useId } from "react";
import AdminPhotos from "./AdminPhotos";
import type { EmailNotification } from "../../netlify/functions/_lib/estimate-email";
import { attributionLabel, type LeadAttribution } from "../lib/lead-attribution";
import AdminSpecials from "./AdminSpecials";

type Role = "admin" | "staff";
type SessionUser = { sub: string; email: string; role: Role };
type EstimateStatus = "New" | "Contacted" | "Scheduled" | "Won" | "Archived";
type Estimate = { attachments?: { id: string; name: string }[]; id: string; createdAt: string; name: string; phone: string; email: string; address?: string; zipCode?: string; project: string; material: string; message: string; status: EstimateStatus; attribution?: LeadAttribution; emailNotification?: EmailNotification | null };
type AdminUser = { id: string; email: string; role: Role; active: boolean; createdAt: string };
const emailLabels = { accepted: "Accepted by email provider", failed: "Email rejected", "not-configured": "Email setup required", unknown: "Unknown — check email provider logs", sending: "Sending — refresh shortly" };
const statuses: EstimateStatus[] = ["New", "Contacted", "Scheduled", "Won", "Archived"];
const api = "/.netlify/functions";

async function request(path: string, options?: RequestInit) {
  const response = await fetch(`${api}/${path}`, { credentials: "same-origin", cache: "no-store", ...options, headers: { "content-type": "application/json", ...(options?.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

function formatDate(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? "Unknown date" : new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(date); }
function csvEscape(value: string) { return `"${value.replace(/"/g, '""')}"`; }

function EstimateNotes({ message }: { message: string }) {
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const element = content.current;
    if (!element) return;
    const measure = () => {
      const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
      setOverflows(element.scrollHeight > lineHeight * 5 + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [message]);
  return <><div id={id} ref={content} className={expanded ? "estimate-notes expanded" : "estimate-notes"}>{message || "No message provided."}</div>{overflows ? <button className="estimate-notes-toggle" type="button" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}>{expanded ? "See less" : "See more"}</button> : null}</>;
}

export default function AdminEstimates() {
  const [session, setSession] = useState<SessionUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [estimates, setEstimates] = useState<Estimate[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"All" | EstimateStatus>("All");
  const [tab, setTab] = useState<"estimates" | "users" | "photos" | "specials">("estimates");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [savingStatus, setSavingStatus] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ id: string; text: string } | null>(null);
  const [retryingEmail, setRetryingEmail] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  async function loadEstimates() { const data = await request("estimates"); setEstimates(data.estimates || []); }
  async function loadUsers() { if (session?.role === "admin") { const data = await request("admin-users"); setUsers(data.users || []); } }

  useEffect(() => { request("admin-auth").then((data) => setSession(data.user)).catch(() => setSession(null)).finally(() => setChecking(false)); }, []);
  useEffect(() => { if (session) loadEstimates().catch((e) => setError(e.message)); }, [session]);
  useEffect(() => { if (tab === "users" && session?.role === "admin") loadUsers().catch((e) => setError(e.message)); }, [tab, session]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return estimates.filter((estimate) => (status === "All" || estimate.status === status) && (!normalized || `${estimate.name} ${estimate.phone} ${estimate.email} ${estimate.address || ""} ${estimate.zipCode || ""} ${estimate.project} ${estimate.material} ${estimate.message} ${attributionLabel(estimate.attribution, estimate.createdAt)} ${estimate.attribution?.utm_campaign || ""}`.toLowerCase().includes(normalized)));
  }, [estimates, query, status]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const form = new FormData(event.currentTarget);
    try { const data = await request("admin-auth", { method: "POST", body: JSON.stringify({ email: form.get("email"), password: form.get("password") }) }); setSession({ sub: data.user.id, email: data.user.email, role: data.user.role }); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to sign in"); }
    finally { setBusy(false); }
  }

  async function logout() {
    setLoggingOut(true); setError("");
    try {
      await request("admin-auth", { method: "DELETE" });
      setSession(null); setEstimates([]); setUsers([]);
      // Reload to discard all loaded admin forms and return to the sign-in screen.
      window.location.replace("/admin/");
    } catch { setError("Unable to log out. Please try again."); setLoggingOut(false); }
  }
  async function updateStatus(id: string, next: EstimateStatus) {
    if (savingStatus) return;
    setSavingStatus(id); setStatusNotice(null); setError("");
    try {
      const data = await request("estimates", { method: "PATCH", body: JSON.stringify({ id, status: next }) });
      if (data.status !== next) throw new Error("Status was not confirmed. Please refresh and try again.");
      setEstimates(items => items.map(item => item.id === id ? { ...item, status: data.status } : item));
      setStatusNotice({ id, text: "Saved automatically" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save status. Please try again.");
      setStatusNotice({ id, text: "Not saved — please try again" });
    } finally { setSavingStatus(null); }
  }
  async function retryEmail(id: string) {
    setRetryingEmail(id); setError("");
    try { const data = await request("estimates", { method: "PATCH", body: JSON.stringify({ id, action: "retry-email" }) }); setEstimates(items => items.map(item => item.id === id ? { ...item, emailNotification: data.emailNotification } : item)); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to retry email"); }
    finally { setRetryingEmail(null); }
  }
  async function removeEstimate(id: string) { if (!confirm("Delete this estimate permanently?")) return; await request("estimates", { method: "DELETE", body: JSON.stringify({ id }) }); setEstimates((items) => items.filter((item) => item.id !== id)); }

  async function addUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    // React clears event.currentTarget once the synchronous submit callback returns.
    const element = event.currentTarget;
    const form = new FormData(element);
    try {
      const data = await request("admin-users", { method: "POST", body: JSON.stringify({ email: form.get("email"), password: form.get("password"), role: form.get("role") }) });
      // Use the saved user returned by the API; an immediate storage list can be stale.
      setUsers((items) => [...items.filter((user) => user.id !== data.user.id), data.user].sort((a, b) => a.email.localeCompare(b.email)));
      element.reset();
      setNotice(`User ${data.user.email} was created successfully.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to add user");
      // An earlier successful save may have shown the old form-reset error.
      await loadUsers().catch(() => {});
    } finally { setBusy(false); }
  }

  async function toggleUser(user: AdminUser) { await request("admin-users", { method: "PATCH", body: JSON.stringify({ id: user.id, active: !user.active }) }); await loadUsers(); }
  async function resetPassword(user: AdminUser) { const password = prompt(`Enter a new password for ${user.email} (minimum 8 characters):`); if (!password) return; try { await request("admin-users", { method: "PATCH", body: JSON.stringify({ id: user.id, password }) }); alert("Password updated."); } catch (e) { setError(e instanceof Error ? e.message : "Unable to reset password"); } }

  function exportCsv() {
    const rows = [["Date", "Name", "Phone", "Email", "Project address", "ZIP code", "Project", "Material", "Status", "Message", "Source", "Campaign", "Ad group", "Keyword", "GCLID", "GBRAID", "WBRAID", "Landing page", "Tagged visit date"], ...filtered.map((item) => [formatDate(item.createdAt), item.name, item.phone, item.email, item.address || "", item.zipCode || "", item.project, item.material, item.status, item.message, attributionLabel(item.attribution, item.createdAt), item.attribution?.utm_campaign || "", item.attribution?.adgroupid || "", item.attribution?.utm_term || "", item.attribution?.gclid || "", item.attribution?.gbraid || "", item.attribution?.wbraid || "", item.attribution?.landingPath || "", item.attribution?.capturedAt || ""])];
    const url = URL.createObjectURL(new Blob([rows.map((row) => row.map(csvEscape).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "forever-marble-estimates.csv"; link.click(); URL.revokeObjectURL(url);
  }

  if (checking) return <section className="admin-section"><div className="shell admin-empty"><h2>Loading admin…</h2></div></section>;
  if (!session) return <section className="admin-section"><div className="shell admin-login"><p className="eyebrow">Secure administration</p><h1>Admin Login</h1><p>Sign in to manage estimate requests, website photos and authorized users.</p><form onSubmit={login}><label>Email<input name="email" type="email" required autoComplete="username" /></label><label>Password<input name="password" type="password" required autoComplete="current-password" /></label>{error ? <p className="admin-error">{error}</p> : null}<button className="button gold" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button></form></div></section>;

  return <section className="admin-section"><div className="shell">
    <div className="admin-session"><span>Signed in as <b>{session.email}</b></span><button className="admin-logout" type="button" onClick={logout} disabled={loggingOut}>{loggingOut ? "Logging out…" : "Log out"}</button></div>
    <div className="admin-toolbar"><div><p className="eyebrow">Admin dashboard</p><h1>{tab === "estimates" ? "Estimate Requests" : tab === "photos" ? "Website Photos" : tab === "specials" ? "Specials" : "User Management"}</h1><p>{tab === "estimates" ? "Review shared requests from every browser and update their progress." : tab === "photos" ? "Upload and change photos without editing code." : tab === "specials" ? "Update special offers, photos and prices." : "Create staff accounts, assign passwords and control access."}</p></div><div className="admin-stats" hidden={tab === "photos" || tab === "specials"}><b>{tab === "estimates" ? estimates.length : users.length}</b><span>{tab === "estimates" ? "Total estimates" : "Users"}</span></div></div>
    <div className="admin-tabs"><button className={tab === "estimates" ? "active" : ""} onClick={() => setTab("estimates")}>Estimates</button><button className={tab === "photos" ? "active" : ""} onClick={() => setTab("photos")}>Photos</button><button className={tab === "specials" ? "active" : ""} onClick={() => setTab("specials")}>Specials</button>{session.role === "admin" ? <button className={tab === "users" ? "active" : ""} onClick={() => setTab("users")}>Users</button> : null}</div>
    {error ? <p className="admin-error">{error}</p> : null}
    {tab === "users" && notice ? <p className="photo-success" role="status">{notice}</p> : null}
    {tab === "estimates" ? <>
      <div className="admin-controls"><label>Search<input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, phone, material..." /></label><label>Status<select value={status} onChange={(e) => setStatus(e.target.value as "All" | EstimateStatus)}><option>All</option>{statuses.map((item) => <option key={item}>{item}</option>)}</select></label><button className="button outline" type="button" onClick={() => loadEstimates()}>Refresh</button><button className="button gold" type="button" onClick={exportCsv} disabled={!filtered.length}>Export CSV</button></div>
      {filtered.length ? <div className="estimate-table-wrap" role="region" aria-label="Estimate requests; scroll horizontally to view all columns" tabIndex={0}><table className="estimate-table"><thead><tr><th>Customer</th><th>Project</th><th>Source</th><th>Submitted</th><th>Status</th><th>Notes</th><th>Email alert</th><th>Actions</th></tr></thead><tbody>{filtered.map((estimate) => <tr key={estimate.id}><td><b>{estimate.name}</b><a href={`tel:${estimate.phone}`}>{estimate.phone}</a><a href={`mailto:${estimate.email}`}>{estimate.email}</a><span>{estimate.address || "Address not provided"}</span><span>ZIP: {estimate.zipCode || "Not provided"}</span></td><td><b>{estimate.project}</b><span>{estimate.material}</span></td><td><b>{attributionLabel(estimate.attribution, estimate.createdAt)}</b>{estimate.attribution ? <><span>Campaign: {estimate.attribution.utm_campaign || "Not provided"}</span><span>Keyword: {estimate.attribution.utm_term || "Not provided"}</span><details><summary>Tracking details</summary><p>URL-tagged source; not independently verified by the ad platform.</p><p>Ad group: {estimate.attribution.adgroupid || "Not provided"}</p><p>Landing page: {estimate.attribution.landingPath}</p><p>Tagged visit: {formatDate(estimate.attribution.capturedAt)}</p><p>Click ID: {estimate.attribution.gclid || estimate.attribution.gbraid || estimate.attribution.wbraid || "Not provided"}</p></details></> : null}</td><td>{formatDate(estimate.createdAt)}</td><td><select aria-label={`Status for ${estimate.name}`} disabled={savingStatus !== null} value={estimate.status} onChange={(e) => void updateStatus(estimate.id, e.target.value as EstimateStatus)}>{statuses.map((item) => <option key={item}>{item}</option>)}</select><span role="status">{savingStatus === estimate.id ? "Saving…" : statusNotice?.id === estimate.id ? statusNotice.text : "Changes save automatically"}</span></td><td><EstimateNotes message={estimate.message} />{estimate.attachments?.map(file => <a key={file.id} href={`/.netlify/functions/estimate-file?estimate=${estimate.id}&file=${file.id}`}>Download {file.name}</a>)}</td><td>{estimate.emailNotification ? <><span>{emailLabels[estimate.emailNotification.status]}</span>{["failed", "not-configured"].includes(estimate.emailNotification.status) ? <button type="button" disabled={retryingEmail !== null} onClick={() => void retryEmail(estimate.id)}>{retryingEmail === estimate.id ? "Retrying…" : "Retry email"}</button> : null}</> : "No email record"}</td><td><button onClick={() => removeEstimate(estimate.id)}>Delete</button></td></tr>)}</tbody></table></div> : <div className="admin-empty"><h2>No estimates found</h2><p>New website submissions will appear here automatically.</p></div>}
    </> : tab === "photos" ? <AdminPhotos /> : tab === "specials" ? <AdminSpecials /> : <>
      <form className="admin-user-form" onSubmit={addUser}><label>Email<input name="email" type="email" required /></label><label>Temporary password<input name="password" type="password" minLength={8} required /></label><label>Role<select name="role"><option value="staff">Staff</option><option value="admin">Administrator</option></select></label><button className="button gold" disabled={busy}>Add user</button></form>
      <div className="admin-user-list">{users.map((user) => <article key={user.id}><div><b>{user.email}</b><span>{user.role} · {user.active ? "Active" : "Disabled"}</span></div><div><button onClick={() => resetPassword(user)}>Reset password</button><button onClick={() => toggleUser(user)}>{user.active ? "Disable" : "Enable"}</button></div></article>)}</div>
    </>}
  </div></section>;
}
