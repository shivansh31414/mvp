import { saveApplicant, getApplicant, addTransaction } from '../../data/db.js';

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

    const applicant = await getApplicant(udyamNumber);
    if (!applicant) {
      return new Response(JSON.stringify({ success: false, error: 'Applicant not found.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (applicant.status !== 'Approved') {
      return new Response(JSON.stringify({ success: false, error: 'Credit line must be approved before making a repayment.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const repayAmount = parseFloat(amount);
    if (repayAmount > applicant.outstandingBalance) {
      return new Response(JSON.stringify({ success: false, error: `Repayment amount exceeds outstanding balance. Outstanding: ₹${applicant.outstandingBalance}` }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Adjust balances
    applicant.availableLimit += repayAmount;
    applicant.outstandingBalance -= repayAmount;
    await saveApplicant(applicant);

    // Create a settled repayment transaction
    await addTransaction({
      udyamNumber,
      type: 'Repayment',
      amount: repayAmount,
      status: 'Settled',
      details: `Repayment via simulated Netbanking/UPI`
    });

    return new Response(JSON.stringify({ success: true, message: 'Repayment recorded successfully.', applicant }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    return new Response(JSON.stringify({ success: false, error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
