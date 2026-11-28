# ClearMed: Hospital Bill Transparency & Audit

ClearMed helps patients understand their hospital bills. Upload a bill, and the app reads the line items, explains medical terms in plain language, flags charges that are worth asking the hospital about, and helps you write a query letter.

**Live app:** https://clearmed.ai.studio

> ClearMed is a student project built for the Second Year Mini-Project at Dayananda Sagar College of Engineering (DSCE), Bengaluru. It is an aid for understanding bills, not legal or medical advice. Flags mean "worth asking about", not "overcharged".

## Why this project

Many patients receive bills that are not itemised or are full of medical terms and codes. Reference prices exist, but they are scattered and hard to use. ClearMed gives patients a simple, free way to read a bill and know what to ask.

## Features

- Upload a hospital bill (image or PDF) and extract its line items using the Gemini API
- Medical term dictionary with plain-language explanations
- Reference price comparison and flagged items on each bill
- Transparency score and anomaly checks for each bill
- Insurance document analysis and claim estimation
- AI assistant that answers questions about your bill
- Generated query letter to send to the hospital's billing desk
- PDF report of the bill analysis
- User accounts with a dashboard of past bills

## Tech stack

| Part | Tools |
| --- | --- |
| Front end | React, TypeScript, Vite, Tailwind CSS, Chart.js |
| Back end | Node.js, Express |
| Database | SQLite (better-sqlite3) |
| AI | Google Gemini API (`@google/genai`) |
| Reports | jsPDF |

## Run it locally

1. Install Node.js 20 or newer.
2. Clone the repo and install dependencies:
   ```bash
   git clone https://github.com/sunehamanjunath/ClearMed.git
   cd ClearMed
   npm install
   ```
3. Copy `.env.example` to `.env` and set your own Gemini API key:
   ```
   GEMINI_API_KEY="your-key-here"
   ```
4. Start the app:
   ```bash
   npm run dev
   ```
5. Open http://localhost:3000

Never commit your `.env` file or share your API key.

## Project structure

```
server.ts          Express server and API routes
server/            Gemini calls, database, analysis logic, dictionary data
src/               React app (pages, components, types, utilities)
public/            Static files
```

## Limitations

- Reference prices and rules are for guidance only and may be out of date.
- Reading bills with AI can make mistakes, so always check the extracted items.
- Do not upload bills containing details you are not comfortable sharing.

## Team

Suneha Manjunath and team, Department of Computer Science and Engineering, DSCE.
