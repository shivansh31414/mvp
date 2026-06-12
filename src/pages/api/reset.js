import { resetDB } from '../../data/db.js';

export const POST = async () => {
  try {
    await resetDB();
    return new Response(JSON.stringify({ success: true, message: 'Database reset successfully.' }), {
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
