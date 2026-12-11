const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || 'http://localhost:8080'

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message) }
}

// User-facing wording (Bangla) per server error code. Falls back to the server message.
const MESSAGES: Record<string, string> = {
  exceeds_due: 'বাকির (due) চেয়ে বেশি টাকা নেওয়া যাবে না।',
  already_reversed: 'এই payment আগেই reverse করা হয়েছে।',
  duplicate_branch: 'এই নামে আগেই একটা branch আছে।',
  future_received_at: 'টাকা নেওয়ার সময় ভবিষ্যতের হতে পারবে না।',
  not_found: 'যা খোঁজা হয়েছে তা পাওয়া যায়নি।',
  database_unavailable: 'সার্ভারের database এখন পাওয়া যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।',
  server_error: 'সার্ভারে সমস্যা হয়েছে। একটু পরে আবার চেষ্টা করুন।',
  invalid_request: 'পাঠানো তথ্য ঠিক নেই। ফর্মটি আবার দেখুন।',
}

async function request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'network', 'সার্ভারের সাথে যোগাযোগ করা যাচ্ছে না। Internet/server চালু আছে কিনা দেখে আবার চেষ্টা করুন।')
  }
  const text = await res.text()
  let data: any = null
  if (text) { try { data = JSON.parse(text) } catch { /* non-JSON error page */ } }
  if (!res.ok) {
    const code = data?.code ?? 'http_' + res.status
    const msg = code === 'validation' || code === 'exceeds_due' ? (code === 'exceeds_due' ? `${MESSAGES.exceeds_due} ${dueHint(data?.message)}` : bn(data?.message)) : MESSAGES[code] ?? data?.message ?? `অনুরোধ ব্যর্থ হয়েছে (${res.status})।`
    throw new ApiError(res.status, code, msg)
  }
  return data as T
}

function dueHint(m?: string) { const x = m?.match(/Due is (৳[\d,]+)/); return x ? `বর্তমান due ${x[1]}।` : '' }

// Server validation messages are English; translate the common ones, keep the original as a fallback.
function bn(m?: string): string {
  if (!m) return 'ইনপুট ঠিক নেই।'
  const rules: [RegExp, string][] = [
    [/Amount must be a whole taka/i, 'টাকার অঙ্ক পূর্ণ সংখ্যা হতে হবে (পয়সা চলবে না)।'],
    [/Amount must be greater than zero/i, 'টাকার অঙ্ক ০-এর বেশি হতে হবে।'],
    [/Amount is required/i, 'টাকার অঙ্ক দিন।'],
    [/Reason is required/i, 'কারণ লিখুন।'],
    [/Student name is required/i, 'Student-এর নাম দিন।'],
    [/Mobile is required/i, 'মোবাইল নম্বর দিন।'],
    [/Mobile number is not valid/i, 'মোবাইল নম্বর ঠিক নেই।'],
    [/Select at least one course/i, 'অন্তত একটা course বেছে নিন।'],
    [/Discount must be between/i, 'Discount ০ থেকে ১০০-এর মধ্যে হতে হবে।'],
    [/at most 2 decimal/i, 'Discount-এ দশমিকের পর সর্বোচ্চ ২ ঘর দেওয়া যাবে।'],
    [/Branch name is required/i, 'Branch-এর নাম দিন।'],
    [/Program name is required/i, 'Program-এর নাম দিন।'],
    [/at least one course/i, 'Program-এ অন্তত একটা course লাগবে।'],
    [/Course name is required/i, 'Course-এর নাম দিন।'],
    [/Course fee/i, 'Course-এর fee পূর্ণ সংখ্যা এবং ০ বা তার বেশি হতে হবে।'],
    [/Fee/i, 'Fee পূর্ণ সংখ্যা এবং ০ বা তার বেশি হতে হবে।'],
    [/does not belong to the selected program/i, 'বাছাই করা course এই program-এর নয়।'],
    [/not a valid date/i, 'তারিখ/সময় ঠিক নেই।'],
    [/Branch is required/i, 'Branch বেছে নিন।'],
  ]
  return rules.find(([r]) => r.test(m))?.[1] ?? m
}

import type { Branch, CollectionReport, DueReport, Program, StudentDetail, StudentRow, Payment, Course } from './types'

export const api = {
  branches: () => request<Branch[]>('GET', '/branches'),
  createBranch: (name: string) => request<Branch>('POST', '/branches', { name }),
  programs: () => request<Program[]>('GET', '/programs'),
  createProgram: (name: string, courses: { name: string; fee: number }[]) => request<Program>('POST', '/programs', { name, courses }),
  setFee: (courseId: string, fee: number) => request<Course>('PATCH', `/courses/${courseId}`, { fee }),
  enroll: (b: { name: string; mobile: string; branchId: string; programId: string; courseIds: string[]; discountPercent: number }) => request<StudentDetail>('POST', '/students', b),
  students: (q: string) => request<StudentRow[]>('GET', '/students' + (q ? `?q=${encodeURIComponent(q)}` : '')),
  student: (id: string) => request<StudentDetail>('GET', `/students/${id}`),
  pay: (id: string, b: { branchId: string; amount: number; receivedAt?: string }, key: string) => request<Payment>('POST', `/students/${id}/payments`, b, { 'Idempotency-Key': key }),
  reverse: (paymentId: string, reason: string) => request<unknown>('POST', `/payments/${paymentId}/reversal`, { reason }),
  collections: (branchId: string, date: string) => request<CollectionReport>('GET', `/branches/${branchId}/collections?date=${date}`),
  dueReport: (branchId: string) => request<DueReport>('GET', `/branches/${branchId}/due-report`),
}
