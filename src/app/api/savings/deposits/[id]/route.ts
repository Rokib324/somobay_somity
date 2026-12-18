import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import DepositAccount from '@/models/DepositAccount';
import { getSessionUserFromRequest } from '@/lib/auth';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }
    await connectDB();
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Invalid deposit account ID' }, { status: 400 });
    }

    const account = await DepositAccount.findById(id)
      .populate('memberId', 'accountNo name mobile nid birthId branch photo dateOfBirth status presentAddress address')
      .populate('productId')
      .lean();

    if (!account) {
      return NextResponse.json({ error: 'Savings account not found' }, { status: 404 });
    }

    return NextResponse.json({ account });
  } catch {
    return NextResponse.json({ error: 'Failed to load savings account' }, { status: 500 });
  }
}
