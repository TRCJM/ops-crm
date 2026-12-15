/**
 * Firestore data model. Field names follow the build spec (SPEC.md) exactly.
 * Timestamps and references are typed structurally so these types work with
 * both the web SDK and the Admin SDK.
 *
 * Deviations from the spec (for field-level privacy, which Firestore rules
 * cannot express on a single document):
 *  - Hourly_Wage lives in Users/{uid}/Private/comp (Admin + self only).
 *  - Job cost fields live in Job_Costing/{jobId} (Admin + Dispatcher only).
 */

export interface Ts {
  toDate(): Date;
  toMillis(): number;
}
export interface Ref {
  id: string;
  path: string;
}
export interface Geo {
  latitude: number;
  longitude: number;
}

export const COLLECTIONS = {
  users: "Users",
  clients: "Clients",
  locations: "Locations",
  jobs: "Jobs",
  jobCosting: "Job_Costing",
  financials: "Financials",
  checklistTemplates: "Checklist_Templates",
  dailyLogs: "Daily_Logs",
  smsThreads: "SMS_Threads",
  system: "System",
  mail: "mail",
  alerts: "Dispatch_Alerts",
  signOffTokens: "Sign_Off_Tokens",
} as const;

export type Role = "Admin" | "Dispatcher" | "Field_Crew";
export type AuthRole = Role | "Client";
export const STAFF_ROLES: Role[] = ["Admin", "Dispatcher", "Field_Crew"];

export type ServiceType = "Moving" | "Commercial Cleaning";
export const SERVICE_TYPES: ServiceType[] = ["Moving", "Commercial Cleaning"];

export type JobStatus = "Unassigned" | "Scheduled" | "En Route" | "In Progress" | "Completed";
export const JOB_STATUSES: JobStatus[] = ["Unassigned", "Scheduled", "En Route", "In Progress", "Completed"];

export type FinancialStatus = "Draft" | "Approved" | "Unpaid" | "Paid";

export type DayOfWeek = "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun";
export const DAYS: DayOfWeek[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export interface User {
  uid: string;
  Full_Name: string;
  Email: string;
  Phone_Number: string;
  Role: Role;
  Active: boolean;
}

/** Users/{uid}/Private/comp */
export interface UserComp {
  Hourly_Wage: number;
}

/** Users/{uid}/Availability/{Week_Start}_{Day_Of_Week} */
export interface Availability {
  Week_Start_Date: Ts;
  /** YYYY-MM-DD of the Monday; string copy so rules can compare against the lock. */
  Week_Start: string;
  Day_Of_Week: DayOfWeek;
  Start_Time: string;
  End_Time: string;
  Is_Available: boolean;
  Locked_At: Ts | null;
}

export interface Client {
  Full_Name: string;
  Phone_Number: string;
  Email: string;
  Company_Name: string;
  Lead_Source: string;
  QuickBooks_Customer_ID: string | null;
  Created_At: Ts;
}

export interface Location {
  Client_ID: Ref;
  Label: string;
  Full_Address: string;
  Coordinates: Geo | null;
  Access_Notes: string;
}

export interface ChecklistItem {
  id: string;
  section: string;
  text: string;
  completed: boolean;
  requires_photo?: boolean;
  photo_url?: string | null;
}

export interface GpsStamp {
  coordinates: Geo;
  timestamp: Ts;
}

export interface Job {
  Client_ID: Ref;
  Location_ID: Ref;
  Destination_Location_ID: Ref | null;
  Service_Type: ServiceType;
  Assigned_Crew: Ref[];
  Scheduled_Date: string;
  Arrival_Window_Start: Ts | null;
  Arrival_Window_End: Ts | null;
  Estimated_Duration_Hours: number;
  Status: JobStatus;
  Requested_Timeline: Ts | null;
  Requires_Detailed_Photos: boolean;
  Job_Notes: string;
  Checklist: ChecklistItem[];
  Completion_Photos: string[];
  Client_Signature_URL: string | null;
  Signed_At: Ts | null;
  Follow_Up_Signature_Sent_At: Ts | null;
  Safety_Acknowledged_At?: Ts | null;
  GPS_Arrival_Stamp: GpsStamp | null;
  Labor_Start_Time: Ts | null;
  Labor_End_Time: Ts | null;
  Review_Gate_Triggered_At: Ts | null;
  Review_Rating: number | null;
  At_Risk_Flag: boolean;
  /** Denormalized for the board and search. */
  Client_Name?: string;
  Location_Address?: string;
  Completed_At?: Ts | null;
}

/** Job_Costing/{jobId} — Admin + Dispatcher only. */
export interface JobCosting {
  Total_Labor_Cost: number;
  Total_Materials_Cost: number;
  Calculated_Miles: number;
  Mileage_Cost: number;
  Overhead_Cost: number;
}

export interface LineItem {
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface Financial {
  Client_ID: Ref;
  Job_ID: Ref;
  Status: FinancialStatus;
  Line_Items: LineItem[];
  Total_Amount: number;
  Deposit_Paid: number;
  Balance_Due: number;
  Due_Date: Ts | null;
  QuickBooks_Invoice_ID: string | null;
  QuickBooks_Payment_Link: string | null;
  QuickBooks_Sync_Error?: string | null;
}

export interface ChecklistTemplate {
  Template_Name: string;
  Service_Type: ServiceType;
  Sections: { sectionTitle: string; items: { label: string; requiresPhoto: boolean }[] }[];
}

export interface DailyLog {
  Driver_ID: Ref;
  Date: string;
  Truck_ID: string;
  Start_Odometer: number;
  End_Odometer: number | null;
  Pre_Trip_Inspection_Passed: boolean;
  Inspection_Checklist: { item: string; passed: boolean }[];
  Inspection_Notes: string;
  Inspection_Photo_URLs: string[];
  Shift_Started_At: Ts;
  Shift_Ended_At: Ts | null;
  Route_Miles?: number;
}

export type QualificationStage =
  | "AWAITING_QUOTE_NEED"
  | "AWAITING_SERVICE_TYPE"
  | "AWAITING_TIMELINE"
  | "DISPATCH_HANDOFF"
  | "REVIEW_RATING_PENDING"
  | "REVIEW_FEEDBACK_PENDING"
  | "COMPLETED";

export interface CollectedInfo {
  wantsQuote?: boolean;
  serviceType?: string;
  timeline?: string;
}

export interface SmsThread {
  Client_ID: Ref | null;
  Job_ID: Ref | null;
  Phone_Number: string;
  Qualification_Stage: QualificationStage;
  Collected_Info: CollectedInfo;
  Last_Message_At: Ts;
  Unread_By_Dispatch: boolean;
  Last_Message_Preview?: string;
  Live_Takeover?: boolean;
}

/** SMS_Threads/{id}/Messages/{id} */
export interface SmsMessage {
  Direction: "inbound" | "outbound";
  Body: string;
  Sent_At: Ts;
  Automated: boolean;
  Sender_UID?: string | null;
}

export type OverheadMode = "per_hour" | "percent_revenue" | "flat_per_job";

/** System/settings */
export interface Settings {
  Business_Name: string;
  Mileage_Rate: number;
  Overhead_Mode: OverheadMode;
  Overhead_Value: number;
  Google_Review_URL: string;
  Portal_Base_URL: string;
  Dispatch_Alert_Phone: string;
  Dispatch_Alert_Email: string;
}

export const DEFAULT_SETTINGS: Settings = {
  Business_Name: "Our Company",
  Mileage_Rate: 0.67,
  Overhead_Mode: "per_hour",
  Overhead_Value: 15,
  Google_Review_URL: "",
  Portal_Base_URL: "http://localhost:3000",
  Dispatch_Alert_Phone: "",
  Dispatch_Alert_Email: "",
};

/** System/locks */
export interface Locks {
  lockedThroughWeekStart: string;
}

export interface DispatchAlert {
  Type: "AT_RISK" | "LEAD_HANDOFF" | "SERVICE_REQUEST" | "QBO_ERROR";
  Message: string;
  Job_ID: Ref | null;
  Thread_ID: string | null;
  Created_At: Ts;
  Read: boolean;
}
