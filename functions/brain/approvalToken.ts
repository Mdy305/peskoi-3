import crypto from "crypto";

export interface ApprovalProposal {
  action: string;
  parameters: Record<string, any>;
  tenantId: string;
  userId: string;
  timestamp: string;
  expiresAt: string;
  reasoning: string;
}

export interface SignedApprovalToken {
  proposal: ApprovalProposal;
  token: string;
}

const SECRET_KEY = Deno.env.get('APPROVAL_TOKEN_SECRET') || 'peskoi-approval-secret-change-in-production';
const TOKEN_VALIDITY_MS = 5 * 60 * 1000; // 5 minutes

export function createApprovalToken(
  action: string,
  parameters: Record<string, any>,
  tenantId: string,
  userId: string,
  reasoning: string
): SignedApprovalToken {
  
  const timestamp = new Date().toISOString();
  const expiresAt = new Date(Date.now() + TOKEN_VALIDITY_MS).toISOString();
  
  const proposal: ApprovalProposal = {
    action,
    parameters,
    tenantId,
    userId,
    timestamp,
    expiresAt,
    reasoning
  };
  
  const payload = JSON.stringify(proposal);
  const hmac = crypto.createHmac('sha256', SECRET_KEY);
  hmac.update(payload);
  const signature = hmac.digest('base64');
  
  const token = Buffer.from(JSON.stringify({
    payload,
    signature
  })).toString('base64');
  
  return {
    proposal,
    token
  };
}

export function verifyApprovalToken(
  token: string,
  expectedTenantId: string,
  expectedUserId: string
): { valid: boolean; proposal?: ApprovalProposal; error?: string } {
  
  try {
    // Decode token
    const decoded = JSON.parse(Buffer.from(token, 'base64').toString('utf-8'));
    const { payload, signature } = decoded;
    
    // Verify signature
    const hmac = crypto.createHmac('sha256', SECRET_KEY);
    hmac.update(payload);
    const expectedSignature = hmac.digest('base64');
    
    if (signature !== expectedSignature) {
      return { valid: false, error: 'Invalid signature' };
    }
    
    // Parse proposal
    const proposal: ApprovalProposal = JSON.parse(payload);
    
    // Verify not expired
    if (new Date(proposal.expiresAt) < new Date()) {
      return { valid: false, error: 'Token expired' };
    }
    
    // Verify tenant and user match
    if (proposal.tenantId !== expectedTenantId) {
      return { valid: false, error: 'Tenant mismatch' };
    }
    
    if (proposal.userId !== expectedUserId) {
      return { valid: false, error: 'User mismatch' };
    }
    
    return { valid: true, proposal };
    
  } catch (error) {
    return { valid: false, error: 'Invalid token format' };
  }
}

export function isWriteAction(action: string): boolean {
  const writeActions = [
    'bookAppointment',
    'cancelBooking',
    'updateBooking',
    'sendMessage',
    'sendEmail',
    'createCustomer',
    'updateCustomer',
    'executeCampaign',
    'sendReviewRequest'
  ];
  
  return writeActions.includes(action);
}