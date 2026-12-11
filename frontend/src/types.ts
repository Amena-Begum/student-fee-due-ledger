export interface Branch { id: string; name: string; code: number }
export interface Course { id: string; name: string; fee: number }
export interface Program { id: string; name: string; courses: Course[] }
export interface StudentRow {
  id: string; name: string; mobile: string; branchId: string; branchName: string
  programId: string; programName: string; discountPercent: number
  totalFee: number; totalDiscount: number; totalPayable: number; totalPaid: number; due: number; enrolledAt: string
}
export interface EnrollmentCourse { courseId: string; name: string; fee: number; discount: number; payable: number }
export interface Reversal { id: string; reason: string; reversedAt: string }
export interface Payment {
  id: string; receiptNo: string; amount: number; branchId: string; branchName: string
  receivedAt: string; createdAt: string; reversed: boolean; reversal: Reversal | null
}
export interface StudentDetail { student: StudentRow; courses: EnrollmentCourse[]; payments: Payment[] }
export interface CollectionReport {
  branchId: string; date: string
  paymentsCount: number; paymentsTotal: number; reversalsCount: number; reversalsTotal: number; netTotal: number
  payments: { id: string; receiptNo: string; amount: number; receivedAt: string; studentId: string; studentName: string }[]
  reversals: { id: string; paymentId: string; receiptNo: string; amount: number; reason: string; reversedAt: string; studentId: string; studentName: string }[]
}
export interface DueReport {
  branchId: string; branchName: string; studentCount: number; totalPayable: number; totalPaid: number; totalDue: number
  programs: { programId: string; programName: string; studentCount: number; totalPayable: number; totalPaid: number; totalDue: number }[]
}
