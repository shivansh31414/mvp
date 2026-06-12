import { saveApplicant, getApplicant, addTransaction, addWebhookLog, getWebhookConfig, updateTransactionStatus } from '../../data/db.js';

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

    const applicant = await getApplicant(udyamNumber);
    if (!applicant) {
      return new Response(JSON.stringify({ success: false, error: 'Applicant not found.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (applicant.status !== 'Approved') {
      return new Response(JSON.stringify({ success: false, error: 'Credit line must be approved before requesting a payout.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const payoutAmount = parseFloat(amount);
    if (payoutAmount > applicant.availableLimit) {
      return new Response(JSON.stringify({ success: false, error: `Insufficient credit limit. Available: ₹${applicant.availableLimit}` }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Check webhook configuration
    const config = await getWebhookConfig();
    const webhookUrl = config.url;
    if (!webhookUrl) {
      return new Response(JSON.stringify({ success: false, error: 'Please configure a target Webhook URL in the Operator Settings tab first.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Decrement available limit, increment outstanding
    applicant.availableLimit -= payoutAmount;
    applicant.outstandingBalance += payoutAmount;
    await saveApplicant(applicant);

    // Create a pending transaction
    const transaction = await addTransaction({
      udyamNumber,
      type: 'Drawdown (Payout)',
      amount: payoutAmount,
      status: 'Pending',
      details: `Payout to Bank: ${applicant.bankName} (${applicant.bankAccount})`
    });

    // Fire the webhook server-side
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
    const endTime = Date.now();
    const latencyMs = endTime - startTime;

    // Log the webhook delivery attempt
    await addWebhookLog({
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
      // Settle transaction
      await updateTransactionStatus(transaction.id, 'Settled');
      return new Response(JSON.stringify({ success: true, message: 'Payout webhook executed and settled successfully.', applicant }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    } else {
      // Webhook failed - refund the credit line
      applicant.availableLimit += payoutAmount;
      applicant.outstandingBalance -= payoutAmount;
      await saveApplicant(applicant);

      // Update transaction status to Failed
      await updateTransactionStatus(transaction.id, 'Failed');
      return new Response(JSON.stringify({
        success: false,
        error: errorMsg || `Payout webhook failed with status ${responseStatus}. Credit limit refunded.`,
        applicant
      }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  } catch (error) {
    return new Response(JSON.stringify({ success: false, error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
