import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import Employee from '@/models/Employee';
import Voucher from '@/models/Voucher';
import AuditLog from '@/models/AuditLog';
import { getSessionUserFromRequest, hasMinRole } from '@/lib/auth';
import { postBalancedVoucher, resolveCashOrBankHead } from '@/lib/accounting';

export async function GET(req: NextRequest) {
  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const month = parseInt(searchParams.get('month') || (new Date().getMonth() + 1).toString());
    const year = parseInt(searchParams.get('year') || new Date().getFullYear().toString());
    const branch = searchParams.get('branch') || '';

    const query: Record<string, unknown> = { status: 'active' };
    if (branch) query.branch = branch;

    const employees = await Employee.find(query).lean();

    // Build payroll sheet
    const payroll = employees.map(emp => ({
      empId: emp.empId,
      name: emp.name,
      designation: emp.designation,
      branch: emp.branch,
      basicSalary: emp.salary,
      houseAllowance: Math.round(emp.salary * 0.3),
      medicalAllowance: Math.round(emp.salary * 0.1),
      transportAllowance: Math.round(emp.salary * 0.05),
      grossSalary: Math.round(emp.salary * 1.45),
      providentFund: Math.round(emp.salary * 0.05),
      incomeTax: emp.salary > 50000 ? Math.round(emp.salary * 0.05) : 0,
      netSalary: Math.round(emp.salary * 1.45 * 0.9),
      month,
      year,
      status: 'pending',
    }));

    const totalGross = payroll.reduce((s, p) => s + p.grossSalary, 0);
    const totalNet = payroll.reduce((s, p) => s + p.netSalary, 0);

    const payrollRef = `PAYROLL-${year}-${String(month).padStart(2, '0')}-${branch || 'ALL'}`;
    const existingVoucher = await Voucher.findOne({
      idempotencyKey: payrollRef,
      status: { $ne: 'reversed' },
    }).lean();

    return NextResponse.json({
      payroll,
      totalGross,
      totalNet,
      month,
      year,
      postedVoucher: existingVoucher || null,
    });
  } catch {
    return NextResponse.json({ error: 'Failed to generate payroll' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    if (!hasMinRole(sessionUser.role, 'Treasurer')) {
      return NextResponse.json(
        { error: 'Forbidden — Treasurer or higher role required to post payroll vouchers.' },
        { status: 403 }
      );
    }

    await connectDB();
    const body = await req.json();
    const month = parseInt(String(body.month || new Date().getMonth() + 1), 10);
    const year = parseInt(String(body.year || new Date().getFullYear()), 10);
    const branch = String(body.branch || '').trim();
    const paymentMethod = String(body.paymentMethod || 'Bank Transfer');

    const payrollRef = `PAYROLL-${year}-${String(month).padStart(2, '0')}-${branch || 'ALL'}`;
    const duplicate = await Voucher.findOne({
      idempotencyKey: payrollRef,
      status: { $in: ['posted', 'pending_approval'] },
    }).lean();
    if (duplicate) {
      return NextResponse.json(
        { error: `Payroll for ${month}/${year} (${branch || 'All Branches'}) already posted via ${duplicate.voucherNo}.` },
        { status: 409 }
      );
    }

    const query: Record<string, unknown> = { status: 'active' };
    if (branch) query.branch = branch;
    const employees = await Employee.find(query).lean();
    if (employees.length === 0) {
      return NextResponse.json({ error: 'No active employees found for payroll.' }, { status: 400 });
    }

    const totalNet = employees.reduce((sum, emp) => sum + Math.round(emp.salary * 1.45 * 0.9), 0);
    if (totalNet <= 0) {
      return NextResponse.json({ error: 'Computed payroll total must exceed ৳0.' }, { status: 400 });
    }

    const cashOrBankHead = await resolveCashOrBankHead(paymentMethod);
    const voucher = await postBalancedVoucher({
      type: 'payment',
      date: new Date(),
      entries: [
        {
          accountCode: '5100',
          accountName: 'Employee Salary & Allowances',
          debit: totalNet,
          credit: 0,
          narration: `Staff salary disbursement (${month}/${year}) for ${employees.length} employee(s)`,
        },
        {
          accountCode: cashOrBankHead.code,
          accountName: cashOrBankHead.name,
          debit: 0,
          credit: totalNet,
          narration: `Salary payout via ${paymentMethod}`,
        },
      ],
      narration: `Monthly Payroll Disbursement ${month}/${year} (${branch || 'All Branches'}) — ${employees.length} Staff`,
      preparedBy: sessionUser.name,
      makerId: sessionUser.id,
      approvedBy: sessionUser.name,
      approvedById: sessionUser.id,
      branch: branch || sessionUser.branch || 'Head Office (Dhaka)',
      status: 'posted',
      sourceModule: 'hr_payroll',
      sourceRef: payrollRef,
      paymentMethod,
      idempotencyKey: payrollRef,
    });

    await AuditLog.create({
      userId: sessionUser.id,
      userEmail: sessionUser.email,
      userRole: sessionUser.role,
      action: 'HR_PAYROLL_POSTED_TO_GL',
      resource: 'Voucher',
      resourceId: String(voucher._id),
      outcome: 'success',
      details: `Posted payroll ${month}/${year} (৳${totalNet}) via voucher ${voucher.voucherNo}`,
      branch: branch || sessionUser.branch,
    });

    return NextResponse.json({ success: true, voucher, totalNet, employeeCount: employees.length }, { status: 201 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to post payroll voucher';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
