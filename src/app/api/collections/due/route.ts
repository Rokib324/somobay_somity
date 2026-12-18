import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import LoanAccount from '@/models/LoanAccount';
import { getSessionUserFromRequest } from '@/lib/auth';

// Returns all overdue loan installments
export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    await connectDB();
    const today = new Date();

    // Mark loans as overdue if they have unpaid installments past due date
    const dueLoans = await LoanAccount.find({
      status: { $in: ['active', 'disbursed', 'overdue'] },
      dueAmount: { $gt: 0 },
      disbursementDate: { $lt: new Date(today.setDate(today.getDate() - 30)) },
    })
      .populate('memberId', 'accountNo name mobile branch')
      .sort({ applicationDate: 1 })
      .lean();

    return NextResponse.json({ dueLoans, count: dueLoans.length });
  } catch {
    return NextResponse.json({ error: 'Failed to fetch dues' }, { status: 500 });
  }
}
