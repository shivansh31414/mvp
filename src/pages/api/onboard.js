import { runTransaction } from '../../data/db.js';

export const POST = async ({ request }) => {
  try {
    const data = await request.json();
    const { udyamNumber = '', businessName = '', ownerPan = '', mobile = '', bankName = '', bankAccount = '', bankIfsc = '' } = data;

    const udyamUpper = udyamNumber.trim().toUpperCase();
    const panUpper = ownerPan.trim().toUpperCase();
    const ifscUpper = bankIfsc.trim().toUpperCase();
    const mobileTrim = mobile.trim();

    if (!udyamUpper || !businessName.trim() || !panUpper || !mobileTrim || !bankName.trim() || !bankAccount.trim() || !ifscUpper) {
      return new Response(JSON.stringify({ success: false, error: 'All onboarding fields are required.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Simple Udyam validation (UDYAM-XX-00-0000000)
    const udyamRegex = /^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/;
    if (!udyamRegex.test(udyamUpper)) {
      return new Response(JSON.stringify({ success: false, error: 'Invalid Udyam Registration Number format. (E.g., UDYAM-MH-12-0012345)' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Standard PAN validation
    const panRegex = /^[A-Z]{5}\d{4}[A-Z]$/;
    if (!panRegex.test(panUpper)) {
      return new Response(JSON.stringify({ success: false, error: 'Invalid PAN format. (E.g., ABCDE1234F)' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const result = await runTransaction(async (tx) => {
      const existing = tx.getApplicant(udyamUpper);
      if (existing && existing.status === 'Approved') {
        return { success: false, error: 'This business has already been approved for a credit line.', status: 400 };
      }

      const applicant = {
        udyamNumber: udyamUpper,
        businessName: businessName.trim(),
        ownerPan: panUpper,
        mobile: mobileTrim,
        bankName: bankName.trim(),
        bankAccount: bankAccount.trim(),
        bankIfsc: ifscUpper,
        status: 'Pending Verification',
        creditLimit: 0,
        availableLimit: 0,
        outstandingBalance: 0,
        appliedAt: new Date().toISOString()
      };

      tx.saveApplicant(applicant);
      return { success: true, applicant, status: 200 };
    });

    return new Response(JSON.stringify({ success: result.success, error: result.error, applicant: result.applicant }), {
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
