import { runTransaction, getWebhookConfig } from '../../data/db.js';

export const POST = async ({ request }) => {
  try {
    const data = await request.json();
    const { udyamNumber, amount } = data;

    if (!udyamNumber || !amount || isNaN(amount) || amount <= 0) {
      return new Response(JSON.stringify({ success: false, error: 'Valid Udyam number and positive payout amount are required.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const payoutAmount = parseFloat(amount);

    // Get Webhook Config first (outside transaction, since it's a simple safe read)
    const config = await getWebhookConfig();
    const webhookUrl = config.url;
    if (!webhookUrl) {
      return new Response(JSON.stringify({ success: false, error: 'Please configure a target Webhook URL in the Operator Settings tab first.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Step 1: Lock, verify limits, deduct balance, create pending transaction
    const step1Result = await runTransaction(async (tx) => {
      const applicant = tx.getApplicant(udyamNumber);
      if (!applicant) {
        return { success: false, error: 'Applicant not found.', status: 404 };
      }

      if (applicant.status !== 'Approved') {
        return { success: false, error: 'Credit line must be approved before requesting a payout.', status: 400 };
      }

      if (payoutAmount > applicant.availableLimit) {
        return { success: false, error: `Insufficient credit limit. Available: ₹${applicant.availableLimit}`, status: 400 };
      }

      // Decrement available limit, increment outstanding
      applicant.availableLimit -= payoutAmount;
      applicant.outstandingBalance += payoutAmount;
      tx.saveApplicant(applicant);

      // Create a pending transaction
      const transaction = tx.addTransaction({
        udyamNumber,
        type: 'Drawdown (Payout)',
        amount: payoutAmount,
        status: 'Pending',
        details: `Payout to Bank: ${applicant.bankName} (${applicant.bankAccount})`
      });

      return {
        success: true,
        applicant,
        transaction,
        status: 200
      };
    });

    if (!step1Result.success) {
      return new Response(JSON.stringify({ success: false, error: step1Result.error }), {
        status: step1Result.status,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const { applicant, transaction } = step1Result;

    // Step 2: Fire webhook outside the lock
    const payload = {
      transactionId: transaction.id,
      udyamNumber: applicant.udyamNumber,
      businessName: applicant.businessName,
      ownerPan: applicant.ownerPan,
      payoutAmount,
      currency: 'INR',
      beneficiaryBank: applicant.bankName,
      beneficiaryAccount: applicant.bankAccount,
      beneficiaryIFSC: applicant.bankIfsc,
      timestamp: transaction.timestamp
    };

    const startTime = Date.now();
    let responseStatus = 0;
    let responseBody = '';
    let responseHeaders = {};
    let errorMsg = null;
    let success = false;

    try {
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), 8000); // 8-second timeout

      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Fintech-Signature': 'sha256_mock_sig_' + Math.random().toString(36).substring(2, 10)
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      clearTimeout(id);

      responseStatus = res.status;
      success = res.ok;
      responseBody = await res.text();
      res.headers.forEach((val, key) => {
        responseHeaders[key] = val;
      });
    } catch (err) {
      errorMsg = err.name === 'AbortError' ? 'Webhook request timed out (8s)' : err.message;
      responseStatus = 500;
      responseBody = `Error: ${errorMsg}`;
    }
    const latencyMs = Date.now() - startTime;

    // Step 3: Write webhook log and either settle or refund inside another transaction
    const finalResult = await runTransaction(async (tx) => {
      // Re-fetch the applicant to ensure we modify the latest data
      const currentApplicant = tx.getApplicant(udyamNumber);
      
      // Add webhook log
      tx.addWebhookLog({
        webhookUrl,
        transactionId: transaction.id,
        requestHeaders: {
          'Content-Type': 'application/json',
          'X-Fintech-Signature': 'sha256_mock_sig_***'
        },
        requestPayload: payload,
        responseStatus,
        responseHeaders,
        responseBody,
        latencyMs,
        errorMessage: errorMsg
      });

      if (success) {
        tx.updateTransactionStatus(transaction.id, 'Settled');
        return { success: true, message: 'Payout webhook executed and settled successfully.', applicant: currentApplicant, status: 200 };
      } else {
        // Webhook failed - refund the credit line
        if (currentApplicant) {
          currentApplicant.availableLimit += payoutAmount;
          currentApplicant.outstandingBalance -= payoutAmount;
          tx.saveApplicant(currentApplicant);
        }
        tx.updateTransactionStatus(transaction.id, 'Failed');
        return {
          success: false,
          error: errorMsg || `Payout webhook failed with status ${responseStatus}. Credit limit refunded.`,
          applicant: currentApplicant,
          status: 400
        };
      }
    });

    return new Response(JSON.stringify({
      success: finalResult.success,
      message: finalResult.message,
      error: finalResult.error,
      applicant: finalResult.applicant
    }), {
      status: finalResult.status,
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    return new Response(JSON.stringify({ success: false, error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
