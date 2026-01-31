# Deployment Guide - PESKOI to Vercel

## Prerequisites
- Vercel CLI installed: `npm i -g vercel`
- Vercel account created

## Step 1: Install Vercel CLI (if not already)
```bash
npm i -g vercel
```

## Step 2: Login to Vercel
```bash
vercel login
```

## Step 3: Link Project
```bash
cd /Users/jeromet/Downloads/peskoi
vercel link
```

## Step 4: Set Environment Variables

Run these commands to securely set your environment variables in Vercel:

```bash
# Anthropic
vercel env add ANTHROPIC_API_KEY
# When prompted, paste: YOUR_ANTHROPIC_API_KEY

# ElevenLabs
vercel env add ELEVENLABS_API_KEY
# When prompted, paste: YOUR_ELEVENLABS_API_KEY

vercel env add ELEVENLABS_VOICE_ID
# When prompted, paste: YOUR_ELEVENLABS_VOICE_ID

# Twilio
vercel env add TWILIO_ACCOUNT_SID
# When prompted, paste: YOUR_TWILIO_ACCOUNT_SID

vercel env add TWILIO_AUTH_TOKEN
# When prompted, paste: YOUR_TWILIO_AUTH_TOKEN

vercel env add TWILIO_PHONE_NUMBER
# When prompted, paste: (305) 419-1499

# Square
vercel env add SQUARE_APP_ID
# When prompted, paste: YOUR_SQUARE_APP_ID

vercel env add SQUARE_CLIENT_SECRET
# When prompted, paste: YOUR_SQUARE_CLIENT_SECRET

vercel env add SQUARE_ACCESS_TOKEN
# When prompted, paste: YOUR_SQUARE_ACCESS_TOKEN

vercel env add SQUARE_LOCATION_ID
# When prompted, paste: L4TDY7NYSTC4B

vercel env add SQUARE_CALLBACK_URL
# When prompted, paste: https://peskoi.base44.app/api/functions/squareOAuthCallback

vercel env add BASE44_FUNCTION_URL
# When prompted, paste: https://peskoi.base44.app/api/functions
```

## Step 5: Deploy to Production

```bash
vercel --prod
```

## Post-Deployment

1. **Update Square OAuth Redirect URL**: Go to Square Developer Dashboard and update the redirect URL to your new Vercel domain
2. **Test Voice**: Visit your deployed app and test the voice command feature
3. **Test Booking**: Try booking an appointment through Lola

## Rollback (if needed)
```bash
vercel rollback
```

## View Logs
```bash
vercel logs
```

## Important Notes
- Base44 functions are hosted separately at `peskoi.base44.app`
- Frontend will be deployed to Vercel
- Make sure Square OAuth callback URL matches your deployment URL
