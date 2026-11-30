export async function handler(event) {
  const targetUrl = event.queryStringParameters?.url;
  if (!targetUrl || !targetUrl.startsWith('https://www.boe.es/')) {
    return { statusCode: 400, body: JSON.stringify({ error: 'URL no permitida' }) };
  }
  try {
    const res = await fetch(targetUrl, {
      headers: { 'Accept': 'application/json, application/xml, text/xml;q=0.9, */*;q=0.8' }
    });
    const text = await res.text();
    return {
      statusCode: res.status,
      headers: {
        'Content-Type': res.headers.get('content-type') || 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*'
      },
      body: text
    };
  } catch (err) {
    return { statusCode: 502, body: JSON.stringify({ error: err.message }) };
  }
}
