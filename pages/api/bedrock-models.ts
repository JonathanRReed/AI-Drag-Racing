// pages/api/bedrock-models.ts
export const config = { runtime: 'edge' };

import { corsHeadersForRequest, redactCredentials } from '../../utils/requestSecurity';
import { staticModels } from '../../utils/staticModels';

// Edge-friendly static list of common Bedrock text models.
const STATIC_BEDROCK_MODELS: string[] = staticModels('bedrock');

export default async function handler(req: Request): Promise<Response> {
  const corsHeaders = corsHeadersForRequest(req);
  if (!corsHeaders) {
    return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' },
    });
  }

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' },
    });
  }

  // We previously validated/parsed AWS creds here; for Edge we return a static list.
  try {
    return new Response(JSON.stringify({ models: STATIC_BEDROCK_MODELS }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' },
    });
  } catch (e: unknown) {
    const safeError = redactCredentials(e) || 'Failed to list Bedrock models';
    return new Response(JSON.stringify({ error: safeError }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' },
    });
  }
}
