
// Verification for Super Brain Logic (ESM compatible)
import fs from 'fs';

console.log("--- Super Brain Logic Verification ---");

const checkFile = (p) => {
    if (fs.existsSync(p)) {
        console.log(`PASS: File exists: ${p}`);
    } else {
        console.error(`FAIL: Missing file: ${p}`);
    }
}

checkFile('functions/lolaUtils/voice.ts');
checkFile('functions/lolaUtils/photoAnalysis.ts');
checkFile('functions/lolaUtils/campaigns.ts');
checkFile('functions/PESKOI_BRAIN.ts');
checkFile('src/pages/LOLADashboard.jsx');

console.log("Static verification complete.");
