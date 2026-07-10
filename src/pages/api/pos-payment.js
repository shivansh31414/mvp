import { runTransaction } from '../../data/db.js';

export const POST = async ({ request }) => {
  try {
    const data = await request.json();
    const { udyamNumber, amount } = data;

    if (!udyamNumber || !amount || isNaN(amount) || amount <= 0) {
      return new Response(JSON.stringify({ success: false, error: 'Valid Udyam number and positive payment amount are required.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const totalAmount = parseFloat(amount);

    const result = await runTransaction(async (tx) => {
      const applicant = tx.getApplicant(udyamNumber);
      if (!applicant) {
        return { success: false, error: 'Applicant not found.', status: 404 };
      }

      if (applicant.status !== 'Approved') {
        return { success: false, error: 'Credit line must be approved before simulating POS payments.', status: 400 };
      }

      // Calculate initial splits
      const repaySplit = totalAmount * 0.10;
      const settleSplit = totalAmount * 0.90;

      // Capped repayment based on outstanding balance
      let repayAmount = repaySplit;
      let excess = 0;

      if (repayAmount > applicant.outstandingBalance) {
        repayAmount = applicant.outstandingBalance;
        excess = repaySplit - repayAmount;
      }

      const settleAmount = settleSplit + excess;

      // Adjust credit line balances if there's any repayment
      if (repayAmount > 0) {
        applicant.availableLimit += repayAmount;
        applicant.outstandingBalance -= repayAmount;
        tx.saveApplicant(applicant);

        // Record the repayment transaction
        tx.addTransaction({
          udyamNumber,
          type: 'Repayment (POS Auto-Split)',
          amount: repayAmount,
          status: 'Settled',
          details: `Auto-split repayment from POS payment of ₹${totalAmount.toFixed(2)}`
        });
      }

      // Record the settlement ledger entry
      const settlement = tx.addSettlement({
        udyamNumber,
        amount: settleAmount,
        status: 'Settled',
        details: `POS retail transaction settlement (90/10 split)`
      });

      return {
        success: true,
        totalAmount,
        repayAmount,
        settleAmount,
        settlement,
        applicant,
        status: 200
      };
    });

    return new Response(JSON.stringify({
      success: result.success,
      error: result.error,
      totalAmount: result.totalAmount,
      repayAmount: result.repayAmount,
      settleAmount: result.settleAmount,
      settlement: result.settlement,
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
