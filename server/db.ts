import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AnalyzedBill, UserProfile } from '../src/types.ts';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'clearmed.db');
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    consent_save_history INTEGER NOT NULL DEFAULT 1,
    mask_patient_id_in_exports INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS bills (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    hospital_name TEXT NOT NULL,
    invoice_number TEXT NOT NULL,
    admission_date TEXT NOT NULL,
    discharge_date TEXT NOT NULL,
    stated_total REAL NOT NULL,
    transparency_score INTEGER NOT NULL,
    anomaly_count INTEGER NOT NULL,
    data_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  phone: string;
  city: string;
  consent_save_history: number;
  mask_patient_id_in_exports: number;
  created_at: string;
}

function mapUserRow(row: UserRow): UserProfile {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    city: row.city,
    consentSaveHistory: Boolean(row.consent_save_history),
    maskPatientIdInExports: Boolean(row.mask_patient_id_in_exports),
    createdAt: row.created_at,
  };
}

export function createUser(input: {
  name: string;
  email: string;
  password: string;
  phone?: string;
  city?: string;
}): { user: UserProfile; token: string } {
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = db
    .prepare('SELECT id FROM users WHERE email = ?')
    .get(normalizedEmail) as { id: string } | undefined;
  if (existing) {
    throw new Error('EMAIL_EXISTS');
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const passwordHash = hashPassword(input.password);

  db.prepare(
    `INSERT INTO users (id, name, email, password_hash, phone, city, consent_save_history, mask_patient_id_in_exports, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?)`
  ).run(
    id,
    input.name.trim(),
    normalizedEmail,
    passwordHash,
    (input.phone ?? '').trim(),
    (input.city ?? '').trim(),
    now
  );

  const token = createSession(id);
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow;
  return { user: mapUserRow(userRow), token };
}

export function authenticateUser(email: string, password: string): { user: UserProfile; token: string } | null {
  const normalizedEmail = email.trim().toLowerCase();
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail) as UserRow | undefined;
  if (!row) return null;
  if (!verifyPassword(password, row.password_hash)) return null;
  const token = createSession(row.id);
  return { user: mapUserRow(row), token };
}

export function createSession(userId: string): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expires.toISOString(), now.toISOString());
  return rawToken;
}

export function getUserByToken(rawToken: string | null | undefined): UserProfile | null {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const session = db
    .prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?')
    .get(tokenHash) as { user_id: string; expires_at: string } | undefined;
  if (!session) return null;
  if (new Date(session.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id) as UserRow | undefined;
  return userRow ? mapUserRow(userRow) : null;
}

export function revokeSession(rawToken: string): void {
  const tokenHash = hashToken(rawToken);
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function updateUserProfile(
  userId: string,
  updates: {
    name?: string;
    phone?: string;
    city?: string;
    consentSaveHistory?: boolean;
    maskPatientIdInExports?: boolean;
  }
): UserProfile {
  const current = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  if (!current) throw new Error('USER_NOT_FOUND');

  db.prepare(
    `UPDATE users SET
      name = ?,
      phone = ?,
      city = ?,
      consent_save_history = ?,
      mask_patient_id_in_exports = ?
     WHERE id = ?`
  ).run(
    updates.name !== undefined ? updates.name.trim() : current.name,
    updates.phone !== undefined ? updates.phone.trim() : current.phone,
    updates.city !== undefined ? updates.city.trim() : current.city,
    updates.consentSaveHistory !== undefined
      ? updates.consentSaveHistory
        ? 1
        : 0
      : current.consent_save_history,
    updates.maskPatientIdInExports !== undefined
      ? updates.maskPatientIdInExports
        ? 1
        : 0
      : current.mask_patient_id_in_exports,
    userId
  );

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
  return mapUserRow(updated);
}

export function saveBillForUser(userId: string, bill: AnalyzedBill): AnalyzedBill {
  const now = new Date().toISOString();
  const savedBill: AnalyzedBill = { ...bill, savedToAccount: true };
  db.prepare(
    `INSERT INTO bills (
      id, user_id, hospital_name, invoice_number, admission_date, discharge_date,
      stated_total, transparency_score, anomaly_count, data_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      hospital_name = excluded.hospital_name,
      invoice_number = excluded.invoice_number,
      admission_date = excluded.admission_date,
      discharge_date = excluded.discharge_date,
      stated_total = excluded.stated_total,
      transparency_score = excluded.transparency_score,
      anomaly_count = excluded.anomaly_count,
      data_json = excluded.data_json,
      updated_at = excluded.updated_at`
  ).run(
    savedBill.id,
    userId,
    savedBill.metadata.hospitalName || 'Hospital Bill',
    savedBill.metadata.invoiceNumber || '',
    savedBill.metadata.admissionDate || '',
    savedBill.metadata.dischargeDate || '',
    savedBill.metadata.statedTotal || 0,
    savedBill.transparencyScore.overallScore,
    savedBill.anomalies.length,
    JSON.stringify(savedBill),
    savedBill.createdAt || now,
    now
  );
  return savedBill;
}

export function listBillsForUser(userId: string): AnalyzedBill[] {
  const rows = db
    .prepare('SELECT data_json FROM bills WHERE user_id = ? ORDER BY updated_at DESC')
    .all(userId) as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as AnalyzedBill);
}

export function getBillForUser(userId: string, billId: string): AnalyzedBill | null {
  const row = db
    .prepare('SELECT data_json FROM bills WHERE id = ? AND user_id = ?')
    .get(billId, userId) as { data_json: string } | undefined;
  return row ? (JSON.parse(row.data_json) as AnalyzedBill) : null;
}

export function deleteBillForUser(userId: string, billId: string): boolean {
  const result = db
    .prepare('DELETE FROM bills WHERE id = ? AND user_id = ?')
    .run(billId, userId);
  return result.changes > 0;
}

export function deleteAllBillsForUser(userId: string): number {
  const result = db.prepare('DELETE FROM bills WHERE user_id = ?').run(userId);
  return result.changes;
}
