/**
 * loan-form-template.ts — Exact 2-page A4 Bengali/Bilingual Cooperative Loan Application Form
 * adapted for Somity Online Co-operative Society Ltd., matching official credit union structure
 * with support for both Blank Walk-In PDF generation and Pre-Filled ERP Member/Loan PDFs.
 */

export interface LoanFormIncomeRow {
  sl: string;
  name: string;
  occupation: string;
  relation: string;
  workplaceAddress: string;
  amount: string;
}

export interface LoanFormOtherCoopRow {
  sl: string;
  societyNameAddress: string;
  memberNo: string;
  outstandingLoan: string;
  monthlyInstallment: string;
  societyPhone: string;
}

export interface LoanFormGuarantorRow {
  sl: string;
  name: string;
  memberNo: string;
  presentAddress: string;
  mobile: string;
  currentShare: string;
  outstandingLoan: string;
}

export interface LoanApplicationFormData {
  // Organization header
  organizationNameBn: string;
  organizationNameEn: string;
  establishedAndReg: string;
  organizationAddressLine: string;
  serialNo: string;

  // Top metadata strip
  formNo: string;
  formFee: string;
  applicationDate: string;
  receiptNo: string;

  // Applicant identity (1 - 7)
  applicantName: string;
  memberNo: string;
  savingsAccountNo: string;
  fatherName: string;
  motherName: string;
  spouseName: string;
  age: string;
  dateOfBirth: string;
  village: string;
  postOffice: string;
  thana: string;
  district: string;
  religionOrCommunity: string;
  mobile: string;
  workplaceNameAddress: string;
  occupation: string;
  designationOrBranch: string;
  workplacePhone: string;
  ownLandAmount: string;
  kathaOrDecimal: string;

  // 8. Income table
  incomeRows: LoanFormIncomeRow[];

  // 9. Monthly expenses & share summary
  expenses: {
    houseRentOrFood: string;
    foodOrClothing: string;
    education: string;
    transport: string;
    medical: string;
    ownLoanInstallment: string;
    familyOtherLoans: string;
    utilityBills: string;
  };
  totalExpense: string;
  totalIncome: string;
  netSurplus: string;
  currentShareAmount: string;
  shareFourMonthsAgo: boolean;
  shareSixMonthsAgo: boolean;

  // 10 - 14 Request & disbursement preference
  requestedAmount: string;
  requestedAmountWords: string;
  loanPurpose: string;
  preferredInstallments: '36' | '48' | '60' | 'custom' | '';
  customInstallmentsNote: string;
  otherOrgLoan: {
    orgName: string;
    monthlyInstallment: string;
    outstandingBalance: string;
  };
  disbursementPreference: 'savings_transfer' | 'bank_check' | '';

  // Page 2: Family co-op memberships + Guarantors
  otherCoopRows: LoanFormOtherCoopRow[];
  guarantorRows: LoanFormGuarantorRow[];

  // Page 2: Office use sections
  officeSection: {
    irregularGuarantorNote: string;
    previousLoanRecord: string;
    familyLoanRepaymentStatus: string;
    policyComplianceNote: string;
    shareEligibleLoan: string;
    guarantorEligibleLoan: string;
    creditDeptComments: string;
    loanOfficerDate: string;

    committeeComments: string;
    committeeApprovedDate: string;
    committeeApprovedAmount: string;
    committeeMonthlyInstallment: string;
    committeeInstallmentCount: string;

    mgmtApprovedAmount: string;
    mgmtApprovedAmountWords: string;
    mgmtMeetingDate: string;
    mgmtMeetingType: 'executive' | 'joint' | 'special' | '';

    subCommitteeComments: string;
    subCommitteeApprovedDate: string;
    subCommitteeApprovedAmount: string;
    subCommitteeMonthlyInstallment: string;
    subCommitteeInstallmentCount: string;
  };
}

export function createBlankLoanFormData(): LoanApplicationFormData {
  return {
    organizationNameBn: 'সোমিটি অনলাইন কো-অপারেটিভ সোসাইটি লিঃ',
    organizationNameEn: 'SOMITY ONLINE CO-OPERATIVE SOCIETY LTD.',
    establishedAndReg: 'স্থাপিত: ২০২৪ খ্রীঃ; রেজিঃ নং- SOM-DH-2024/0912, সমবায় অধিদপ্তর অনুমোদিত',
    organizationAddressLine:
      'প্রধান কার্যালয়: সেন্ট্রাল প্লাজা, মতিঝিল বাণিজ্যিক এলাকা, ঢাকা-১০০০। মোবাইল: +৮৮০ ১৭০০-০০০০০০, E-mail: info@somityonline.com',
    serialNo: '',

    formNo: '',
    formFee: '',
    applicationDate: '',
    receiptNo: '',

    applicantName: '',
    memberNo: '',
    savingsAccountNo: '',
    fatherName: '',
    motherName: '',
    spouseName: '',
    age: '',
    dateOfBirth: '',
    village: '',
    postOffice: '',
    thana: '',
    district: '',
    religionOrCommunity: '',
    mobile: '',
    workplaceNameAddress: '',
    occupation: '',
    designationOrBranch: '',
    workplacePhone: '',
    ownLandAmount: '',
    kathaOrDecimal: '',

    incomeRows: [
      { sl: '১', name: 'নিজস্ব আয়', occupation: '', relation: 'নিজ', workplaceAddress: '', amount: '' },
      { sl: '২', name: 'পারিবারিক আয়', occupation: '', relation: '', workplaceAddress: '', amount: '' },
      { sl: '৩', name: '', occupation: '', relation: '', workplaceAddress: '', amount: '' },
    ],

    expenses: {
      houseRentOrFood: '',
      foodOrClothing: '',
      education: '',
      transport: '',
      medical: '',
      ownLoanInstallment: '',
      familyOtherLoans: '',
      utilityBills: '',
    },
    totalExpense: '',
    totalIncome: '',
    netSurplus: '',
    currentShareAmount: '',
    shareFourMonthsAgo: false,
    shareSixMonthsAgo: false,

    requestedAmount: '',
    requestedAmountWords: '',
    loanPurpose: '',
    preferredInstallments: '',
    customInstallmentsNote: '',
    otherOrgLoan: {
      orgName: '',
      monthlyInstallment: '',
      outstandingBalance: '',
    },
    disbursementPreference: '',

    otherCoopRows: [
      { sl: '১', societyNameAddress: '', memberNo: '', outstandingLoan: '', monthlyInstallment: '', societyPhone: '' },
      { sl: '২', societyNameAddress: '', memberNo: '', outstandingLoan: '', monthlyInstallment: '', societyPhone: '' },
      { sl: '৩', societyNameAddress: '', memberNo: '', outstandingLoan: '', monthlyInstallment: '', societyPhone: '' },
      { sl: '৪', societyNameAddress: '', memberNo: '', outstandingLoan: '', monthlyInstallment: '', societyPhone: '' },
      { sl: '১', societyNameAddress: '', memberNo: '', outstandingLoan: '', monthlyInstallment: '', societyPhone: '' },
      { sl: '২', societyNameAddress: '', memberNo: '', outstandingLoan: '', monthlyInstallment: '', societyPhone: '' },
      { sl: '৩', societyNameAddress: '', memberNo: '', outstandingLoan: '', monthlyInstallment: '', societyPhone: '' },
      { sl: '৪', societyNameAddress: '', memberNo: '', outstandingLoan: '', monthlyInstallment: '', societyPhone: '' },
    ],

    guarantorRows: [
      { sl: '১', name: '', memberNo: '', presentAddress: '', mobile: '', currentShare: '', outstandingLoan: '' },
      { sl: '২', name: '', memberNo: '', presentAddress: '', mobile: '', currentShare: '', outstandingLoan: '' },
      { sl: '৩', name: '', memberNo: '', presentAddress: '', mobile: '', currentShare: '', outstandingLoan: '' },
      { sl: '৪', name: '', memberNo: '', presentAddress: '', mobile: '', currentShare: '', outstandingLoan: '' },
      { sl: '৫', name: '', memberNo: '', presentAddress: '', mobile: '', currentShare: '', outstandingLoan: '' },
      { sl: '৬', name: '', memberNo: '', presentAddress: '', mobile: '', currentShare: '', outstandingLoan: '' },
    ],

    officeSection: {
      irregularGuarantorNote: '',
      previousLoanRecord: '',
      familyLoanRepaymentStatus: '',
      policyComplianceNote: '',
      shareEligibleLoan: '',
      guarantorEligibleLoan: '',
      creditDeptComments: '',
      loanOfficerDate: '',

      committeeComments: '',
      committeeApprovedDate: '',
      committeeApprovedAmount: '',
      committeeMonthlyInstallment: '',
      committeeInstallmentCount: '',

      mgmtApprovedAmount: '',
      mgmtApprovedAmountWords: '',
      mgmtMeetingDate: '',
      mgmtMeetingType: '',

      subCommitteeComments: '',
      subCommitteeApprovedDate: '',
      subCommitteeApprovedAmount: '',
      subCommitteeMonthlyInstallment: '',
      subCommitteeInstallmentCount: '',
    },
  };
}

export function numberToEnglishWords(num: number): string {
  if (!Number.isFinite(num) || num <= 0) return '';
  const n = Math.floor(num);
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (x: number): string => {
    if (x < 20) return ones[x];
    return `${tens[Math.floor(x / 10)]}${x % 10 ? ` ${ones[x % 10]}` : ''}`;
  };

  const parts: string[] = [];
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const hundred = Math.floor((n % 1000) / 100);
  const rest = n % 100;

  if (crore) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (hundred) parts.push(`${ones[hundred]} Hundred`);
  if (rest) parts.push(twoDigits(rest));

  return `${parts.join(' ')} Taka Only`;
}

function escapeHtml(val?: string | number | null): string {
  const s = val === undefined || val === null ? '' : String(val);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function valOrBlank(val?: string | number | null, fallback = '&nbsp;'): string {
  const clean = val === undefined || val === null ? '' : String(val).trim();
  return clean ? escapeHtml(clean) : fallback;
}

function checkMark(checked?: boolean): string {
  return `<span class="chk">${checked ? '✓' : '&nbsp;'}</span>`;
}

export function buildLoanApplicationFormHtml(
  data: LoanApplicationFormData,
  opts: { autoPrint?: boolean } = {}
): string {
  const incomeRowsHtml = data.incomeRows
    .map(
      (r) => `
      <tr>
        <td style="text-align:center;width:28px;font-weight:700;">${escapeHtml(r.sl)}</td>
        <td style="width:110px;">${escapeHtml(r.name)}</td>
        <td>${escapeHtml(r.occupation)}</td>
        <td style="text-align:center;width:58px;">${escapeHtml(r.relation)}</td>
        <td>${escapeHtml(r.workplaceAddress)}</td>
        <td style="text-align:right;width:85px;font-weight:600;">${escapeHtml(r.amount)}</td>
      </tr>`
    )
    .join('');

  const coopRowsHtml = data.otherCoopRows
    .map(
      (r) => `
      <tr>
        <td style="text-align:center;width:32px;font-weight:600;">${escapeHtml(r.sl)}</td>
        <td>${escapeHtml(r.societyNameAddress)}</td>
        <td style="width:76px;text-align:center;">${escapeHtml(r.memberNo)}</td>
        <td style="width:92px;text-align:right;">${escapeHtml(r.outstandingLoan)}</td>
        <td style="width:92px;text-align:right;">${escapeHtml(r.monthlyInstallment)}</td>
        <td style="width:100px;text-align:center;">${escapeHtml(r.societyPhone)}</td>
      </tr>`
    )
    .join('');

  const guarantorRowsHtml = data.guarantorRows
    .map(
      (g) => `
      <tr>
        <td style="text-align:center;width:28px;font-weight:600;">${escapeHtml(g.sl)}</td>
        <td style="width:125px;font-weight:600;">${escapeHtml(g.name)}</td>
        <td style="width:68px;text-align:center;font-family:monospace;">${escapeHtml(g.memberNo)}</td>
        <td>${escapeHtml(g.presentAddress)}</td>
        <td style="width:82px;text-align:center;">${escapeHtml(g.mobile)}</td>
        <td style="width:72px;text-align:right;">${escapeHtml(g.currentShare)}</td>
        <td style="width:76px;text-align:right;">${escapeHtml(g.outstandingLoan)}</td>
        <td style="width:82px;"></td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <title>ঋণের আবেদন পত্র — ${escapeHtml(data.serialNo || data.memberNo || data.organizationNameEn)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 9mm 10mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: 'Kohinoor Bangla', 'Bangla Sangam MN', 'Noto Sans Bengali', 'SolaimanLipi', -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 9.8px;
      line-height: 1.32;
    }
    .page-sheet {
      width: 190mm;
      min-height: 274mm;
      margin: 0 auto;
      padding: 2mm 3mm;
      position: relative;
      background: #ffffff;
      page-break-after: always;
    }
    .page-sheet:last-of-type {
      page-break-after: auto;
    }

    /* Header Section */
    .org-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 5px;
    }
    .crest-box {
      width: 56px;
      height: 56px;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .org-center {
      flex: 1;
      text-align: center;
    }
    .org-title-bn {
      font-size: 16.5px;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
      letter-spacing: 0.01em;
    }
    .org-title-en {
      font-size: 9.5px;
      font-weight: 800;
      letter-spacing: 0.06em;
      color: #1e293b;
      margin: 1px 0 0;
    }
    .org-sub {
      font-size: 8.4px;
      color: #334155;
      margin: 1px 0 0;
    }
    .form-pill {
      display: inline-block;
      margin-top: 5px;
      padding: 2.5px 18px;
      border: 1.8px solid #0f172a;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 800;
      background: #ffffff;
    }
    .serial-box {
      width: 96px;
      border: 1.2px solid #334155;
      padding: 4px 6px;
      text-align: center;
      flex-shrink: 0;
      border-radius: 3px;
    }
    .serial-box .lbl {
      font-size: 8.5px;
      font-weight: 700;
      display: block;
    }
    .serial-box .num {
      font-size: 11px;
      font-weight: 800;
      color: #dc2626;
      margin-top: 2px;
      min-height: 14px;
      display: block;
      font-family: monospace;
    }

    /* Field Lines */
    .meta-bar {
      display: grid;
      grid-template-columns: 1fr 1fr 1.25fr 1fr;
      gap: 10px;
      border-top: 1.4px solid #0f172a;
      border-bottom: 1.4px solid #0f172a;
      padding: 4px 2px;
      margin-bottom: 6px;
      font-size: 9.5px;
    }
    .frow {
      display: flex;
      align-items: baseline;
      gap: 5px;
      margin-bottom: 3.5px;
    }
    .fcol-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    .fcol-3 {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 10px;
    }
    .num-col {
      width: 18px;
      font-weight: 700;
      flex-shrink: 0;
    }
    .flabel {
      font-weight: 700;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .flabel-light {
      font-weight: 500;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .dotline {
      flex: 1;
      border-bottom: 1px dotted #475569;
      min-height: 13px;
      padding: 0 3px;
      font-weight: 600;
      color: #0f172a;
    }
    .dotline.solid {
      border-bottom: 1px solid #475569;
    }
    .chk {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 11px;
      height: 11px;
      border: 1.1px solid #0f172a;
      font-size: 8.5px;
      font-weight: 800;
      margin-right: 3px;
      vertical-align: middle;
    }

    /* Tables */
    table.form-tbl {
      width: 100%;
      border-collapse: collapse;
      margin: 4px 0 6px;
      font-size: 9px;
    }
    table.form-tbl th,
    table.form-tbl td {
      border: 1px solid #0f172a;
      padding: 3px 5px;
      vertical-align: middle;
    }
    table.form-tbl th {
      font-weight: 700;
      background: #f8fafc;
      text-align: center;
    }
    table.form-tbl td {
      height: 19px;
    }

    /* Summary Box under Expenses */
    .expense-summary-box {
      border: 1.2px solid #0f172a;
      padding: 5px 8px;
      margin: 5px 0 7px;
      background: #ffffff;
    }

    /* Signature Row */
    .sig-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      margin-top: 20px;
      padding: 0 12px;
    }
    .sig-item {
      width: 155px;
      text-align: center;
    }
    .sig-item .line {
      border-top: 1px solid #0f172a;
      padding-top: 3px;
      font-weight: 700;
      font-size: 9.5px;
    }
    .page-num {
      text-align: right;
      font-size: 9.5px;
      font-weight: 700;
      color: #475569;
      margin-top: 4px;
    }

    /* Page 2 Office Box */
    .sec-title-center {
      text-align: center;
      font-weight: 800;
      font-size: 10.2px;
      margin: 4px 0 3px;
    }
    .sec-title-underline {
      text-decoration: underline;
    }
    .pledge-text {
      font-size: 8.8px;
      text-align: justify;
      line-height: 1.38;
      margin: 3px 0 5px;
    }
    .office-outer {
      border: 1.6px solid #0f172a;
      margin-top: 6px;
    }
    .office-block {
      padding: 6px 8px;
      border-bottom: 1.2px solid #0f172a;
    }
    .office-block:last-child {
      border-bottom: none;
    }
    .office-heading {
      text-align: center;
      font-weight: 800;
      font-size: 9.8px;
      text-decoration: underline;
      margin-bottom: 4px;
    }
    .committee-sigs {
      display: flex;
      justify-content: space-between;
      margin-top: 16px;
      padding: 0 10px;
    }
    .committee-sigs span {
      border-top: 1px solid #0f172a;
      min-width: 72px;
      text-align: center;
      padding-top: 2px;
      font-weight: 700;
      font-size: 8.8px;
    }
  </style>
</head>
<body>

  <!-- ============================= PAGE 1 (১) ============================= -->
  <div class="page-sheet">
    <div class="org-header">
      <div class="crest-box">
        <svg viewBox="0 0 80 80" width="54" height="54" xmlns="http://www.w3.org/2000/svg">
          <circle cx="40" cy="40" r="36" fill="none" stroke="#0f172a" stroke-width="2.2"/>
          <circle cx="40" cy="40" r="31" fill="none" stroke="#0f172a" stroke-width="0.9"/>
          <path d="M40 16 L46 28 L59 30 L49 39 L52 52 L40 46 L28 52 L31 39 L21 30 L34 28 Z" fill="none" stroke="#0f172a" stroke-width="1.6"/>
          <text x="40" y="12.5" text-anchor="middle" font-size="6.5" font-weight="800" fill="#0f172a">ESTD 2024</text>
          <text x="40" y="68" text-anchor="middle" font-size="6" font-weight="700" fill="#0f172a">SOMITY ERP</text>
        </svg>
      </div>

      <div class="org-center">
        <h1 class="org-title-bn">${escapeHtml(data.organizationNameBn)}</h1>
        <div class="org-title-en">${escapeHtml(data.organizationNameEn)}</div>
        <div class="org-sub">${escapeHtml(data.establishedAndReg)}</div>
        <div class="org-sub">${escapeHtml(data.organizationAddressLine)}</div>
        <div class="form-pill">ঋণের আবেদন পত্র</div>
      </div>

      <div class="serial-box">
        <span class="lbl">ক্রমিক নং :</span>
        <span class="num">${escapeHtml(data.serialNo || '—')}</span>
      </div>
    </div>

    <!-- Meta Strip -->
    <div class="meta-bar">
      <div class="frow" style="margin:0;"><span class="flabel">ফর্ম নং :</span><span class="dotline">${valOrBlank(data.formNo)}</span></div>
      <div class="frow" style="margin:0;"><span class="flabel">টাকা :</span><span class="dotline">${valOrBlank(data.formFee)}</span></div>
      <div class="frow" style="margin:0;"><span class="flabel">তারিখ :</span><span class="dotline">${valOrBlank(data.applicationDate, 'DD/MM/YYYY')}</span></div>
      <div class="frow" style="margin:0;"><span class="flabel">প্রাপ্তি নং :</span><span class="dotline">${valOrBlank(data.receiptNo)}</span></div>
    </div>

    <!-- Sections 1 to 7 -->
    <div class="frow">
      <span class="num-col">১।</span>
      <span class="flabel" style="min-width:125px;">আবেদনকারীর নাম :</span>
      <span class="dotline">${valOrBlank(data.applicantName)}</span>
    </div>
    <div class="frow" style="padding-left:145px;">
      <span class="flabel-light">সদস্য নং :</span>
      <span class="dotline" style="max-width:155px;">${valOrBlank(data.memberNo)}</span>
      <span class="flabel-light" style="margin-left:12px;">সঞ্চয়ী হিঃ নং :</span>
      <span class="dotline">${valOrBlank(data.savingsAccountNo)}</span>
    </div>

    <div class="frow">
      <span class="num-col">২।</span>
      <span class="flabel" style="min-width:125px;">পিতার নাম :</span>
      <span class="dotline">${valOrBlank(data.fatherName)}</span>
    </div>

    <div class="frow">
      <span class="num-col">৩।</span>
      <span class="flabel" style="min-width:125px;">মাতার নাম :</span>
      <span class="dotline">${valOrBlank(data.motherName)}</span>
    </div>

    <div class="frow">
      <span class="num-col">৪।</span>
      <span class="flabel" style="min-width:125px;">স্বামী/স্ত্রীর নাম :</span>
      <span class="dotline">${valOrBlank(data.spouseName)}</span>
    </div>

    <div class="frow">
      <span class="num-col">৫।</span>
      <span class="flabel" style="min-width:125px;">বয়স :</span>
      <span class="dotline" style="max-width:160px;">${valOrBlank(data.age)}</span>
      <span class="flabel" style="margin-left:14px;">জন্ম তারিখ :</span>
      <span class="dotline">${valOrBlank(data.dateOfBirth)}</span>
    </div>

    <div class="frow">
      <span class="num-col">৬।</span>
      <span class="flabel" style="min-width:85px;">স্থায়ী ঠিকানা :</span>
      <span class="flabel-light">গ্রাম :</span>
      <span class="dotline">${valOrBlank(data.village)}</span>
      <span class="flabel-light" style="margin-left:6px;">পোঃ অঃ :</span>
      <span class="dotline">${valOrBlank(data.postOffice)}</span>
      <span class="flabel-light" style="margin-left:6px;">থানা :</span>
      <span class="dotline">${valOrBlank(data.thana)}</span>
    </div>
    <div class="frow" style="padding-left:23px;">
      <span class="flabel-light">জেলা :</span>
      <span class="dotline" style="max-width:130px;font-weight:700;">${valOrBlank(data.district)}</span>
      <span class="flabel-light" style="margin-left:10px;">ধর্ম/জাতি :</span>
      <span class="dotline" style="max-width:125px;">${valOrBlank(data.religionOrCommunity)}</span>
      <span class="flabel-light" style="margin-left:10px;">মোবাইল নং :</span>
      <span class="dotline">${valOrBlank(data.mobile)}</span>
    </div>

    <div class="frow">
      <span class="num-col">৭।</span>
      <span class="flabel" style="min-width:125px;">কর্মস্থলের নাম ও ঠিকানা :</span>
      <span class="dotline">${valOrBlank(data.workplaceNameAddress)}</span>
    </div>
    <div class="frow" style="padding-left:23px;">
      <span class="flabel-light">পেশা :</span>
      <span class="dotline">${valOrBlank(data.occupation)}</span>
      <span class="flabel-light" style="margin-left:8px;">পদবী/শাখা :</span>
      <span class="dotline">${valOrBlank(data.designationOrBranch)}</span>
      <span class="flabel-light" style="margin-left:8px;">কর্মস্থলের ফোন :</span>
      <span class="dotline">${valOrBlank(data.workplacePhone)}</span>
    </div>
    <div class="frow" style="padding-left:23px;">
      <span class="flabel-light">নিজস্ব জমির পরিমাণ :</span>
      <span class="dotline">${valOrBlank(data.ownLandAmount)}</span>
      <span class="flabel-light" style="margin-left:14px;">কাঠা/শতাংশ :</span>
      <span class="dotline">${valOrBlank(data.kathaOrDecimal)}</span>
    </div>

    <!-- Section 8: Income Table -->
    <div class="frow" style="margin-top:5px;margin-bottom:2px;">
      <span class="num-col">৮।</span>
      <span class="flabel">মালিকের আয়ের বিবরণ :</span>
    </div>
    <table class="form-tbl">
      <thead>
        <tr>
          <th style="width:28px;">ক্রম</th>
          <th style="width:110px;">নাম</th>
          <th>পেশা</th>
          <th style="width:58px;">সম্পর্ক</th>
          <th>কর্মস্থলের ঠিকানা</th>
          <th style="width:85px;">টাকা</th>
        </tr>
      </thead>
      <tbody>
        ${incomeRowsHtml}
      </tbody>
    </table>

    <!-- Section 9: Monthly Expenses -->
    <div class="frow" style="margin-top:4px;margin-bottom:2px;">
      <span class="num-col">৯।</span>
      <span class="flabel">মাসিক ব্যয়ের বিবরণ :</span>
    </div>
    <div class="fcol-2" style="padding-left:4px;">
      <div>
        <div class="frow"><span class="flabel-light">(১) ঘরভাড়া/খাদ্য :</span><span class="dotline">${valOrBlank(data.expenses.houseRentOrFood)}</span></div>
        <div class="frow"><span class="flabel-light">(২) খাবার/কাপড় :</span><span class="dotline">${valOrBlank(data.expenses.foodOrClothing)}</span></div>
        <div class="frow"><span class="flabel-light">(৩) শিক্ষা :</span><span class="dotline">${valOrBlank(data.expenses.education)}</span></div>
        <div class="frow"><span class="flabel-light">(৪) যাতায়াত :</span><span class="dotline">${valOrBlank(data.expenses.transport)}</span></div>
      </div>
      <div>
        <div class="frow"><span class="flabel-light">(৫) চিকিৎসা :</span><span class="dotline">${valOrBlank(data.expenses.medical)}</span></div>
        <div class="frow"><span class="flabel-light">(৬) ঋণের কিস্তি (নিজের) :</span><span class="dotline">${valOrBlank(data.expenses.ownLoanInstallment)}</span></div>
        <div class="frow"><span class="flabel-light">পরিবারের অন্যান্য ঋণ :</span><span class="dotline">${valOrBlank(data.expenses.familyOtherLoans)}</span></div>
        <div class="frow"><span class="flabel-light">(৭) বিদ্যুৎ, গ্যাস, মোবাইল ইত্যাদি :</span><span class="dotline">${valOrBlank(data.expenses.utilityBills)}</span></div>
      </div>
    </div>

    <!-- Expense & Net Income Summary Box -->
    <div class="expense-summary-box">
      <div class="frow">
        <span class="flabel">মোট ব্যয় :</span>
        <span class="dotline">${valOrBlank(data.totalExpense)}</span>
      </div>
      <div class="fcol-2">
        <div class="frow"><span class="flabel-light">মোট আয় :</span><span class="dotline">${valOrBlank(data.totalIncome)}</span></div>
        <div class="frow"><span class="flabel-light">বাদ মোট ব্যয় :</span><span class="dotline">${valOrBlank(data.totalExpense)}</span></div>
      </div>
      <div class="frow">
        <span class="flabel">= নিট আয় / উদ্বৃত্ত আয় :</span>
        <span class="dotline">${valOrBlank(data.netSurplus)}</span>
      </div>
      <div class="frow" style="margin-bottom:0;margin-top:3px;">
        <span class="flabel-light">বর্তমান শেয়ার / সঞ্চয় :</span>
        <span class="dotline" style="max-width:110px;">${valOrBlank(data.currentShareAmount)}</span>
        <span style="margin-right:18px;font-weight:700;">টাকা</span>
        <span style="margin-right:18px;">${checkMark(data.shareFourMonthsAgo)} ৪ মাস পূর্বের শেয়ার</span>
        <span>${checkMark(data.shareSixMonthsAgo)} ৬ মাস পূর্বের শেয়ার</span>
      </div>
    </div>

    <!-- Sections 10 to 14 -->
    <div class="frow">
      <span class="num-col" style="width:22px;">১০।</span>
      <span class="flabel">আবেদনকৃত ঋণের পরিমাণ :</span>
      <span class="dotline" style="max-width:130px;font-weight:800;">${valOrBlank(data.requestedAmount)}</span>
      <span style="color:#475569;font-weight:700;margin-right:6px;">টাকা (অংকে)</span>
      <span class="flabel-light">(কথায়):</span>
      <span class="dotline">${valOrBlank(data.requestedAmountWords)}</span>
    </div>

    <div class="frow">
      <span class="num-col" style="width:22px;">১১।</span>
      <span class="flabel">ঋণ গ্রহণের উদ্দেশ্য :</span>
      <span class="dotline">${valOrBlank(data.loanPurpose)}</span>
    </div>

    <div class="frow">
      <span class="num-col" style="width:22px;">১২।</span>
      <span class="flabel">ঋণ সর্বোচ্চ কত কিস্তিতে পরিশোধ করতে চান?</span>
      <span style="margin-left:10px;">${checkMark(data.preferredInstallments === '36')} ৩৬ কিস্তিতে</span>
      <span style="margin-left:14px;">${checkMark(data.preferredInstallments === '48')} ৪৮ কিস্তিতে</span>
      <span style="margin-left:14px;">${checkMark(data.preferredInstallments === '60')} ৬০ কিস্তিতে</span>
      ${data.customInstallmentsNote ? `<span style="margin-left:10px;font-weight:700;">[${escapeHtml(data.customInstallmentsNote)}]</span>` : ''}
    </div>

    <div class="frow" style="margin-bottom:2px;">
      <span class="num-col" style="width:22px;">১৩।</span>
      <span class="flabel">অন্য কোন সংস্থা বা ক্রেডিট ইউনিয়ন থেকে ঋণ গ্রহণ করে থাকলে তার বিবরণ :</span>
    </div>
    <div class="frow" style="padding-left:24px;">
      <span class="flabel-light">(১) সংস্থা/ব্যাংক/ক্রেডিট ইউনিয়ন-এর নাম :</span>
      <span class="dotline">${valOrBlank(data.otherOrgLoan.orgName)}</span>
    </div>
    <div class="fcol-2" style="padding-left:24px;">
      <div class="frow"><span class="flabel-light">(২) মাসিক কিস্তি :</span><span class="dotline">${valOrBlank(data.otherOrgLoan.monthlyInstallment)}</span></div>
      <div class="frow"><span class="flabel-light">(৩) বকেয়া ঋণের স্থিতি :</span><span class="dotline">${valOrBlank(data.otherOrgLoan.outstandingBalance)}</span></div>
    </div>

    <div class="frow" style="margin-top:4px;">
      <span class="num-col" style="width:22px;">১৪।</span>
      <span class="flabel">অনুমোদিত ঋণের টাকা কিভাবে গ্রহণ করতে চান?</span>
      <span style="margin-left:12px;">${checkMark(data.disbursementPreference === 'savings_transfer')} সঞ্চয়ী হিসাবে স্থানান্তরের মাধ্যমে</span>
      <span style="margin-left:16px;">${checkMark(data.disbursementPreference === 'bank_check')} ব্যাংক চেক / নগদ</span>
    </div>

    <div class="sig-row">
      <div class="sig-item"><div class="line">তারিখ</div></div>
      <div class="sig-item"><div class="line">আবেদনকারীর স্বাক্ষর</div></div>
    </div>
    <div class="page-num">(১)</div>
  </div>

  <!-- ============================= PAGE 2 (২) ============================= -->
  <div class="page-sheet">
    <div class="sec-title-center">
      আপনি এবং আপনার পরিবারের যে সকল সদস্য/সদস্যা অন্য যে সকল সমিতিতে সদস্য/সদস্যা আছেন তাদের বিবরণ (অবশ্যই দিতে হবে)
    </div>
    <table class="form-tbl">
      <thead>
        <tr>
          <th style="width:32px;">ক্রঃ<br/>নং</th>
          <th>সমিতির নাম ও ঠিকানা</th>
          <th style="width:76px;">সদস্য নং</th>
          <th style="width:92px;">বর্তমান বকেয়া ঋণ</th>
          <th style="width:92px;">মাসিক কিস্তির পরিমাণ</th>
          <th style="width:100px;">সমিতির ফোন নম্বর</th>
        </tr>
      </thead>
      <tbody>
        ${coopRowsHtml}
      </tbody>
    </table>

    <div class="sec-title-center sec-title-underline" style="margin-top:7px;">
      জামিনদারদের অঙ্গীকার পত্র ও জামিনদের পূর্ণ বিবরণ
    </div>
    <p class="pledge-text">
      আমরা নিম্ন স্বাক্ষরকারীগণ যৌথভাবে এবং পৃথকভাবে উক্ত আবেদনের ঋণ সঠিকভাবে প্রদানের জন্য জামিন হলাম। উক্ত ঋণ সম্পূর্ণ পরিশোধ না হওয়া পর্যন্ত ক্রেডিট ইউনিয়ন / সমিতির অন্য সমস্ত সুবিধা এবং ভবিষ্যৎ আমানত জমা রাখা সাপেক্ষে এবং আমানত উক্ত ঋণ খেলাপ বা ঋণ পরিশোধে ব্যর্থ হলে আমাদের ব্যক্তিগত জামানত থেকে সমিতির একচ্ছত্র ক্ষমতা এবং উক্ত খেলাপী ঋণ সমন্বয় করার ক্ষমতা ও স্বজ্ঞানে এই আবেদন পত্রে স্বাক্ষর প্রদান করলাম।
    </p>

    <table class="form-tbl">
      <thead>
        <tr>
          <th style="width:28px;">ক্রঃ<br/>নং</th>
          <th style="width:125px;">জামিনদারের নাম</th>
          <th style="width:68px;">সদস্য নং</th>
          <th>বর্তমান ঠিকানা</th>
          <th style="width:82px;">মোবাইল/ফোন নং</th>
          <th style="width:72px;">বর্তমান শেয়ার</th>
          <th style="width:76px;">বর্তমান বকেয়া ঋণ</th>
          <th style="width:82px;">জামিনদারের স্বাক্ষর</th>
        </tr>
      </thead>
      <tbody>
        ${guarantorRowsHtml}
      </tbody>
    </table>

    <!-- Office Use Outer Box -->
    <div class="office-outer">
      <!-- Block 1: Loan Department -->
      <div class="office-block">
        <div class="office-heading">ঋণ বিভাগ কর্তৃক পূরণীয় (অফিস)</div>
        <div class="frow">
          <span class="flabel-light" style="min-width:215px;">১। নিম্ন জামিনদারগণের জামিনদার অনিয়মিত :</span>
          <span class="dotline">${valOrBlank(data.officeSection.irregularGuarantorNote)}</span>
        </div>
        <div class="frow">
          <span class="flabel-light" style="min-width:215px;">২। পূর্ব ঋণের রেকর্ড :</span>
          <span class="dotline">${valOrBlank(data.officeSection.previousLoanRecord)}</span>
        </div>
        <div class="frow">
          <span class="flabel-light" style="min-width:215px;">৩। পরিবার ভুক্ত সদস্যদের বর্তমান ঋণ পরিশোধ :</span>
          <span class="dotline">${valOrBlank(data.officeSection.familyLoanRepaymentStatus)}</span>
        </div>
        <div class="frow">
          <span class="flabel-light" style="min-width:215px;">৪। ঋণ নীতিমালা হুবহু ভাবে অনুসরণ করে আবেদন করা :</span>
          <span class="dotline">${valOrBlank(data.officeSection.policyComplianceNote)}</span>
        </div>
        <div class="fcol-2" style="margin-top:3px;">
          <div class="frow">
            <span class="flabel-light">১। শেয়ার অনুযায়ী প্রাপ্য ঋণ :</span>
            <span class="dotline">${valOrBlank(data.officeSection.shareEligibleLoan)}</span>
            <span style="color:#475569;font-weight:700;">টাকা</span>
          </div>
          <div class="frow">
            <span class="flabel-light">২। জামিন অনুযায়ী প্রাপ্য ঋণ :</span>
            <span class="dotline">${valOrBlank(data.officeSection.guarantorEligibleLoan)}</span>
            <span style="color:#475569;font-weight:700;">টাকা</span>
          </div>
        </div>
        <div class="frow" style="margin-top:2px;">
          <span class="flabel">ঋণ বিভাগীয় মন্তব্য :</span>
          <span class="dotline">${valOrBlank(data.officeSection.creditDeptComments)}</span>
        </div>
        <div class="frow"><span class="dotline" style="min-height:11px;">&nbsp;</span></div>
        <div class="sig-row" style="margin-top:16px;padding:0 2px;">
          <div><strong>তারিখ :</strong> ${valOrBlank(data.officeSection.loanOfficerDate, '.......................')}</div>
          <div class="sig-item" style="width:140px;"><div class="line">লোন অফিসারের স্বাক্ষর</div></div>
        </div>
      </div>

      <!-- Block 2: Loan Committee -->
      <div class="office-block">
        <div class="office-heading">ঋণদান পরিষদ কর্তৃক ঋণ মঞ্জুর ও মন্তব্য</div>
        <div class="frow">
          <span class="flabel-light">মন্তব্য :</span>
          <span class="dotline">${valOrBlank(data.officeSection.committeeComments)}</span>
        </div>
        <div class="fcol-2">
          <div class="frow">
            <span class="flabel-light">ঋণ অনুমোদনের তারিখ :</span>
            <span class="dotline">${valOrBlank(data.officeSection.committeeApprovedDate)}</span>
          </div>
          <div class="frow">
            <span class="flabel-light">অনুমোদিত ঋণের পরিমাণ :</span>
            <span class="dotline">${valOrBlank(data.officeSection.committeeApprovedAmount)}</span>
            <span style="color:#475569;font-weight:700;">টাকা</span>
          </div>
        </div>
        <div class="fcol-2">
          <div class="frow">
            <span class="flabel-light">মাসিক কিস্তির পরিমাণ :</span>
            <span class="dotline">${valOrBlank(data.officeSection.committeeMonthlyInstallment)}</span>
          </div>
          <div class="frow">
            <span class="dotline" style="max-width:70px;text-align:center;">${valOrBlank(data.officeSection.committeeInstallmentCount)}</span>
            <span class="flabel-light">টি সমান কিস্তিতে প্রদেয়।</span>
          </div>
        </div>
        <div class="committee-sigs">
          <span>চেয়ারম্যান</span>
          <span>সদস্য</span>
          <span>সেক্রেটারি</span>
        </div>
      </div>

      <!-- Block 3: Management Committee -->
      <div class="office-block">
        <div class="office-heading">ব্যবস্থাপনা কমিটি কর্তৃক ঋণ অনুমোদন ও মন্তব্য</div>
        <div class="frow">
          <span class="flabel-light">অনুমোদিত ঋণের পরিমাণ :</span>
          <span class="dotline" style="max-width:120px;">${valOrBlank(data.officeSection.mgmtApprovedAmount)}</span>
          <span style="color:#475569;font-weight:700;margin-right:8px;">টাকা (অংকে)</span>
          <span class="flabel-light">কথায়</span>
          <span class="dotline">${valOrBlank(data.officeSection.mgmtApprovedAmountWords)}</span>
        </div>
        <div class="frow" style="margin-top:2px;">
          <span class="flabel-light">অনুমোদন সভার তারিখ :</span>
          <span class="dotline" style="max-width:140px;">${valOrBlank(data.officeSection.mgmtMeetingDate)}</span>
          <span style="margin-left:14px;">${checkMark(data.officeSection.mgmtMeetingType === 'executive')} ব্যবস্থাপনা কমিটির সভা</span>
          <span style="margin-left:14px;">${checkMark(data.officeSection.mgmtMeetingType === 'joint')} যৌথ</span>
          <span style="margin-left:14px;">${checkMark(data.officeSection.mgmtMeetingType === 'special')} বিশেষ সভা</span>
        </div>
        <div class="committee-sigs">
          <span>চেয়ারম্যান</span>
          <span>সেক্রেটারি</span>
          <span>ম্যানেজার/ট্রেজারার</span>
          <span>ডিরেক্টর</span>
        </div>
      </div>

      <!-- Block 4: Sub Committee -->
      <div class="office-block">
        <div class="office-heading">উপ কমিটি কর্তৃক ঋণ মঞ্জুর ও মন্তব্য</div>
        <div class="frow">
          <span class="flabel-light">মন্তব্য :</span>
          <span class="dotline">${valOrBlank(data.officeSection.subCommitteeComments)}</span>
        </div>
        <div class="fcol-2">
          <div class="frow">
            <span class="flabel-light">ঋণ অনুমোদনের তারিখ :</span>
            <span class="dotline">${valOrBlank(data.officeSection.subCommitteeApprovedDate)}</span>
          </div>
          <div class="frow">
            <span class="flabel-light">অনুমোদিত ঋণের পরিমাণ :</span>
            <span class="dotline">${valOrBlank(data.officeSection.subCommitteeApprovedAmount)}</span>
            <span style="color:#475569;font-weight:700;">টাকা</span>
          </div>
        </div>
        <div class="fcol-2">
          <div class="frow">
            <span class="flabel-light">মাসিক কিস্তির পরিমাণ :</span>
            <span class="dotline">${valOrBlank(data.officeSection.subCommitteeMonthlyInstallment)}</span>
          </div>
          <div class="frow">
            <span class="dotline" style="max-width:70px;text-align:center;">${valOrBlank(data.officeSection.subCommitteeInstallmentCount)}</span>
            <span class="flabel-light">টি সমকিস্তিতে প্রদেয়।</span>
          </div>
        </div>
        <div class="committee-sigs">
          <span>চেয়ারম্যান</span>
          <span>সদস্য</span>
          <span>সেক্রেটারি</span>
        </div>
      </div>
    </div>

    <div class="page-num">(২)</div>
  </div>
  ${opts.autoPrint ? `<script>window.onload = function() { setTimeout(function() { window.focus(); window.print(); }, 250); };</script>` : ''}
</body>
</html>`;
}
