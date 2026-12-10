"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { getLeadAttribution } from "../lib/lead-attribution";

import { validEmail, validPhone, validZip, MAX_FILES, MAX_FILE_BYTES, MAX_TOTAL_BYTES } from "../lib/estimate-validation";

const estimateConversion = "AW-1034233006/-iDbCJHYzoEdEK7JlO0D";

function trackEstimateConversion(estimateId: string) {
  return new Promise<void>((resolve) => {
    if (!window.gtag) {
      resolve();
      return;
    }

    let completed = false;
    const finish = () => {
      if (completed) return;
      completed = true;
      resolve();
    };

    window.gtag("event", "conversion", {
      send_to: estimateConversion,
      transaction_id: estimateId,
      value: 1,
      currency: "USD",
      event_callback: finish,
      event_timeout: 2000,
    });

    window.setTimeout(finish, 2200);
  });
}

export default function EstimateForm() {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [emailError, setEmailError] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "sending") return;
    const element = event.currentTarget;
    for (const field of Array.from(element.elements)) {
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
        field.setCustomValidity(field.required && !field.value.trim() ? "Please complete this field." : "");
      }
    }
    const phoneField = element.elements.namedItem("phone") as HTMLInputElement;
    phoneField.setCustomValidity(validPhone(phoneField.value) ? "" : "Enter a 10-digit US phone number, or 11 digits starting with 1.");
    const emailField = element.elements.namedItem("email") as HTMLInputElement;
    const zipField = element.elements.namedItem("zipCode") as HTMLInputElement;
    emailField.value = emailField.value.trim();
    zipField.value = zipField.value.trim();
    const emailMessage = validEmail(emailField.value) ? "" : "Enter a valid email address, for example name@example.com.";
    emailField.setCustomValidity(emailMessage);
    setEmailError(emailMessage);
    zipField.setCustomValidity(validZip(zipField.value) ? "" : "Enter a 5-digit ZIP code or ZIP+4, for example 19103 or 19103-1234.");
    if (!element.reportValidity()) return;
    setError("");
    setState("sending");
    const form = new FormData(element);
    try {
      const attachments = await Promise.all(files.map(file => new Promise<{ name: string; data: string }>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(",")[1] });
        reader.onerror = () => reject(new Error(`Unable to read ${file.name}. Please select it again.`));
        reader.readAsDataURL(file);
      })));
      const estimate = { ...Object.fromEntries(form.entries()), attachments, attribution: getLeadAttribution() };
      const response = await fetch("/.netlify/functions/estimates", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(estimate) });
      if (response.status !== 201) { const result = await response.json().catch(() => ({})); throw new Error(result.error || "Could not send your request. Please try again."); }
      const saved = await response.json();
      if (!saved.ok || typeof saved.id !== "string" || !saved.id) throw new Error("Estimate was not saved");
      element.reset();
      setState("sent");
      await trackEstimateConversion(saved.id).catch(() => undefined);
      router.push("/thank-you/");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not send your request."); setState("error"); }
  }

  return <form id="estimate-form" className="estimate-form" style={{ scrollMarginTop: 24 }} onSubmit={submit} onInput={(event) => { const field = event.target; if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.setCustomValidity(""); }}>
    <p>All fields except street address and attachments are required.</p>
    <div className="estimate-honeypot" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
    <div className="form-row"><label>First and last name<input name="name" required autoComplete="name" /></label><label>Phone<input name="phone" required type="tel" inputMode="numeric" pattern="1?[2-9][0-9]{2}[2-9][0-9]{6}" maxLength={11} autoComplete="tel" title="Enter a 10-digit US phone number, or 11 digits starting with 1. Numbers only." onInput={event => { event.currentTarget.value = event.currentTarget.value.replace(/[^0-9]/g, ""); }} /></label></div>
    <label>Email address<input name="email" required type="email" maxLength={160} autoComplete="email" aria-invalid={!!emailError} aria-describedby={emailError ? "estimate-email-error" : undefined} onInvalid={event => { const field = event.currentTarget; const message = "Enter a valid email address, for example name@example.com."; field.setCustomValidity(message); setEmailError(message); }} onChange={event => { event.currentTarget.setCustomValidity(""); if (emailError) setEmailError(validEmail(event.currentTarget.value.trim()) ? "" : "Enter a valid email address, for example name@example.com."); }} onBlur={event => { const field = event.currentTarget; field.value = field.value.trim(); const message = validEmail(field.value) ? "" : "Enter a valid email address, for example name@example.com."; field.setCustomValidity(message); setEmailError(message); }} />{emailError ? <span id="estimate-email-error" className="field-validation-error" role="alert">{emailError}</span> : null}</label>
    <label>Street address (optional)<input name="address" autoComplete="street-address" maxLength={300} placeholder="Street address, city and state" /></label>
    <label>ZIP code<input name="zipCode" required autoComplete="postal-code" inputMode="numeric" pattern="[0-9]{5}(-[0-9]{4})?" maxLength={10} placeholder="19103" title="Enter a 5-digit ZIP code or ZIP+4 (for example, 19103 or 19103-1234)." /></label>
    <div className="form-row"><label>Project type<select name="project" required defaultValue=""><option value="" disabled>Select project type</option><option>Kitchen</option><option>Bathroom</option><option>Fireplace</option><option>Bar</option><option>Other</option></select></label><label>Material of interest<select name="material" required defaultValue=""><option value="" disabled>Select material</option><option>Not sure yet</option><option>Granite</option><option>Marble</option><option>Quartz</option><option>Quartzite</option><option>Other</option></select></label></div>
    <label>Tell us about your project<textarea name="message" required rows={5} placeholder="Approximate dimensions, timeline, colors you like..." /></label>
    <label>Project files (optional)<input disabled={state === "sending"} type="file" multiple accept=".jpg,.jpeg,.png,.webp,.pdf" onChange={event => {
      const selected = Array.from(event.target.files || []);
      const next = [...files];
      const rejected: string[] = [];
      for (const file of selected) {
        if (!/\.(jpe?g|png|webp|pdf)$/i.test(file.name)) { rejected.push(file.name + ": unsupported format. Choose JPG, PNG, WebP or PDF."); continue; }
        if (!file.size) { rejected.push(file.name + ": this file is empty."); continue; }
        if (file.size > MAX_FILE_BYTES) { rejected.push(file.name + ": " + (file.size / 1024 / 1024).toFixed(1) + " MB exceeds the 3 MB file limit. Please compress it."); continue; }
        if (next.length >= MAX_FILES) { rejected.push(file.name + ": maximum 5 files. Remove one first."); continue; }
        if (next.reduce((sum, item) => sum + item.size, 0) + file.size > MAX_TOTAL_BYTES) { rejected.push(file.name + ": combined uploads exceed 3 MB. Please compress files or remove one."); continue; }
        next.push(file);
      }
      setFiles(next);
      setError(rejected.join(" "));
      event.target.value = "";
    }} /><small>Up to 5 images or PDFs. Maximum 3 MB per file and 3 MB total. Choose files again to add more.</small></label>
    {files.length ? <ul>{files.map((file, index) => <li key={index}>{file.name} ({Math.ceil(file.size / 1024)} KB) <button type="button" disabled={state === "sending"} onClick={() => { setFiles(current => current.filter((_, i) => i !== index)); setError(""); }}>Remove</button></li>)}</ul> : null}
    {error ? <p className="form-error" role="alert">{error}</p> : null}
    <button className="button gold" type="submit" disabled={state === "sending"}>{state === "sending" ? "Sending…" : "Send estimate request"}</button>
    {state === "sent" ? <p className="form-success" role="status">Thank you. Your estimate request was received.</p> : null}

  </form>;
}
