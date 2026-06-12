import fs from 'fs/promises';
import path from 'path';

const DB_FILE = path.join(process.cwd(), 'src/data/db.json');

async function readDB() {
  try {
    const data = await fs.readFile(DB_FILE, 'utf-8');
    return JSON.parse(data);
  } catch (error) {
    return {
      applicants: [],
      transactions: [],
      webhookLogs: [],
      webhookConfig: { url: "" }
    };
  }
}

async function writeDB(data) {
  await fs.writeFile(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

export async function getApplicants() {
  const db = await readDB();
  return db.applicants;
}

export async function getApplicant(udyamNumber) {
  const applicants = await getApplicants();
  return applicants.find(a => a.udyamNumber === udyamNumber) || null;
}

export async function saveApplicant(applicant) {
  const db = await readDB();
  const idx = db.applicants.findIndex(a => a.udyamNumber === applicant.udyamNumber);
  if (idx !== -1) {
    db.applicants[idx] = applicant;
  } else {
    db.applicants.push(applicant);
  }
  await writeDB(db);
}

export async function getTransactions(udyamNumber) {
  const db = await readDB();
  if (!udyamNumber) return db.transactions;
  return db.transactions.filter(t => t.udyamNumber === udyamNumber);
}

export async function addTransaction(transaction) {
  const db = await readDB();
  const newTxn = {
    id: 'TXN_' + Date.now() + Math.random().toString(36).substring(2, 6).toUpperCase(),
    timestamp: new Date().toISOString(),
    ...transaction
  };
  db.transactions.push(newTxn);
  await writeDB(db);
  return newTxn;
}

export async function updateTransactionStatus(txnId, status) {
  const db = await readDB();
  const idx = db.transactions.findIndex(t => t.id === txnId);
  if (idx !== -1) {
    db.transactions[idx].status = status;
    await writeDB(db);
  }
}

export async function getWebhookLogs() {
  const db = await readDB();
  return db.webhookLogs;
}

export async function addWebhookLog(log) {
  const db = await readDB();
  db.webhookLogs.push({
    id: 'LOG_' + Date.now() + Math.random().toString(36).substring(2, 6).toUpperCase(),
    timestamp: new Date().toISOString(),
    ...log
  });
  if (db.webhookLogs.length > 50) {
    db.webhookLogs = db.webhookLogs.slice(-50);
  }
  await writeDB(db);
}

export async function getWebhookConfig() {
  const db = await readDB();
  return db.webhookConfig || { url: "" };
}

export async function updateWebhookConfig(url) {
  const db = await readDB();
  db.webhookConfig = { url };
  await writeDB(db);
}

export async function resetDB() {
  const initial = {
    applicants: [],
    transactions: [],
    webhookLogs: [],
    webhookConfig: { url: "" }
  };
  await writeDB(initial);
}
