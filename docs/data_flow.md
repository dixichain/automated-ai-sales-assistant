# Data Flow: VOL-Stahl AI Sales Assistant

This document explains how data moves through the n8n workflow from **incoming email** to **final quote**.

---

## 1) Ingestion & Normalization

**Trigger:** Outlook email (unread).  
**Node:** `universal_extractor.js`  
**Output:** `email.text_clean` (plain text), plus metadata (`from`, `subject`, `messageId`, `conversationId`).

- HTML is converted to text while keeping paragraph/newline structure.
- Styles/scripts are stripped; non-breaking spaces and extra whitespace normalized.

**Thread context:**  
`thread_compiler.js` fetches prior messages in the conversation (if any) and composes a concise context block used later by the LLM agents.

---

## 2) Case Identification

- Extract `caseId` from subject if present (pattern `CASE-YYYYMMDDHHMMSS-###`).
- If no caseId, the workflow uses Outlook `conversationId` to resolve the case.
- `coin_case.js` can mint a new `caseId` for new inquiries (time-based, collision-safe).

Results are written/read from **Google Sheets** “Case Registry” to determine if the message belongs to an **existing case** or starts a **new case**.

---

## 3) Information Extraction (LLM + Schema)

**Agent:** Classifier (prompt with strict JSON parser).  
**Inputs:** `email.text_clean`, compiled thread, known customer/account hints.  
**Outputs (structured):**
- `extracted.products[]` with name, requested quantities/units, dimensions (e.g., diameter), optional length
- `deliveryRequest`, `deliveryAddress`, `deliveryDate`
- `matchedProducts[]`, `matchSuccess`, `matchReport`
- `unitMatch` and other flags used downstream

**Notes:** The prompt enforces JSON schema to keep outputs deterministic and machine-writable.

---

## 4) Item Matching (Supabase)

The classifier (or a follow-up node) queries **Supabase** (vector/text filters) to identify the best matching inventory items.  
If matches are ambiguous or multiple candidates exist, the agent sets `matchSuccess = false` and writes a short `matchReport` explaining why.

---

## 5) Unit & Quantity Validation

**Node:** `unit_converter.js`  
- Converts between `kg`, `m`, `STK`, and `t` using known product attributes (e.g., `specWeight`, standard lengths).  
- Derives final orderable quantities in the **base unit of measure** expected by the ERP.  
- Sets `convSuccess = true/false` accordingly.

---

## 6) Case-State Update / Clarification

**Agent:** Update Manager  
- Reads the existing case row from Google Sheets.  
- Compares **missing info** (e.g., delivery address/date, length, unit) against the new email.  
- If still incomplete, prepares a **clarification reply** and updates the sheet.

**Agent:** Update Case  
- When all required fields are present **and** `matchSuccess` & `convSuccess` are true, prepares **Sales Quote Lines (sqLines)**: customer id, document dates, and normalized items.

---

## 7) Quote Creation (ERP)

- The workflow calls **NAV ERP** (HTTP Request) to create a quote.  
- Waits for document generation, then fetches the **PDF**.

**Node:** `pdf_converter.js`  
- Renames/validates the PDF filename (e.g., `CASE-..._Quote.pdf`) and passes it to the mailer.

---

## 8) Outbound Email

- Sends a professional reply: either **quote attached** or **request for clarification**.  
- Uses a “new case” prompt (for first contact) or “update case” prompt (for ongoing threads).  
- CC/BCC can be configured via environment variables.

---

## 9) Persistence & Observability

- All case updates are written back to **Google Sheets** (status, extracted fields, match reports).  
- Failures (HTTP/LLM/Parsing) should be logged; the repo’s mock/demo mode can be used for safe testing.

---

## Variables & Secrets

Configure these via `.env` (examples in `.env.example`):
- `OUTLOOK_*`, `OPENAI_API_KEY`, `SUPABASE_*`, `NAV_API_*`, `GOOGLE_SHEETS_*`, `SALES_ADMIN_EMAIL`.

---

## Mock/Demo Mode (Optional)

For public demos, connect the workflow to mock HTTP nodes using static JSON fixtures.  
This lets reviewers run the workflow without access to real ERP, inbox, or inventory services.
