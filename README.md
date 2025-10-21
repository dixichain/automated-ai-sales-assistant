# VOL-Stahl AI Sales Assistant (n8n + GPT-4 + NAV ERP)

An end-to-end **AI-powered workflow** that converts incoming customer emails into structured sales quotes.  
Built using **n8n**, **GPT-4 with JSON schema validation**, **Supabase vector search**, and **NAV ERP API** for quote creation.

## 🧠 Overview
Automates the complete sales-inquiry process:
1. Receives Outlook emails
2. Extracts product & delivery info using LLM + JSON schema
3. Matches items from Supabase
4. Validates units & readiness
5. Creates quotes in NAV ERP
6. Sends email responses automatically

![Architecture Overview](docs/architecture_overview.jpg)

## 🧩 Structure
- `workflow/sales_assistant.json` – sanitized n8n workflow
- `prompts/` – LLM schemas & prompts
- `scripts/` – JS code nodes
- `examples/` – sample email, output, quote
- `config/` – environment and mock configs
- `docs/` – diagrams and data flow docs

## 🔐 Environment Variables
```bash
NAV_API_URL=
SUPABASE_URL=
SUPABASE_KEY=
OUTLOOK_CLIENT_ID=
OUTLOOK_CLIENT_SECRET=
OPENAI_API_KEY=
GOOGLE_SHEETS_DOC_ID=
GOOGLE_SHEETS_SHEET_GID=
SALES_ADMIN_EMAIL=
```

## 🚀 Usage
1. Import the workflow into n8n.
2. Configure credentials locally.
3. Trigger with a sample email to test automation.

## 📘 License
MIT (see LICENSE for details)
