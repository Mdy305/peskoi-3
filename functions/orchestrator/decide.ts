/**
 * LOLA's Decision Engine
 * Performance mode: FAST decision-making with VIP detection, underbooking prevention, and escalation
 */

// PERFORMANCE MODE ENABLED
const PERFORMANCE_MODE = true;

export async function decide(params) {
  const { provider, action, service, customer, time, context = {}, stylistData = null } = params;

  // Block if missing critical data
  if (!service && action !== 'availability') {
    return {
      blocked: true,
      reason: 'missing_service',
      message: "Heyyy 💕 which service did you want? I need to know so I can find you the perfect time."
    };
  }

  if (!time && action !== 'availability') {
    return {
      blocked: true,
      reason: 'missing_time',
      message: "What time works for you? Morning, afternoon, or evening? I'll find something that vibes."
    };
  }

  // VIP Detection
  const isVIP = detectVIP(customer, context);
  
  // Prevent under-booking (suggest add-ons if appropriate)
  const suggestedAddOns = suggestAddOns(service, customer, context);

  // Check for complaint patterns
  const isComplaint = detectComplaint(context);
  if (isComplaint) {
    return {
      blocked: true,
      reason: 'escalate_complaint',
      message: "I totally get it — let me get someone on this for you right away. One sec.",
      escalate: true
    };
  }

  // Edge case detection (unusual requests)
  const isEdgeCase = detectEdgeCase(action, service, time, context);
  if (isEdgeCase.detected) {
    return {
      blocked: true,
      reason: 'edge_case',
      message: "Okay so that's kinda specific — let me loop in someone who can make it happen perfectly. Hold tight.",
      escalate: true,
      edgeCaseType: isEdgeCase.type
    };
  }

  // Check for stylist availability and prevent underbooking
  const underbookingCheck = checkUnderbooking(stylistData, time, context);
  if (underbookingCheck.issue) {
    return {
      blocked: true,
      reason: 'underbooking_risk',
      message: `Hey babe 💁‍♀️ ${underbookingCheck.message}`,
      suggestion: underbookingCheck.suggestion
    };
  }

  // Build decision
  return {
    blocked: false,
    service: normalizeService(service),
    customer: normalizeCustomer(customer, isVIP),
    time: normalizeTime(time),
    suggestedAddOns: isVIP || context.highValue ? suggestedAddOns : [],
    priority: isVIP ? 'high' : 'standard',
    response: generateResponse(action, isVIP, stylistData),
    stylistInfo: stylistData ? {
      name: stylistData.name,
      specialty: stylistData.specialty,
      available: underbookingCheck.available
    } : null,
    metadata: {
      isVIP,
      provider,
      performanceMode: PERFORMANCE_MODE,
      decidedAt: new Date().toISOString()
    }
  };
}

function detectVIP(customer, context) {
  if (!customer) return false;
  
  // VIP indicators
  const indicators = [
    context.totalVisits > 10,
    context.totalSpent > 5000,
    context.lastVisit && daysSince(context.lastVisit) < 30,
    customer.tags?.includes('vip'),
    customer.tags?.includes('high_value')
  ];

  return indicators.filter(Boolean).length >= 2;
}

function suggestAddOns(service, customer, context) {
  if (!service) return [];

  const addOns = [];

  // High-margin add-ons based on service
  if (service.name?.toLowerCase().includes('color')) {
    addOns.push({
      name: 'Conditioning Treatment',
      duration: 15,
      price: 45,
      reason: 'Protect your color investment'
    });
  }

  if (service.name?.toLowerCase().includes('cut')) {
    addOns.push({
      name: 'Scalp Massage',
      duration: 10,
      price: 25,
      reason: 'Total relaxation upgrade'
    });
  }

  // Only suggest if customer history shows they like add-ons
  if (context.acceptsAddOns === false) {
    return [];
  }

  return addOns;
}

function detectComplaint(context) {
  if (!context.recentMessages) return false;

  const complaintKeywords = [
    'disappointed',
    'unhappy',
    'frustrated',
    'terrible',
    'awful',
    'worst',
    'never again',
    'mistake',
    'wrong',
    'issue',
    'problem'
  ];

  const recentText = context.recentMessages.join(' ').toLowerCase();
  return complaintKeywords.some(keyword => recentText.includes(keyword));
}

function detectEdgeCase(action, service, time, context) {
  // Same-day emergency requests
  if (time && isToday(time) && context.urgent) {
    return {
      detected: true,
      type: 'same_day_urgent'
    };
  }

  // Group bookings (3+ people)
  if (context.partySize && context.partySize >= 3) {
    return {
      detected: true,
      type: 'group_booking'
    };
  }

  // After-hours requests
  if (time && isAfterHours(time)) {
    return {
      detected: true,
      type: 'after_hours'
    };
  }

  // Special requests (accessibility, specific stylist locked)
  if (context.specialRequests) {
    return {
      detected: true,
      type: 'special_request'
    };
  }

  return { detected: false };
}

function normalizeService(service) {
  if (!service) return null;
  return {
    id: service.id || service.serviceId,
    name: service.name,
    duration: service.duration || service.durationMinutes,
    price: service.price
  };
}

function normalizeCustomer(customer, isVIP) {
  if (!customer) return null;
  return {
    id: customer.id || customer.customerId,
    name: customer.name || `${customer.firstName} ${customer.lastName}`.trim(),
    email: customer.email,
    phone: customer.phone,
    isVIP
  };
}

function normalizeTime(time) {
  if (!time) return null;
  // Ensure ISO format
  return new Date(time).toISOString();
}

function checkUnderbooking(stylistData, time, context) {
  if (!stylistData) {
    return { issue: false, available: true };
  }

  // Check if stylist has too many gaps in their schedule
  if (context.stylistScheduleGaps > 3) {
    return {
      issue: true,
      available: false,
      message: "that time would leave some awkward gaps. Can I suggest a time that flows better?",
      suggestion: context.betterTimes || []
    };
  }

  // Check if stylist is already overbooked
  if (context.stylistBookingCount >= stylistData.maxDailyBookings) {
    return {
      issue: true,
      available: false,
      message: `${stylistData.name} is fully booked that day! Want me to find another amazing stylist or different day?`,
      suggestion: context.alternativeStylists || []
    };
  }

  return { issue: false, available: true };
}

function generateResponse(action, isVIP, stylistData) {
  const vipPrefix = isVIP ? "Perfect! " : "";
  const stylistNote = stylistData ? ` ${stylistData.name} is gonna take amazing care of you.` : "";
  
  const responses = {
    availability: `${vipPrefix}Let me see what we have available...`,
    create: `${vipPrefix}Okay I got you — locking that in now.${stylistNote}`,
    modify: `${vipPrefix}No problem, updating that for you.`,
    cancel: `${vipPrefix}All set, I cancelled that. Hope to see you soon though!`
  };

  return responses[action] || "On it!";
}

// Utility functions
function daysSince(date) {
  const then = new Date(date);
  const now = new Date();
  return Math.floor((now - then) / (1000 * 60 * 60 * 24));
}

function isToday(time) {
  const date = new Date(time);
  const today = new Date();
  return date.toDateString() === today.toDateString();
}

function isAfterHours(time) {
  const hour = new Date(time).getHours();
  return hour < 8 || hour > 20;
}