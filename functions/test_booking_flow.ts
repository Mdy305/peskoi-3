
// Booking Flow Verification (Static)
import fs from 'fs';

console.log("--- Booking Flow Verification ---");

const files = [
    'functions/aiIntelligentBooking.ts',
    'functions/PESKOI_MULTI_TENANT_SECURITY.ts',
    'functions/squareOAuthCallback.ts'
];

files.forEach(f => {
    if (fs.existsSync(f)) {
        console.log(`PASS: Found ${f}`);
    } else {
        console.error(`FAIL: Missing ${f}`);
    }
});

// Check for tenant isolation patterns in code
const bookingCode = fs.readFileSync('functions/aiIntelligentBooking.ts', 'utf8');
if (bookingCode.includes('loadTenantContext') && bookingCode.includes('assertTenantIsolation')) {
    console.log("PASS: Multi-tenant security guards detected.");
} else {
    console.error("FAIL: Tenant isolation patterns missing in booking code.");
}

console.log("Static verification complete.");
