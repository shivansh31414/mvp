import { saveApplicant, getApplicant } from '../../data/db.js';

export const POST = async ({ request }) => {
  try {
    const data = await request.json();
    const { udyamNumber, status, rejectReason } = data;

    if (!udyamNumber || !status) {
      return new Response(JSON.stringify({ success: false, error: 'Udyam number and status are required.' }), {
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

    if (status === 'Approved') {
      applicant.status = 'Approved';
      applicant.creditLimit = 15000;
      applicant.availableLimit = 15000;
      applicant.outstandingBalance = 0;
      applicant.approvedAt = new Date().toISOString();
      delete applicant.rejectReason;
    } else if (status === 'Rejected') {
      applicant.status = 'Rejected';
      applicant.rejectReason = rejectReason || 'Manual verification failed';
      applicant.creditLimit = 0;
      applicant.availableLimit = 0;
      applicant.outstandingBalance = 0;
      applicant.rejectedAt = new Date().toISOString();
    } else {
      return new Response(JSON.stringify({ success: false, error: 'Invalid verification status.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    await saveApplicant(applicant);

    return new Response(JSON.stringify({ success: true, applicant }), {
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
