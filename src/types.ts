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


export function calculateWorkedHours(record: AttendanceRecord): number {
  if (!record.startTime || !record.endTime) return 0;
  const [sh, sm] = record.startTime.split(":").map(Number);
  const [eh, em] = record.endTime.split(":").map(Number);
  let minutes = (eh * 60 + em) - (sh * 60 + sm);
  if (minutes < 0) minutes += 24 * 60;
  return Math.max(0, minutes - Math.max(0, record.breakMinutes || 0)) / 60;
}

export function calculateLeaveBalance(profile: EmploymentProfile, leaves: LeaveRecord[], asOf = new Date()): { accrued: number; used: number; remaining: number; cycleStart: string; cycleEnd: string } {
  if (!profile.startDate || profile.annualLeaveDays <= 0) return { accrued: 0, used: 0, remaining: 0, cycleStart: "", cycleEnd: "" };
  const start = new Date(profile.startDate + "T00:00:00");
  const today = new Date(asOf.getFullYear(), asOf.getMonth(), asOf.getDate());
  if (Number.isNaN(start.getTime()) || start > today) return { accrued: 0, used: 0, remaining: 0, cycleStart: "", cycleEnd: "" };
  let year = today.getFullYear();
  const anniversary = (y: number) => new Date(y, start.getMonth(), Math.min(start.getDate(), new Date(y, start.getMonth() + 1, 0).getDate()));
  if (today < anniversary(year)) year--;
  const cycleStartDate = anniversary(year);
  const cycleEndDate = anniversary(year + 1);
  const effectiveStart = cycleStartDate < start ? start : cycleStartDate;
  const elapsed = Math.max(0, today.getTime() - effectiveStart.getTime() + 86400000);
  const cycleDays = Math.max(1, cycleEndDate.getTime() - effectiveStart.getTime());
  const accrued = Math.min(profile.annualLeaveDays, profile.annualLeaveDays * elapsed / cycleDays);
  const cycleStart = effectiveStart.toISOString().slice(0, 10);
  const cycleEnd = new Date(cycleEndDate.getTime() - 86400000).toISOString().slice(0, 10);
  const used = leaves.filter((r) => r.type === "annual" && r.status === "approved" && r.date >= cycleStart && r.date <= today.toISOString().slice(0, 10)).reduce((sum, r) => sum + r.days, 0);
  return { accrued, used, remaining: accrued - used, cycleStart, cycleEnd };
}

export function calculateMonthlySalary(profile: EmploymentProfile, month: string): number {
  if (!profile.monthlySalary || !/^\d{4}-\d{2}$/.test(month)) return 0;
  const [year, monthNumber] = month.split("-").map(Number);
  if (monthNumber < 1 || monthNumber > 12) return 0;
  const monthStart = new Date(year, monthNumber - 1, 1);
  const monthEnd = new Date(year, monthNumber, 0);
  if (profile.startDate) {
    const employmentStart = new Date(profile.startDate + "T00:00:00");
    if (employmentStart > monthEnd) return 0;
    if (employmentStart > monthStart) {
      const employedDays = monthEnd.getDate() - employmentStart.getDate() + 1;
      return profile.monthlySalary * employedDays / monthEnd.getDate();
    }
  }
  return profile.monthlySalary;
}
