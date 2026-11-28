import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { AnalyzedBill, ChatMessage } from './src/types.ts';
import {
  authenticateUser,
  createUser,
  deleteAllBillsForUser,
  deleteBillForUser,
  getBillForUser,
  getUserByToken,
  listBillsForUser,
  revokeSession,
  saveBillForUser,
  updateUserProfile,
} from './server/db.ts';
import { CURATED_MEDICAL_DICTIONARY } from './server/dictionaryData.ts';
import {
  analyzeHospitalBillWithGemini,
  analyzeInsuranceWithGemini,
  chatWithBillAssistant,
  generateHospitalQueryLetter,
  lookupMedicalTermWithGemini,
  type UploadedDocPart,
} from './server/gemini.ts';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

interface AuthedRequest extends Request {
  user?: ReturnType<typeof getUserByToken>;
  authToken?: string;
}

function attachUser(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    req.authToken = token;
    req.user = getUserByToken(token);
  }
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Please sign in to access saved account records.' });
    return;
  }
  next();
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  let msg = err instanceof Error ? err.message : String(err);
  // Unwrap JSON error strings returned by SDK
  if (msg.startsWith('{')) {
    try {
      const parsed = JSON.parse(msg) as { error?: { message?: string; code?: number } };
      if (parsed.error?.message) {
        msg = parsed.error.message;
      }
    } catch {
      // Keep original string
    }
  }

  if (msg.includes('GEMINI_API_KEY')) {
    return {
      status: 500,
      message: 'Gemini API key is missing on the server. Please configure GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'API key was rejected by Gemini. Please verify your key in Settings > Secrets.',
    };
  }
  if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) {
    return {
      status: 503,
      message: 'The AI service is momentarily busy due to high demand. Please try asking again in a few seconds.',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'AI quota temporarily exceeded. Please wait a moment and try again.',
    };
  }
  if (msg.includes('404') || msg.includes('NOT_FOUND')) {
    return {
      status: 404,
      message: 'Requested Gemini model endpoint was not found.',
    };
  }
  return {
    status: 500,
    message: msg || 'An unexpected error occurred while processing your request.',
  };
}

const SAMPLE_HOSPITAL_BILL_TEXT = `
APOLLO CARE MULTI-SPECIALTY HOSPITAL, BENGALURU, INDIA
FINAL ITEMIZED INPATIENT BILL (PAGES 1-2) — CURRENCY: INR (₹)
Patient Name: Ananya Deshmukh | Patient ID: IPD-2026-88412
Invoice Number: INV/BLR/26/49102 | Admission Date: 2026-11-10 | Discharge Date: 2026-11-14
Attending Physician: Dr. Rajesh Kulkarni (Internal Medicine & Gastroenterology)

PAGE 1 - ACCOMMODATION, ICU & CONSULTATIONS:
2026-11-10 | Semi-Private Twin Sharing Room (4 Days @ ₹6500) | Qty: 4 | Unit: 6500 | Total: ₹26000
2026-11-10 | ICU High Dependency Observation (Day 1) | Qty: 1 | Unit: 14500 | Total: ₹14500
2026-11-11 | Nursing & Ward Care Charges (4 Days @ ₹1800) | Qty: 4 | Unit: 1800 | Total: ₹7200
2026-11-11 | Specialist Doctor Consultation - Dr. Kulkarni (5 Visits @ ₹1500) | Qty: 5 | Unit: 1500 | Total: ₹7500
2026-11-12 | RMO Duty Doctor Daily Monitoring | Qty: 4 | Unit: 950 | Total: ₹3800
2026-11-10 | Laparoscopic Diagnostic & Therapeutic Procedure (OT Suite) | Qty: 1 | Unit: 38000 | Total: ₹38000
2026-11-10 | Anesthesia & OT Gas Charges | Qty: 1 | Unit: 9500 | Total: ₹9500

PAGE 2 - DIAGNOSTICS, MEDICINES & CONSUMABLES:
2026-11-10 | CBC Complete Blood Count | Qty: 2 | Unit: 650 | Total: ₹1300
2026-11-10 | LFT & KFT Biochemistry Panel | Qty: 1 | Unit: 2200 | Total: ₹2200
2026-11-11 | CECT Abdomen with Contrast | Qty: 1 | Unit: 9800 | Total: ₹9800
2026-11-11 | Inj. Pantoprazole 40mg IV (Pan-IV) | Qty: 6 | Unit: 185 | Total: ₹1110
2026-11-12 | Inj. Ceftriaxone 1g IV (Monocef) | Qty: 6 | Unit: 190 | Total: ₹1140
2026-11-12 | Inj. Ceftriaxone 1g IV (Monocef) | Qty: 6 | Unit: 190 | Total: ₹1140
2026-11-13 | Inj. Pantoprazole 40mg IV (Pan-IV) | Qty: 2 | Unit: 245 | Total: ₹490
2026-11-12 | IV Fluids NS 0.9% 500ml | Qty: 8 | Unit: 110 | Total: ₹1250
2026-11-12 | Surgical Disposables & Sterile Consumables Kit | Qty: 1 | Unit: 8400 | Total: ₹8400
2026-11-13 | Miscellaneous Ward Supplies | Total: ₹2450
2026-11-16 | Follow-up CRP Blood Test | Qty: 1 | Unit: 850 | Total: ₹850
2026-11-14 | MRD Registration & Bio-Medical Waste Surcharge | Qty: 1 | Unit: 1650 | Total: ₹1650
2026-11-14 | GST on Non-Exempt Medical Consumables (12%) | Qty: 1 | Unit: 1008 | Total: ₹1008

SUMMARY:
Stated Subtotal: ₹139288
Stated Taxes: ₹1008
Stated Discount: ₹2000
Stated Grand Total: ₹139800
`;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.use(attachUser);

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Auth routes
  app.post('/api/auth/register', (req: AuthedRequest, res: Response) => {
    try {
      const { name, email, password, phone, city } = req.body as {
        name?: string;
        email?: string;
        password?: string;
        phone?: string;
        city?: string;
      };
      if (!name || !name.trim() || !email || !email.includes('@') || !password || password.length < 8) {
        res.status(400).json({
          error: 'Please provide your name, a valid email address, and a password of at least 8 characters.',
        });
        return;
      }
      const result = createUser({ name, email, password, phone, city });
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }
      res.status(500).json({ error: 'Unable to create account right now.' });
    }
  });

  app.post('/api/auth/login', (req: AuthedRequest, res: Response) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const result = authenticateUser(email, password);
    if (!result) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    res.json(result);
  });

  app.post('/api/auth/logout', (req: AuthedRequest, res: Response) => {
    if (req.authToken) {
      revokeSession(req.authToken);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req: AuthedRequest, res: Response) => {
    res.json({ user: req.user || null });
  });

  app.patch('/api/auth/profile', requireAuth, (req: AuthedRequest, res: Response) => {
    try {
      const updated = updateUserProfile(req.user!.id, req.body);
      res.json({ user: updated });
    } catch {
      res.status(400).json({ error: 'Could not update profile settings.' });
    }
  });

  // Saved Bills CRUD
  app.get('/api/bills', requireAuth, (req: AuthedRequest, res: Response) => {
    const bills = listBillsForUser(req.user!.id);
    res.json({ bills });
  });

  app.get('/api/bills/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const bill = getBillForUser(req.user!.id, String(req.params.id));
    if (!bill) {
      res.status(404).json({ error: 'Bill not found in your saved history.' });
      return;
    }
    res.json({ bill });
  });

  app.post('/api/bills/save', requireAuth, (req: AuthedRequest, res: Response) => {
    const bill = req.body?.bill as AnalyzedBill | undefined;
    if (!bill || !bill.id || !bill.metadata) {
      res.status(400).json({ error: 'Invalid bill payload.' });
      return;
    }
    const saved = saveBillForUser(req.user!.id, bill);
    res.json({ bill: saved });
  });

  app.delete('/api/bills/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const deleted = deleteBillForUser(req.user!.id, String(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: 'Bill not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.delete('/api/bills', requireAuth, (req: AuthedRequest, res: Response) => {
    const count = deleteAllBillsForUser(req.user!.id);
    res.json({ deletedCount: count });
  });

  // Analyze uploaded bill pages (PDF, JPG, PNG, camera capture, or text)
  app.post('/api/bills/analyze', async (req: AuthedRequest, res: Response) => {
    try {
      const { files, rawText } = req.body as {
        files?: UploadedDocPart[];
        rawText?: string;
      };

      const hasFiles = Array.isArray(files) && files.length > 0;
      const hasText = typeof rawText === 'string' && rawText.trim().length > 10;

      if (!hasFiles && !hasText) {
        res.status(400).json({
          error: 'Please upload at least one bill page (PDF, JPG, PNG) or paste bill text.',
        });
        return;
      }

      if (hasFiles) {
        if (files!.length > 10) {
          res.status(400).json({ error: 'Maximum 10 pages per analysis batch.' });
          return;
        }
        for (const f of files!) {
          const mime = (f.mimeType || '').toLowerCase();
          if (!ALLOWED_MIME_TYPES.has(mime)) {
            res.status(400).json({
              error: `Unsupported file format (${f.mimeType}). Please upload PDF, JPG, or PNG files.`,
            });
            return;
          }
          if (!f.base64 || typeof f.base64 !== 'string') {
            res.status(400).json({ error: `File "${f.name}" appears empty.` });
            return;
          }
        }
      }

      let analyzed = await analyzeHospitalBillWithGemini({ files, rawText });
      if (req.user && req.user.consentSaveHistory) {
        analyzed = saveBillForUser(req.user.id, analyzed);
      }

      res.json({ bill: analyzed });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Analyze sample multi-page hospital bill via real Gemini pipeline
  app.post('/api/bills/analyze-sample', async (req: AuthedRequest, res: Response) => {
    try {
      let analyzed = await analyzeHospitalBillWithGemini({
        rawText: SAMPLE_HOSPITAL_BILL_TEXT,
      });
      analyzed.sourceFileNames = ['Apollo_Care_Bill_Page1.pdf', 'Apollo_Care_Bill_Page2.pdf'];
      analyzed.pageCount = 2;

      if (req.user && req.user.consentSaveHistory) {
        analyzed = saveBillForUser(req.user.id, analyzed);
      }

      res.json({ bill: analyzed });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Insurance Policy Analysis
  app.post('/api/insurance/analyze', async (req: AuthedRequest, res: Response) => {
    try {
      const { bill, policyFile, policyDetails } = req.body as {
        bill?: AnalyzedBill;
        policyFile?: UploadedDocPart;
        policyDetails?: {
          insurerName?: string;
          sumInsured?: number;
          roomRentLimitPerDay?: number | null;
          coPayPercentage?: number;
          deductibleAmount?: number;
          notes?: string;
        };
      };

      if (!bill || !bill.lineItems) {
        res.status(400).json({ error: 'An analyzed hospital bill is required first.' });
        return;
      }

      if (policyFile && !ALLOWED_MIME_TYPES.has((policyFile.mimeType || '').toLowerCase())) {
        res.status(400).json({ error: 'Policy file must be PDF, JPG, or PNG.' });
        return;
      }

      const insuranceAnalysis = await analyzeInsuranceWithGemini({
        bill,
        policyFile,
        policyDetails,
      });

      const updatedBill: AnalyzedBill = {
        ...bill,
        insuranceAnalysis,
      };

      if (req.user && req.user.consentSaveHistory && bill.savedToAccount) {
        saveBillForUser(req.user.id, updatedBill);
      }

      res.json({ insuranceAnalysis, bill: updatedBill });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Hospital Query Letter Generator
  app.post('/api/bills/query-letter', async (req: AuthedRequest, res: Response) => {
    try {
      const { bill } = req.body as { bill?: AnalyzedBill };
      if (!bill || !bill.metadata) {
        res.status(400).json({ error: 'An analyzed hospital bill is required.' });
        return;
      }
      const queryLetter = await generateHospitalQueryLetter(bill);
      const updatedBill: AnalyzedBill = { ...bill, queryLetter };
      if (req.user && req.user.consentSaveHistory && bill.savedToAccount) {
        saveBillForUser(req.user.id, updatedBill);
      }
      res.json({ queryLetter, bill: updatedBill });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Medical Dictionary
  app.get('/api/dictionary', (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || 'All');
    const items = CURATED_MEDICAL_DICTIONARY.filter((entry) => {
      const matchesCat = category === 'All' || entry.category === category;
      const matchesQ =
        !q ||
        entry.term.toLowerCase().includes(q) ||
        (entry.fullForm || '').toLowerCase().includes(q) ||
        entry.simpleExplanation.toLowerCase().includes(q);
      return matchesCat && matchesQ;
    });
    res.json({ terms: items });
  });

  app.post('/api/dictionary/lookup', async (req: Request, res: Response) => {
    try {
      const { term } = req.body as { term?: string };
      if (!term || !term.trim()) {
        res.status(400).json({ error: 'Please enter a medical or billing term to decode.' });
        return;
      }
      const existing = CURATED_MEDICAL_DICTIONARY.find(
        (t) =>
          t.term.toLowerCase() === term.trim().toLowerCase() ||
          (t.fullForm || '').toLowerCase() === term.trim().toLowerCase()
      );
      if (existing) {
        res.json({ entry: existing });
        return;
      }
      const entry = await lookupMedicalTermWithGemini(term.trim());
      res.json({ entry });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // AI Hospital Bill Assistant Chat
  app.post('/api/assistant/chat', async (req: Request, res: Response) => {
    try {
      const { question, history, bill } = req.body as {
        question?: string;
        history?: ChatMessage[];
        bill?: AnalyzedBill | null;
      };
      if (!question || !question.trim()) {
        res.status(400).json({ error: 'Please enter a question.' });
        return;
      }
      const reply = await chatWithBillAssistant({
        question: question.trim(),
        history: Array.isArray(history) ? history : [],
        bill: bill ?? null,
      });
      res.json({ reply });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Serve Vite middleware in development or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`ClearMed server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
