import { NextRequest, NextResponse } from 'next/server';
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import LoanAccount from '@/models/LoanAccount';
import Member from '@/models/Member';
import DepositAccount from '@/models/DepositAccount';
import Branch from '@/models/Branch';
import { getSessionUserFromRequest } from '@/lib/auth';
import {
  buildLoanApplicationFormHtml,
  createBlankLoanFormData,
  numberToEnglishWords,
  type LoanApplicationFormData,
} from '@/lib/loan-form-template';

const execFileAsync = promisify(execFile);

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH || '',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

async function findChromeBinary(): Promise<string | null> {
  for (const candidate of CHROME_CANDIDATES) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // keep trying
    }
  }
  return null;
}

function formatDateDmy(value?: Date | string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function calcAge(dob?: Date | string | null): string {
  if (!dob) return '';
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age >= 0 ? `${age} বছর` : '';
}

async function hydrateLoanFormData(params: {
  loanId?: string;
  memberId?: string;
  overrides?: Partial<LoanApplicationFormData>;
}): Promise<LoanApplicationFormData> {
  const base = createBlankLoanFormData();
  const { loanId, memberId, overrides } = params;

  let loanDoc: Record<string, any> | null = null;
  let borrowerDoc: Record<string, any> | null = null;
  let guarantorDoc: Record<string, any> | null = null;

  if (loanId && mongoose.Types.ObjectId.isValid(loanId)) {
    loanDoc = await LoanAccount.findById(loanId).lean();
    if (loanDoc?.memberId) {
      borrowerDoc = await Member.findById(loanDoc.memberId).lean();
    }
    if (loanDoc?.guarantorMemberId && loanDoc.guarantorStatus !== 'terminated') {
      guarantorDoc = await Member.findById(loanDoc.guarantorMemberId).lean();
    }
  } else if (memberId && mongoose.Types.ObjectId.isValid(memberId)) {
    borrowerDoc = await Member.findById(memberId).lean();
  }

  const branchName = loanDoc?.branch || borrowerDoc?.branch;
  if (branchName) {
    const branchDoc = await Branch.findOne({ name: branchName }).lean();
    if (branchDoc) {
      base.organizationAddressLine = `শাখা: ${branchDoc.name}, ${branchDoc.address || 'ঢাকা'} | মোবাইল: ${branchDoc.phone || '+৮৮০ ১৭০০-০০০০০০'}, E-mail: info@somityonline.com`;
    }
  }

  if (borrowerDoc) {
    const borrowerDeposits = await DepositAccount.find({
      memberId: borrowerDoc._id,
      status: 'active',
    })
      .sort({ createdAt: 1 })
      .lean();

    const primaryDeposit = borrowerDeposits[0];
    const shareAccount = borrowerDeposits.find((d) => String(d.type).toLowerCase().includes('share'));
    const totalSavingsBal = borrowerDeposits.reduce((s, d) => s + (d.balance || 0), 0);

    base.applicantName = borrowerDoc.name || '';
    base.memberNo = borrowerDoc.accountNo || '';
    base.savingsAccountNo = primaryDeposit?.accountNo || '';
    base.fatherName = borrowerDoc.fatherName || '';
    base.motherName = borrowerDoc.motherName || '';
    base.spouseName = borrowerDoc.spouseName || '';
    base.dateOfBirth = formatDateDmy(borrowerDoc.dateOfBirth);
    base.age = calcAge(borrowerDoc.dateOfBirth);
    base.village = borrowerDoc.presentAddress || borrowerDoc.address || borrowerDoc.permanentAddress || '';
    base.district = borrowerDoc.branch || '';
    base.mobile = borrowerDoc.mobile || borrowerDoc.phone || '';
    base.occupation = borrowerDoc.occupation || '';
    base.designationOrBranch = borrowerDoc.branch || '';
    base.currentShareAmount = (shareAccount?.balance ?? totalSavingsBal).toLocaleString();

    if (base.incomeRows[0]) {
      base.incomeRows[0].occupation = borrowerDoc.occupation || '';
    }
  }

  if (loanDoc) {
    base.serialNo = loanDoc.loanNo || '';
    base.formNo = loanDoc.loanNo || '';
    base.applicationDate = formatDateDmy(loanDoc.applicationDate || loanDoc.createdAt || new Date());
    base.applicantName = base.applicantName || loanDoc.memberName || '';

    const principal = Number(loanDoc.principalAmount) || 0;
    base.requestedAmount = principal > 0 ? principal.toLocaleString() : '';
    base.requestedAmountWords = principal > 0 ? numberToEnglishWords(principal) : '';
    base.loanPurpose = loanDoc.purpose || loanDoc.productName || '';

    if (loanDoc.installments === 36) base.preferredInstallments = '36';
    else if (loanDoc.installments === 48) base.preferredInstallments = '48';
    else if (loanDoc.installments === 60) base.preferredInstallments = '60';
    else if (loanDoc.installments) {
      base.preferredInstallments = 'custom';
      base.customInstallmentsNote = `${loanDoc.installments} টি (${loanDoc.installmentType || 'Monthly'})`;
    }

    if (loanDoc.installmentAmount && base.expenses) {
      base.expenses.ownLoanInstallment = Math.round(loanDoc.installmentAmount).toLocaleString();
    }

    // Office sanction blocks if approved/disbursed
    if (['approved', 'active', 'disbursed', 'closed', 'overdue'].includes(loanDoc.status)) {
      base.officeSection.committeeApprovedDate = formatDateDmy(loanDoc.disbursementDate || loanDoc.updatedAt);
      base.officeSection.committeeApprovedAmount = principal.toLocaleString();
      base.officeSection.committeeMonthlyInstallment = loanDoc.installmentAmount
        ? Math.round(loanDoc.installmentAmount).toLocaleString()
        : '';
      base.officeSection.committeeInstallmentCount = loanDoc.installments ? String(loanDoc.installments) : '';
      base.officeSection.mgmtApprovedAmount = principal.toLocaleString();
      base.officeSection.mgmtApprovedAmountWords = numberToEnglishWords(principal);
      if (loanDoc.approvedBy) {
        base.officeSection.creditDeptComments = `Product: ${loanDoc.productName} | Approved by ${loanDoc.approvedBy}`;
      }
    }
  }

  // Hydrate Row 1 of Guarantor table if linked guarantor exists
  if (guarantorDoc) {
    const [gDeposits, gLoans] = await Promise.all([
      DepositAccount.find({ memberId: guarantorDoc._id, status: 'active' }).lean(),
      LoanAccount.find({
        memberId: guarantorDoc._id,
        status: { $in: ['active', 'disbursed', 'overdue'] },
      }).lean(),
    ]);
    const gShare = gDeposits.reduce((s, d) => s + (d.balance || 0), 0) || guarantorDoc.totalDeposit || 0;
    const gDue = gLoans.reduce((s, l) => s + (l.dueAmount || 0), 0) || guarantorDoc.totalLoan || 0;

    base.guarantorRows[0] = {
      sl: '১',
      name: guarantorDoc.name || loanDoc?.guarantorName || '',
      memberNo: guarantorDoc.accountNo || loanDoc?.guarantorAccountNo || '',
      presentAddress: guarantorDoc.presentAddress || guarantorDoc.address || guarantorDoc.branch || '',
      mobile: guarantorDoc.mobile || loanDoc?.guarantorPhone || '',
      currentShare: gShare.toLocaleString(),
      outstandingLoan: gDue.toLocaleString(),
    };
  } else if (loanDoc?.guarantorName && loanDoc.guarantorStatus !== 'terminated') {
    base.guarantorRows[0] = {
      sl: '১',
      name: loanDoc.guarantorName || '',
      memberNo: loanDoc.guarantorAccountNo || '',
      presentAddress: '',
      mobile: loanDoc.guarantorPhone || '',
      currentShare: '',
      outstandingLoan: '',
    };
  }

  // Merge user-entered overrides cleanly
  if (overrides) {
    return {
      ...base,
      ...overrides,
      expenses: { ...base.expenses, ...(overrides.expenses || {}) },
      otherOrgLoan: { ...base.otherOrgLoan, ...(overrides.otherOrgLoan || {}) },
      officeSection: { ...base.officeSection, ...(overrides.officeSection || {}) },
      incomeRows: overrides.incomeRows?.length ? overrides.incomeRows : base.incomeRows,
      otherCoopRows: overrides.otherCoopRows?.length ? overrides.otherCoopRows : base.otherCoopRows,
      guarantorRows: overrides.guarantorRows?.length ? overrides.guarantorRows : base.guarantorRows,
    };
  }

  return base;
}

async function generatePdfOrHtmlResponse(formData: LoanApplicationFormData, format: string) {
  const html = buildLoanApplicationFormHtml(formData, { autoPrint: format === 'html' });
  const fileTag = (formData.serialNo || formData.memberNo || 'Blank')
    .replace(/[^a-zA-Z0-9_-]/g, '-');
  const filename = `Loan-Application-Form-${fileTag}.pdf`;

  if (format === 'html') {
    return new NextResponse(html, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }

  const chromeBin = await findChromeBinary();
  if (!chromeBin) {
    return NextResponse.json({
      mode: 'html_fallback',
      fallbackHtml: buildLoanApplicationFormHtml(formData, { autoPrint: true }),
      formData,
    });
  }

  const tmpId = `somity-loan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tmpHtmlPath = path.join(os.tmpdir(), `${tmpId}.html`);
  const tmpPdfPath = path.join(os.tmpdir(), `${tmpId}.pdf`);
  const tmpProfileDir = path.join(os.tmpdir(), `${tmpId}-profile`);

  try {
    await fs.writeFile(tmpHtmlPath, html, 'utf-8');
    await fs.mkdir(tmpProfileDir, { recursive: true });
    await execFileAsync(
      chromeBin,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--no-first-run',
        '--no-default-browser-check',
        `--user-data-dir=${tmpProfileDir}`,
        '--no-pdf-header-footer',
        `--print-to-pdf=${tmpPdfPath}`,
        `file://${tmpHtmlPath}`,
      ],
      { timeout: 20000 }
    );
    const pdfBuffer = await fs.readFile(tmpPdfPath);
    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('Headless PDF render fallback triggered:', err);
    return NextResponse.json({
      mode: 'html_fallback',
      fallbackHtml: buildLoanApplicationFormHtml(formData, { autoPrint: true }),
      formData,
    });
  } finally {
    await Promise.allSettled([
      fs.unlink(tmpHtmlPath),
      fs.unlink(tmpPdfPath),
      fs.rm(tmpProfileDir, { recursive: true, force: true }),
    ]);
  }
}

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }

    await connectDB();
    const { searchParams } = new URL(req.url);
    const loanId = searchParams.get('loanId') || undefined;
    const memberId = searchParams.get('memberId') || undefined;
    const format = searchParams.get('format') || 'pdf';
    const previewJson = searchParams.get('preview') === '1';

    const formData = await hydrateLoanFormData({ loanId, memberId });
    if (previewJson) {
      return NextResponse.json({ formData });
    }

    return await generatePdfOrHtmlResponse(formData, format);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to generate Loan Form PDF';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUserFromRequest(req);
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized — please log in.' }, { status: 401 });
    }

    await connectDB();
    const body = await req.json();
    const loanId = body.loanId ? String(body.loanId) : undefined;
    const memberId = body.memberId ? String(body.memberId) : undefined;
    const format = String(body.format || 'pdf');
    const overrides = body.formData as Partial<LoanApplicationFormData> | undefined;

    const formData = await hydrateLoanFormData({ loanId, memberId, overrides });
    return await generatePdfOrHtmlResponse(formData, format);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to render Loan Form PDF';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
