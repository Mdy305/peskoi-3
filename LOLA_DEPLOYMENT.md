# Lola Brain Production Deployment Guide

## Quick Deploy

```bash
cd /Users/jeromet/Downloads/peskoi

# Deploy all functions
./deploy.sh

# Or deploy specific functions
base44 functions deploy brain
base44 functions deploy test_voice_flow
```

## Testing After Deployment

### 1. Run Automated Tests
```bash
curl -X POST https://peskoi.base44.app/api/functions/test_voice_flow \
  -H "Cookie: <your-auth-cookie>" \
  | jq
```

**Expected**: All 5 tests pass ✅

### 2. Test Voice Interface
1. Open https://peskoi.base44.app
2. Activate voice: "Hey Lola"
3. Try: "Show me today's bookings"
4. Check browser console for `[LolaMonitor]` logs

### 3. Test Multi-Turn Conversation
```
You: "Find customer John Smith"
Lola: [searches customers]

You: "What appointments does he have?"
Lola: [uses context from previous query]
```

### 4. Test Fallback (Optional)
1. Open DevTools → Network tab
2. Enable "Offline" mode
3. Try voice command
4. Verify offline response

## Monitor Production

### Check Logs
```bash
# View recent brain function logs
base44 functions logs brain

# Filter for errors
base44 functions logs brain | grep ERROR

# Filter for monitoring
base44 functions logs brain | grep LolaMonitor
```

### Key Metrics to Watch
- Success rate: Should be >95%
- Average latency: <500ms
- Circuit breaker state: Should stay "closed"
- Conversation continuity: Multi-turn success rate

## Rollback Plan

If issues occur:

```bash
# Rollback brain function to previous version
base44 functions rollback brain

# Or redeploy from git
git checkout <previous-commit>
base44 functions deploy brain
```

## New Features Summary

✅ **Monitoring**: Every request logged with metrics  
✅ **Retry Logic**: 3 retries with exponential backoff  
✅ **Circuit Breaker**: Protects backend from cascading failures  
✅ **Offline Responses**: Graceful degradation with helpful messages  
✅ **Conversation History**: Multi-turn context preservation  
✅ **Test Suite**: Automated validation of all features

## Files Deployed

- `functions/brain.ts` - Enhanced with monitoring + fallbacks
- `functions/lolaUtils/monitoring.ts` - Metrics tracking
- `functions/lolaUtils/fallbacks.ts` - Retry + circuit breaker
- `functions/lolaUtils/conversationManager.ts` - History persistence
- `functions/test_voice_flow.ts` - Test harness

---

**Ready for production!** 🚀
