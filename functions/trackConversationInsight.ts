import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const { 
      question,
      question_category,
      services_mentioned,
      location_keywords,
      outcome,
      conversion_time_seconds,
      client_phone,
      voice_or_text,
      booking_id
    } = await req.json();

    if (!question || !question_category) {
      return Response.json({ error: 'Question and category are required' }, { status: 400 });
    }

    // Create insight record
    const insight = await base44.asServiceRole.entities.ConversationInsight.create({
      question,
      question_category,
      services_mentioned: services_mentioned || [],
      location_keywords: location_keywords || [],
      outcome: outcome || "information_only",
      conversion_time_seconds: conversion_time_seconds || null,
      client_phone: client_phone || null,
      voice_or_text: voice_or_text || "voice",
      booking_id: booking_id || null
    });

    return Response.json({ 
      success: true, 
      insight_id: insight.id 
    });

  } catch (error) {
    console.error('Track insight error:', error);
    return Response.json(
      { error: error.message || 'Failed to track insight' },
      { status: 500 }
    );
  }
});