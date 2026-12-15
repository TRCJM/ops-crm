import type { Client, Job, Location, User, Availability, Financial, JobCosting, ChecklistTemplate } from "@ops/shared";
import type { WithId } from "./hooks";

export type JobDoc = WithId<Job>;
export type ClientDoc = WithId<Client>;
export type LocationDoc = WithId<Location>;
export type UserDoc = WithId<User>;
export type AvailabilityDoc = WithId<Availability>;
export type FinancialDoc = WithId<Financial>;
export type CostingDoc = WithId<JobCosting & { Labor_Is_Estimate?: boolean; Labor_Hours?: number; Revenue?: number }>;
export type TemplateDoc = WithId<ChecklistTemplate>;
