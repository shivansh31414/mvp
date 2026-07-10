import { runTransaction } from '../../data/db.js';

export const POST = async ({ request }) => {
  try {
    const data = await request.json();
    const { udyamNumber, amount } = data;

    if (!udyamNumber || !amount || isNaN(amount) || amount <= 0) {
      return new Response(JSON.stringify({ success: false, error: 'Valid Udyam number and positive repayment amount are required.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const repayAmount = parseFloat(amount);

    const result = await runTransaction(async (tx) => {
      const applicant = tx.getApplicant(udyamNumber);
      if (!applicant) {
        return { success: false, error: 'Applicant not found.', status: 404 };
      }

      if (applicant.status !== 'Approved') {
        return { success: false, error: 'Credit line must be approved before making a repayment.', status: 400 };
      }

      if (repayAmount > applicant.outstandingBalance) {
        return { success: false, error: `Repayment amount exceeds outstanding balance. Outstanding: ₹${applicant.outstandingBalance}`, status: 400 };
      }

      // Adjust balances
      applicant.availableLimit += repayAmount;
      applicant.outstandingBalance -= repayAmount;
      tx.saveApplicant(applicant);

      // Create a settled repayment transaction
      tx.addTransaction({
        udyamNumber,
        type: 'Repayment',
        amount: repayAmount,
        status: 'Settled',
        details: `Repayment via simulated Netbanking/UPI`
      });

      return { success: true, applicant, status: 200 };
    });

    return new Response(JSON.stringify({
      success: result.success,
      error: result.error,
      message: result.success ? 'Repayment recorded successfully.' : undefined,
      applicant: result.applicant
    }), {
      status: result.status,
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    return new Response(JSON.stringify({ success: false, error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
