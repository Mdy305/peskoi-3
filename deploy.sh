#!/bin/bash

# PESKOI Deployment Script for Vercel
# This script sets all environment variables and deploys to production

echo "🚀 Starting PESKOI deployment to Vercel..."

# Set environment variables
echo "📝 Setting environment variables..."

echo "$ANTHROPIC_API_KEY" | vercel env add ANTHROPIC_API_KEY production
echo "$ELEVENLABS_API_KEY" | vercel env add ELEVENLABS_API_KEY production
echo "$ELEVENLABS_VOICE_ID" | vercel env add ELEVENLABS_VOICE_ID production
echo "$TWILIO_ACCOUNT_SID" | vercel env add TWILIO_ACCOUNT_SID production
echo "$TWILIO_AUTH_TOKEN" | vercel env add TWILIO_AUTH_TOKEN production
echo "(305) 419-1499" | vercel env add TWILIO_PHONE_NUMBER production
echo "$SQUARE_APP_ID" | vercel env add SQUARE_APP_ID production
echo "$SQUARE_CLIENT_SECRET" | vercel env add SQUARE_CLIENT_SECRET production
echo "$SQUARE_ACCESS_TOKEN" | vercel env add SQUARE_ACCESS_TOKEN production
echo "L4TDY7NYSTC4B" | vercel env add SQUARE_LOCATION_ID production
echo "https://peskoi.base44.app/api/functions/squareOAuthCallback" | vercel env add SQUARE_CALLBACK_URL production
echo "https://peskoi.base44.app/api/functions" | vercel env add BASE44_FUNCTION_URL production

echo "✅ Environment variables set!"

# Deploy to production
echo "🚀 Deploying to production..."
vercel --prod --yes

echo "✨ Deployment complete!"
