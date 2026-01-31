import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    // Authenticate user
    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { query } = await req.json();

    if (!query || typeof query !== 'string') {
      return Response.json({ error: 'Query is required' }, { status: 400 });
    }

    // Fetch all service records and knowledge base entries
    const [serviceRecords, knowledgeBase] = await Promise.all([
      base44.entities.ServiceRecord.list(),
      base44.entities.KnowledgeBase.list(),
    ]);

    // Use AI to perform semantic search
    const searchPrompt = `You are a semantic search engine for a hair salon. Analyze the following query and return the most relevant service records and knowledge base entries.

Query: "${query}"

Service Records:
${serviceRecords.map((record, idx) => `
[SERVICE-${idx}]
Client: ${record.client_name}
Date: ${record.service_date}
Services: ${record.services_provided?.join(', ') || 'N/A'}
Stylist: ${record.stylist || 'N/A'}
Products: ${record.products_used?.join(', ') || 'N/A'}
Notes: ${record.notes.substring(0, 400)}...
Preferences: ${record.client_preferences || 'None noted'}
`).join('\n')}

Knowledge Base:
${knowledgeBase.map((item, idx) => `
[KNOWLEDGE-${idx}]
Title: ${item.title}
Category: ${item.category}
Brand: ${item.product_brand || 'N/A'}
Tags: ${item.tags?.join(', ') || 'N/A'}
Content: ${item.content.substring(0, 400)}...
Instructions: ${item.instructions?.substring(0, 200) || 'N/A'}...
`).join('\n')}

Instructions:
1. Analyze the query semantically (understand intent beyond keywords)
2. Examples: 
   - "brassy blonde" should match color correction techniques AND client records with blonde services
   - "Sarah" should match service records for clients named Sarah
   - "curly hair balayage" should match both service records AND technique knowledge
3. Find the most relevant results (up to 5 of each type)
4. For each result, provide:
   - The index (e.g., SERVICE-0 or KNOWLEDGE-3)
   - A relevance score (0-1)
   - A brief excerpt (1-2 sentences) showing why it's relevant
5. Provide a helpful summary (2-3 sentences) answering the query

Return JSON in this exact format (no markdown, just raw JSON):
{
  "summary": "Brief answer addressing the query...",
  "service_indices": [
    {"index": 0, "relevance_score": 0.95, "excerpt": "Relevant text excerpt..."},
    {"index": 2, "relevance_score": 0.82, "excerpt": "Another excerpt..."}
  ],
  "knowledge_indices": [
    {"index": 1, "relevance_score": 0.88, "excerpt": "Knowledge excerpt..."}
  ]
}`;

    const aiResponse = await base44.integrations.Core.InvokeLLM({
      prompt: searchPrompt,
      response_json_schema: {
        type: "object",
        properties: {
          summary: { type: "string" },
          service_indices: {
            type: "array",
            items: {
              type: "object",
              properties: {
                index: { type: "number" },
                relevance_score: { type: "number" },
                excerpt: { type: "string" }
              }
            }
          },
          knowledge_indices: {
            type: "array",
            items: {
              type: "object",
              properties: {
                index: { type: "number" },
                relevance_score: { type: "number" },
                excerpt: { type: "string" }
              }
            }
          }
        }
      }
    });

    // Map indices back to actual records
    const relevantServices = aiResponse.service_indices?.map(result => ({
      ...serviceRecords[result.index],
      relevance_score: result.relevance_score,
      excerpt: result.excerpt
    })) || [];

    const relevantKnowledge = aiResponse.knowledge_indices?.map(result => ({
      ...knowledgeBase[result.index],
      relevance_score: result.relevance_score,
      excerpt: result.excerpt
    })) || [];

    return Response.json({
      summary: aiResponse.summary,
      services: relevantServices,
      knowledge: relevantKnowledge
    });

  } catch (error) {
    console.error('Search error:', error);
    return Response.json(
      { error: error.message || 'An error occurred during search' },
      { status: 500 }
    );
  }
});