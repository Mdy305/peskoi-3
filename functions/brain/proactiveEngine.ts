import { ConversationState } from './conversationState.ts';

export interface ProactiveSuggestion {
  type: 'action' | 'information' | 'reminder';
  priority: 'high' | 'medium' | 'low';
  message: string;
  action?: {
    label: string;
    page?: string;
    execute?: string;
  };
  reasoning: string;
}

export async function generateProactiveSuggestions(
  tenantContext: any,
  squareContext: any,
  conversationState: ConversationState,
  base44: any
): Promise<ProactiveSuggestion[]> {
  
  const suggestions: ProactiveSuggestion[] = [];
  
  // 1. Unread messages priority
  const unreadMessages = await base44.entities.ConversationMessage.filter(
    { direction: 'inbound', read: false },
    '-sent_at',
    10
  );
  
  if (unreadMessages.length >= 3) {
    suggestions.push({
      type: 'action',
      priority: 'high',
      message: `${unreadMessages.length} unread messages. Want me to open inbox?`,
      action: {
        label: 'Open Inbox',
        page: 'Inbox'
      },
      reasoning: 'Multiple unread messages require attention'
    });
  }
  
  // 2. Upcoming appointments without confirmation
  const upcomingAppointments = squareContext.bookings.filter((b: any) => {
    const startTime = new Date(b.startAt);
    const now = new Date();
    const hoursUntil = (startTime.getTime() - now.getTime()) / (1000 * 60 * 60);
    return hoursUntil > 0 && hoursUntil <= 24 && b.status !== 'CANCELLED';
  });
  
  if (upcomingAppointments.length > 0) {
    suggestions.push({
      type: 'information',
      priority: 'medium',
      message: `${upcomingAppointments.length} appointment${upcomingAppointments.length > 1 ? 's' : ''} in the next 24 hours.`,
      action: {
        label: 'View Calendar',
        page: 'Calendar'
      },
      reasoning: 'Upcoming appointments soon'
    });
  }
  
  // 3. Low inventory items
  const lowInventory = await base44.entities.InventoryInsight.filter(
    { status: 'low' },
    '-analysis_date',
    5
  );
  
  if (lowInventory.length >= 2) {
    suggestions.push({
      type: 'reminder',
      priority: 'low',
      message: `${lowInventory.length} products running low. Review reorder list?`,
      action: {
        label: 'View Inventory',
        page: 'Products'
      },
      reasoning: 'Inventory needs attention'
    });
  }
  
  // 4. Booking availability opportunities
  if (squareContext.bookings.length === 0 && conversationState.lastIntent !== 'booking') {
    const hasAvailableTeam = squareContext.team.filter((t: any) => t.status === 'ACTIVE').length > 0;
    const hasServices = squareContext.services.filter((s: any) => !s.isDeleted).length > 0;
    
    if (hasAvailableTeam && hasServices) {
      suggestions.push({
        type: 'action',
        priority: 'low',
        message: 'No bookings scheduled. Want me to check next available slots?',
        action: {
          label: 'Check Availability',
          page: 'Book'
        },
        reasoning: 'Empty schedule with available resources'
      });
    }
  }
  
  // 5. Recent negative feedback
  const recentReviews = await base44.entities.ReputationEvent.filter(
    { sentiment: 'negative' },
    '-created_date',
    3
  );
  
  if (recentReviews.length > 0) {
    const latestReview = recentReviews[0];
    const reviewAge = Date.now() - new Date(latestReview.created_date).getTime();
    const hoursOld = reviewAge / (1000 * 60 * 60);
    
    if (hoursOld <= 24) {
      suggestions.push({
        type: 'reminder',
        priority: 'high',
        message: 'Recent negative review detected. Want to review response strategy?',
        action: {
          label: 'View Reviews',
          page: 'ReputationManager'
        },
        reasoning: 'Recent negative feedback requires response'
      });
    }
  }
  
  // 6. Conversation context-based suggestions
  if (conversationState.lastIntent === 'booking' && conversationState.slots.service) {
    suggestions.push({
      type: 'action',
      priority: 'high',
      message: 'Ready to find available times for that service?',
      action: {
        label: 'Find Times',
        execute: 'findAvailability'
      },
      reasoning: 'User initiated booking with service selected'
    });
  }
  
  // 7. Missed calls
  const recentCalls = await base44.entities.CallLog.filter(
    { status: 'missad' },
    '-created_date',
    5
  );
  
  if (recentCalls.length > 0) {
    suggestions.push({
      type: 'action',
      priority: 'high',
      message: `${recentCalls.length} missed call${recentCalls.length > 1 ? 's' : ''}. Want to review?`,
      action: {
        label: 'View Calls',
        page: 'CallCenter'
      },
      reasoning: 'Missed calls need follow-up'
    });
  }
  
  // Sort by priority
  return suggestions.sort((a, b) => {
    const priorityOrder = { high: 3, medium: 2, low: 1 };
    return priorityOrder[b.priority] - priorityOrder[a.priority];
  });
}

export function selectBestSuggestion(
  suggestions: ProactiveSuggestion[],
  conversationState: ConversationState
): ProactiveSuggestion | null {
  
  if (suggestions.length === 0) return null;
  
  // Don't suggest if user just gave explicit command
  const recentMessages = conversationState.history.slice(-2);
  const userJustCommanded = recentMessages.some(m => 
    m.role === 'user' && 
    (m.intent === 'booking' || m.intent === 'status' || m.intent === 'diagnostics')
  );
  
  if (userJustCommanded) return null;
  
  // Return highest priority suggestion
  return suggestions[0];
}