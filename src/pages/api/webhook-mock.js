export const POST = async ({ request }) => {
  try {
    const body = await request.json();
    return new Response(JSON.stringify({ success: true, message: 'Mock supplier webhook received.', receivedData: body }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    return new Response(JSON.stringify({ success: false, error: error.message }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
