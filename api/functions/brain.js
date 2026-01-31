export default async function handler(req, res) {
    // Proxy to Base44 brain function
    const BASE44_URL = process.env.BASE44_FUNCTION_URL || 'https://peskoi.base44.app/api/functions';

    try {
        const response = await fetch(`${BASE44_URL}/brain`, {
            method: req.method,
            headers: {
                'Content-Type': 'application/json',
                'Cookie': req.headers.cookie || '',
                ...req.headers
            },
            body: req.method !== 'GET' ? JSON.stringify(req.body) : undefined
        });

        // Forward all headers from Base44
        const headers = {};
        response.headers.forEach((value, key) => {
            headers[key] = value;
        });

        // Set CORS headers
        headers['Access-Control-Allow-Origin'] = '*';
        headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
        headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';

        Object.entries(headers).forEach(([key, value]) => {
            res.setHeader(key, value);
        });

        res.status(response.status);

        // Stream response if it's a stream
        if (response.headers.get('content-type')?.includes('text/event-stream')) {
            const reader = response.body.getReader();
            const decoder = new TextDecoder();

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                res.write(decoder.decode(value));
            }
            res.end();
        } else {
            const data = await response.text();
            res.send(data);
        }
    } catch (error) {
        console.error('Brain proxy error:', error);
        res.status(500).json({
            error: 'Brain connection failed',
            message: error.message,
            details: 'Unable to reach Base44 backend'
        });
    }
}
