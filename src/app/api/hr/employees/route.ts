import { NextRequest, NextResponse } from 'next/server';
import { esErrorResponse, searchIndexIds } from '@/lib/search-queries';
import connectDB from '@/lib/db';
import Employee from '@/models/Employee';
import { createWithSequentialCode } from '@/lib/sequence';

export async function GET(req: NextRequest) {
  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search') || '';
    const branch = searchParams.get('branch') || '';
    const status = searchParams.get('status') || '';
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '20');

    const query: Record<string, unknown> = {};
    if (branch) query.branch = branch;
    if (status) query.status = status;
    if (search.trim()) {
      try {
        const esRes = await searchIndexIds('employees', {
          queryText: search.trim(),
          exactTerms: {
            branch: branch || undefined,
            status: status || undefined,
          },
          size: 500,
        });
        query._id = { $in: esRes.ids };
      } catch (esErr) {
        return esErrorResponse(esErr);
      }
    }

    const total = await Employee.countDocuments(query);
    const employees = await Employee.find(query)
      .sort({ empId: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    const totalSalary = await Employee.aggregate([
      { $match: { status: 'active' } },
      { $group: { _id: null, total: { $sum: '$salary' } } },
    ]);

    return NextResponse.json({
      employees,
      totalMonthlySalary: totalSalary[0]?.total ?? 0,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) },
    });
  } catch {
    return NextResponse.json({ error: 'Failed to fetch employees' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await connectDB();
    const body = await req.json();
    const employee = await createWithSequentialCode(
      { model: Employee, field: 'empId', prefix: 'EMP-', startAt: 1, pad: 3 },
      (empId) => Employee.create({ ...body, empId })
    );
    return NextResponse.json(employee, { status: 201 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to create employee';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
