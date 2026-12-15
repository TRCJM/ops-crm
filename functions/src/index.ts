import { setGlobalOptions } from "firebase-functions/v2";

setGlobalOptions({ region: "us-central1", maxInstances: 10 });

export { smsInbound } from "./sms/inbound";
export { onJobWritten, signOffEmailTask, reviewRequestTask, onLocationCreated, onFinancialCostingSync } from "./jobs";
export { qboConnect, qboCallback, qboWebhook, onFinancialApproved } from "./qbo";
export { syncClaims, createStaffUser, bootstrapAdmin, claimPortalAccess } from "./users";
export { getSignOff, submitSignOff, sendSms, startSmsThread } from "./portal";
export { lockAvailability, onDailyLogClosed } from "./scheduled";
