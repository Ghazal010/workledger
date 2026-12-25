export type AttendanceRecord = { id: string; date: string; startTime: string; endTime: string; breakMinutes: number; notes: string };
export type SalaryRecord = { id: string; month: string; expectedAmount: number; receivedAmount: number; receivedDate: string; deductions: number; notes: string };
export type LeaveRecord = { id: string; date: string; type: "annual" | "sick" | "compassionate" | "unpaid" | "other"; days: number; status: "requested" | "approved" | "rejected"; notes: string };
export type ExpenseRecord = { id: string; date: string; category: string; amount: number; description: string };
export type OvertimeRecord = { id: string; date: string; hours: number; rate: number; paid: boolean; notes: string };
export type BonusRecord = { id: string; date: string; type: string; amount: number; status: "expected" | "received" | "not-earned"; notes: string };
export type EmploymentProfile = {
  employer: string; position: string; startDate: string; monthlySalary: number; currency: string;
  weeklyHours: number; dailyHours: number; workDays: string[]; probationMonths: number;
  annualLeaveDays: number; annualBonusMaximum: number;
};
export type WorkLedgerData = {
  schemaVersion: 1; updatedAt: string; profile: EmploymentProfile;
  attendance: AttendanceRecord[]; salaries: SalaryRecord[]; leaves: LeaveRecord[];
  expenses: ExpenseRecord[]; overtime: OvertimeRecord[]; bonuses: BonusRecord[];
};
export const emptyWorkLedgerData = (): WorkLedgerData => ({
  schemaVersion: 1, updatedAt: new Date().toISOString(),
  profile: { employer: "", position: "", startDate: "", monthlySalary: 0, currency: "PKR", weeklyHours: 0, dailyHours: 0, workDays: [], probationMonths: 0, annualLeaveDays: 0, annualBonusMaximum: 0 },
  attendance: [], salaries: [], leaves: [], expenses: [], overtime: [], bonuses: [],
});
