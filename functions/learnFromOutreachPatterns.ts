import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get all outreach with responses
    const successfulOutreach = await base44.asServiceRole.entities.OutreachAttempt.filter({
      response_status: ['responded', 'booked']
    });

    const failedOutreach = await base44.asServiceRole.entities.OutreachAttempt.filter({
      response_status: ['ignored', 'declined']
    });

    // Analyze patterns
    const successPatterns = {};
    const failurePatterns = {};

    successfulOutreach.forEach(o => {
      const sendDate = new Date(o.created_date);
      const hour = sendDate.getHours();
      const day = sendDate.getDay();
      const key = `${day}_${hour}`;

      if (!successPatterns[key]) {
        successPatterns[key] = { count: 0, day, hour };
      }
      successPatterns[key].count++;
    });

    failedOutreach.forEach(o => {
      const sendDate = new Date(o.created_date);
      const hour = sendDate.getHours();
      const day = sendDate.getDay();
      const key = `${day}_${hour}`;

      if (!failurePatterns[key]) {
        failurePatterns[key] = { count: 0, day, hour };
      }
      failurePatterns[key].count++;
    });

    // Calculate success rates by time slot
    const timeSlotAnalysis = {};
    
    Object.keys(successPatterns).forEach(key => {
      const success = successPatterns[key].count;
      const failure = failurePatterns[key]?.count || 0;
      const total = success + failure;
      
      timeSlotAnalysis[key] = {
        day: successPatterns[key].day,
        hour: successPatterns[key].hour,
        success_count: success,
        failure_count: failure,
        success_rate: (success / total * 100).toFixed(1),
        total_attempts: total
      };
    });

    // Find best performing time slots
    const sortedSlots = Object.values(timeSlotAnalysis)
      .filter(slot => slot.total_attempts >= 3) // Minimum sample size
      .sort((a, b) => parseFloat(b.success_rate) - parseFloat(a.success_rate))
      .slice(0, 10);

    // Find worst performing time slots
    const worstSlots = Object.values(timeSlotAnalysis)
      .filter(slot => slot.total_attempts >= 3)
      .sort((a, b) => parseFloat(a.success_rate) - parseFloat(b.success_rate))
      .slice(0, 5);

    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    return Response.json({
      success: true,
      insights: {
        total_successful: successfulOutreach.length,
        total_failed: failedOutreach.length,
        overall_success_rate: (
          successfulOutreach.length / 
          Math.max(successfulOutreach.length + failedOutreach.length, 1) * 100
        ).toFixed(1) + '%',
        best_time_slots: sortedSlots.map(s => ({
          time: `${dayNames[s.day]} ${s.hour}:00`,
          success_rate: s.success_rate + '%',
          sample_size: s.total_attempts
        })),
        avoid_time_slots: worstSlots.map(s => ({
          time: `${dayNames[s.day]} ${s.hour}:00`,
          success_rate: s.success_rate + '%',
          sample_size: s.total_attempts
        }))
      }
    });

  } catch (error) {
    console.error('Learn from outreach patterns error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});