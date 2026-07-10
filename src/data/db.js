import fs from 'fs/promises';
import path from 'path';

const DB_FILE = path.join(process.cwd(), 'src/data/db.json');

// Get KV namespace if available
async function getKV() {
  try {
    // @ts-ignore
    const { env } = await import('cloudflare:workers');
    if (env && env.DB_KV) {
      return env.DB_KV;
    }
  } catch (e) {
    // Not running in Cloudflare/workerd env
  }
  return null;
}

// --- Global FIFO Mutex Lock ---
let lockPromise = Promise.resolve();

async function acquireLock() {
  const previousLock = lockPromise;
  let release;
  lockPromise = new Promise((resolve) => {
    release = resolve;
  });
  await previousLock;
  return release;
}

export async function runLocked(fn) {
  const release = await acquireLock();
  try {
    return await fn();
  } finally {
    release();
  }
}

// --- DB read/write core (non-locking, private) ---
async function readDB() {
  const kv = await getKV();
  if (kv) {
    try {
      const data = await kv.get('db_state');
      if (data) {
        const parsed = JSON.parse(data);
        return {
          applicants: parsed.applicants || [],
          transactions: parsed.transactions || [],
          webhookLogs: parsed.webhookLogs || [],
          webhookConfig: parsed.webhookConfig || { url: "" },
          products: parsed.products || [],
          settlements: parsed.settlements || []
        };
      }
    } catch (error) {
      console.error('Failed to read from KV, falling back to defaults:', error);
    }
  }

  try {
    const data = await fs.readFile(DB_FILE, 'utf-8');
    const parsed = JSON.parse(data);
    // Ensure all required collections exist
    return {
      applicants: parsed.applicants || [],
      transactions: parsed.transactions || [],
      webhookLogs: parsed.webhookLogs || [],
      webhookConfig: parsed.webhookConfig || { url: "" },
      products: parsed.products || [],
      settlements: parsed.settlements || []
    };
  } catch (error) {
    return {
      applicants: [],
      transactions: [],
      webhookLogs: [],
      webhookConfig: { url: "" },
      products: [],
      settlements: []
    };
  }
}

async function writeDB(data) {
  const kv = await getKV();
  if (kv) {
    try {
      await kv.put('db_state', JSON.stringify(data));
      return;
    } catch (error) {
      console.error('Failed to write to KV, falling back to file:', error);
    }
  }

  await fs.writeFile(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

// --- Transactional Executor ---
export async function runTransaction(callback) {
  return await runLocked(async () => {
    const db = await readDB();
    
    // Pass a transactional context containing in-memory read/write operations
    const tx = {
      db,
      getApplicant: (udyamNumber) => {
        return db.applicants.find(a => a.udyamNumber === udyamNumber) || null;
      },
      saveApplicant: (applicant) => {
        const idx = db.applicants.findIndex(a => a.udyamNumber === applicant.udyamNumber);
        if (idx !== -1) {
          db.applicants[idx] = applicant;
        } else {
          db.applicants.push(applicant);
        }
      },
      getTransactions: (udyamNumber) => {
        if (!udyamNumber) return db.transactions;
        return db.transactions.filter(t => t.udyamNumber === udyamNumber);
      },
      addTransaction: (transaction) => {
        const newTxn = {
          id: 'TXN_' + Date.now() + Math.random().toString(36).substring(2, 6).toUpperCase(),
          timestamp: new Date().toISOString(),
          ...transaction
        };
        db.transactions.push(newTxn);
        return newTxn;
      },
      updateTransactionStatus: (txnId, status) => {
        const idx = db.transactions.findIndex(t => t.id === txnId);
        if (idx !== -1) {
          db.transactions[idx].status = status;
        }
      },
      getWebhookLogs: () => {
        return db.webhookLogs;
      },
      addWebhookLog: (log) => {
        db.webhookLogs.push({
          id: 'LOG_' + Date.now() + Math.random().toString(36).substring(2, 6).toUpperCase(),
          timestamp: new Date().toISOString(),
          ...log
        });
        if (db.webhookLogs.length > 50) {
          db.webhookLogs = db.webhookLogs.slice(-50);
        }
      },
      getWebhookConfig: () => {
        return db.webhookConfig || { url: "" };
      },
      getProducts: () => {
        return db.products || [];
      },
      addProduct: (product) => {
        const newProduct = {
          id: 'PROD_' + Date.now() + Math.random().toString(36).substring(2, 6).toUpperCase(),
          ...product
        };
        db.products.push(newProduct);
        return newProduct;
      },
      getSettlements: (udyamNumber) => {
        if (!udyamNumber) return db.settlements || [];
        return (db.settlements || []).filter(s => s.udyamNumber === udyamNumber);
      },
      addSettlement: (settlement) => {
        const newSettlement = {
          id: 'SETTLE_' + Date.now() + Math.random().toString(36).substring(2, 6).toUpperCase(),
          timestamp: new Date().toISOString(),
          ...settlement
        };
        db.settlements.push(newSettlement);
        return newSettlement;
      }
    };

    const result = await callback(tx);
    await writeDB(db);
    return result;
  });
}

// --- Standalone safe locking wrappers (for single operations outside transactions) ---

export async function getApplicants() {
  return await runLocked(async () => {
    const db = await readDB();
    return db.applicants;
  });
}

export async function getApplicant(udyamNumber) {
  return await runLocked(async () => {
    const db = await readDB();
    return db.applicants.find(a => a.udyamNumber === udyamNumber) || null;
  });
}

export async function saveApplicant(applicant) {
  return await runLocked(async () => {
    const db = await readDB();
    const idx = db.applicants.findIndex(a => a.udyamNumber === applicant.udyamNumber);
    if (idx !== -1) {
      db.applicants[idx] = applicant;
    } else {
      db.applicants.push(applicant);
    }
    await writeDB(db);
  });
}

export async function getTransactions(udyamNumber) {
  return await runLocked(async () => {
    const db = await readDB();
    if (!udyamNumber) return db.transactions;
    return db.transactions.filter(t => t.udyamNumber === udyamNumber);
  });
}

export async function addTransaction(transaction) {
  return await runLocked(async () => {
    const db = await readDB();
    const newTxn = {
      id: 'TXN_' + Date.now() + Math.random().toString(36).substring(2, 6).toUpperCase(),
      timestamp: new Date().toISOString(),
      ...transaction
    };
    db.transactions.push(newTxn);
    await writeDB(db);
    return newTxn;
  });
}

export async function updateTransactionStatus(txnId, status) {
  return await runLocked(async () => {
    const db = await readDB();
    const idx = db.transactions.findIndex(t => t.id === txnId);
    if (idx !== -1) {
      db.transactions[idx].status = status;
      await writeDB(db);
    }
  });
}

export async function getWebhookLogs() {
  return await runLocked(async () => {
    const db = await readDB();
    return db.webhookLogs;
  });
}

export async function addWebhookLog(log) {
  return await runLocked(async () => {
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
  });
}

export async function getWebhookConfig() {
  return await runLocked(async () => {
    const db = await readDB();
    return db.webhookConfig || { url: "" };
  });
}

export async function updateWebhookConfig(url) {
  return await runLocked(async () => {
    const db = await readDB();
    db.webhookConfig = { url };
    await writeDB(db);
  });
}

export async function getProducts() {
  return await runLocked(async () => {
    const db = await readDB();
    return db.products || [];
  });
}

export async function addProduct(product) {
  return await runLocked(async () => {
    const db = await readDB();
    const newProduct = {
      id: 'PROD_' + Date.now() + Math.random().toString(36).substring(2, 6).toUpperCase(),
      ...product
    };
    db.products.push(newProduct);
    await writeDB(db);
    return newProduct;
  });
}

export async function getSettlements(udyamNumber) {
  return await runLocked(async () => {
    const db = await readDB();
    if (!udyamNumber) return db.settlements || [];
    return (db.settlements || []).filter(s => s.udyamNumber === udyamNumber);
  });
}

export async function addSettlement(settlement) {
  return await runLocked(async () => {
    const db = await readDB();
    const newSettlement = {
      id: 'SETTLE_' + Date.now() + Math.random().toString(36).substring(2, 6).toUpperCase(),
      timestamp: new Date().toISOString(),
      ...settlement
    };
    db.settlements.push(newSettlement);
    await writeDB(db);
    return newSettlement;
  });
}

export async function resetDB() {
  return await runLocked(async () => {
    const initial = {
      applicants: [],
      transactions: [],
      webhookLogs: [],
      webhookConfig: { url: "" },
      settlements: [],
      products: [
        {
          id: 'PROD_MOCK_1',
          name: 'Wholesale Biodegradable Garment Bags (Pack of 500)',
          price: 3500,
          description: 'Premium eco-friendly packaging bags for retail apparel stores.',
          category: 'Packaging',
          supplier: 'EcoPack India Ltd.',
          image: 'https://images.unsplash.com/photo-1589939705384-5185137a7f0f?auto=format&fit=crop&w=400&q=80'
        },
        {
          id: 'PROD_MOCK_2',
          name: 'Organic Cotton Weaving Thread (Box of 24 Cones)',
          price: 2200,
          description: 'High-strength combed organic cotton yarn for garment manufacturing.',
          category: 'Raw Materials',
          supplier: 'TexFab Wholesale',
          image: 'https://images.unsplash.com/photo-1605647540924-852290f6b0d5?auto=format&fit=crop&w=400&q=80'
        },
        {
          id: 'PROD_MOCK_3',
          name: 'Heavy Duty Industrial Sewing Needles (Bulk Pack of 100)',
          price: 1200,
          description: 'Hardened steel needles optimized for high-speed industrial stitching.',
          category: 'Machinery & Tools',
          supplier: 'SewTech Machinery',
          image: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=400&q=80'
        },
        {
          id: 'PROD_MOCK_4',
          name: 'Recycled Corrugated Shipping Boxes (Pack of 200)',
          price: 4800,
          description: 'Double-walled heavy duty cardboard boxes for secure shipping and storage.',
          category: 'Packaging',
          supplier: 'EcoPack India Ltd.',
          image: 'https://images.unsplash.com/photo-1513151233558-d860c5398176?auto=format&fit=crop&w=400&q=80'
        }
      ]
    };
    await writeDB(initial);
  });
}
