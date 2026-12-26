export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return res.status(200).json({ configured: false, reply: '' });
  }

  const { prompt, context } = req.body || {};
  if (!prompt || typeof prompt !== 'string') {
    return res.status(400).json({ error: 'Missing prompt' });
  }

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-3-5-haiku-latest',
        max_tokens: 350,
        system: 'You are the Mahalaxmi Enterprise ERP assistant. Reply concisely and clearly in the user language (English/Hindi/Hinglish/Gujarati) using only the provided ERP context.',
        messages: [
          {
            role: 'user',
            content: context ? `ERP Context: ${JSON.stringify(context)}\n\nQuestion: ${prompt}` : prompt,
          },
        ],
      }),
    });
    const data = await response.json();
    const reply = data?.content?.[0]?.text || '';
    return res.status(200).json({ configured: true, reply });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'AI request failed' });
  }
}
