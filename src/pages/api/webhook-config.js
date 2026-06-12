import { updateWebhookConfig } from '../../data/db.js';

export const POST = async ({ request }) => {
  try {
    const data = await request.json();
    const { url } = data;

    await updateWebhookConfig(url || '');

    return new Response(JSON.stringify({ success: true, url }), {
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
