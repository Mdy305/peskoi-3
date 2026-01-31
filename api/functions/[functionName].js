export default async function handler(req, res) {
    const { functionName } = req.query;
    const BASE44_URL = process.env.BASE44_FUNCTION_URL || 'https://peskoi.base44.app/api/functions';

    try {
        const response = await fetch(`${BASE44_URL}/${functionName}`, {
            method: req.method,
            headers: {
                'Content-Type': 'application/json',
                'Cookie': req.headers.cookie || '',
            },
            body: req.method !== 'GET' ? JSON.stringify(req.body) : undefined
        });

        const data = await response.json();
        res.status(response.status).json(data);
    } catch (error) {
        console.error(`Proxy error for ${functionName}:`, error);
        res.status(500).json({
            error: 'Function call failed',
            function: functionName,
            message: error.message
        });
    }
}
