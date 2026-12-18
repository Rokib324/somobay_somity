/**
 * withdrawal-slip.ts — Shared printable Withdrawal Requisition & Payment Voucher renderer.
 * Distinguishes unapproved Pending requisitions from Approved & Paid disbursements cleanly.
 */
import { generateQrCodeDataUrl } from '@/lib/qrcode';

export interface PrintableWithdrawalSlipData {
  requestNo: string;
  memberName: string;
  memberAccountNo: string;
  accountNo: string;
  schemeType: string;
  amount: number;
  availableBalance: number;
  minRequiredBalance?: number;
  remainingBalance?: number;
  paymentMethod?: string;
  paymentReference?: string;
  reason: string;
  appliedBy: string;
  date: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Cancelled' | string;
  approvedBy?: string;
  approvalDate?: string;
  rejectionReason?: string;
  cancelledBy?: string;
  cancelledAt?: string;
  branch?: string;
}

export function printWithdrawalSlip(w: PrintableWithdrawalSlipData): void {
  const printWindow = window.open('', '_blank', 'width=780,height=660');
  if (!printWindow) {
    alert('Please allow popups to print the Withdrawal Slip.');
    return;
  }

  const remaining =
    typeof w.remainingBalance === 'number'
      ? w.remainingBalance
      : Math.max(0, (w.availableBalance || 0) - (w.amount || 0));

  const isPaid = w.status === 'Approved';
  const statusBanner =
    w.status === 'Approved'
      ? { label: 'APPROVED & DISBURSED VOUCHER', bg: '#ecfdf5', border: '#34d399', text: '#065f46' }
      : w.status === 'Pending'
      ? { label: 'PENDING APPROVAL — REQUISITION ONLY (UNPAID)', bg: '#fffbeb', border: '#fbbf24', text: '#92400e' }
      : w.status === 'Cancelled'
      ? { label: 'CANCELLED REQUISITION', bg: '#f1f5f9', border: '#94a3b8', text: '#334155' }
      : { label: 'REJECTED REQUISITION', bg: '#fff1f2', border: '#fda4af', text: '#9f1239' };

  const qrUrl = generateQrCodeDataUrl(
    `SOMITY|WR:${w.requestNo}|MEM:${w.memberAccountNo}|ACC:${w.accountNo}|AMT:${w.amount}|ST:${w.status}`,
    { sizePx: 88, quietZone: 2 }
  );

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>Withdrawal Slip - ${w.requestNo}</title>
        <style>
          @page { size: A4 portrait; margin: 14mm; }
          body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; font-size: 11.5px; margin: 0; }
          .slip { border: 1.5px solid #e11d48; border-radius: 10px; padding: 18px; max-width: 660px; margin: 0 auto; }
          .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #e11d48; padding-bottom: 10px; margin-bottom: 12px; }
          h1 { margin: 0; font-size: 18px; color: #9f1239; }
          .status-pill { padding: 7px 12px; border-radius: 6px; font-weight: 800; font-size: 10.5px; text-align: center; margin-bottom: 14px; border: 1px solid ${statusBanner.border}; background: ${statusBanner.bg}; color: ${statusBanner.text}; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
          td { padding: 6px 8px; border-bottom: 1px dashed #e2e8f0; }
          .lbl { color: #64748b; width: 38%; }
          .val { font-weight: 700; color: #0f172a; }
          .calc-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 14px; }
          .calc-box { border: 1px solid #cbd5e1; background: #f8fafc; border-radius: 8px; padding: 9px 12px; }
          .calc-box .t { font-size: 9.5px; color: #64748b; text-transform: uppercase; font-weight: 700; }
          .calc-box .v { font-size: 15px; font-weight: 900; font-family: monospace; margin-top: 2px; }
          .sig-row { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 28px; }
          .sig-line { border-top: 1px solid #475569; width: 145px; text-align: center; padding-top: 4px; font-size: 10px; color: #475569; }
        </style>
      </head>
      <body>
        <div class="slip">
          <div class="top">
            <div>
              <h1>SOMITY ONLINE COOPERATIVE SOCIETY</h1>
              <div style="color:#475569;font-size:10px;">${w.branch || 'Main Branch'} • Savings Withdrawal ${isPaid ? 'Payment Voucher' : 'Requisition Slip'}</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:9px;color:#64748b;font-weight:700;">REQUISITION NO</div>
              <div style="font-family:monospace;font-size:14px;font-weight:900;color:#9f1239;">${w.requestNo}</div>
            </div>
          </div>

          <div class="status-pill">${statusBanner.label}</div>

          <div class="calc-grid">
            <div class="calc-box">
              <div class="t">${isPaid ? 'Previous Balance' : 'Current Balance'}</div>
              <div class="v">৳ ${(w.availableBalance || 0).toLocaleString()}</div>
            </div>
            <div class="calc-box" style="border-color:#fda4af;background:#fff1f2;">
              <div class="t" style="color:#be123c;">Withdrawal Amount</div>
              <div class="v" style="color:#e11d48;">৳ ${(w.amount || 0).toLocaleString()}</div>
            </div>
            <div class="calc-box" style="border-color:#6ee7b7;background:#ecfdf5;">
              <div class="t" style="color:#047857;">${isPaid ? 'Updated Balance' : 'Projected Remaining'}</div>
              <div class="v" style="color:#065f46;">৳ ${remaining.toLocaleString()}</div>
            </div>
          </div>

          <table>
            <tr><td class="lbl">Member Name &amp; ID</td><td class="val">${w.memberName} (${w.memberAccountNo})</td></tr>
            <tr><td class="lbl">Savings Account &amp; Type</td><td class="val">${w.accountNo} — ${w.schemeType}</td></tr>
            <tr><td class="lbl">Payment Method</td><td class="val">${w.paymentMethod || 'Cash'}${w.paymentReference ? ` (Ref: ${w.paymentReference})` : ''}</td></tr>
            <tr><td class="lbl">Minimum Required Balance</td><td class="val">৳ ${(w.minRequiredBalance ?? 0).toLocaleString()}</td></tr>
            <tr><td class="lbl">Withdrawal Reason</td><td class="val">${w.reason}</td></tr>
            <tr><td class="lbl">Requested By &amp; Date</td><td class="val">${w.appliedBy} • ${new Date(w.date).toLocaleString()}</td></tr>
            ${w.approvedBy ? `<tr><td class="lbl">Decision By</td><td class="val">${w.approvedBy} ${w.approvalDate ? `(${new Date(w.approvalDate).toLocaleString()})` : ''}</td></tr>` : ''}
            ${w.rejectionReason ? `<tr><td class="lbl">Remarks / Reason</td><td class="val">${w.rejectionReason}</td></tr>` : ''}
          </table>

          <div class="sig-row">
            <div class="sig-line">Member Signature</div>
            <div class="sig-line">Prepared By (${w.appliedBy})</div>
            <div class="sig-line">${isPaid ? 'Authorized & Paid By' : 'Approval Authority'}</div>
            <div style="text-align:center;">
              <img src="${qrUrl}" alt="Verification QR" style="width:68px;height:68px;border:1px solid #cbd5e1;padding:2px;border-radius:4px;" />
            </div>
          </div>
        </div>
        <script>
          (function() {
            function go() { setTimeout(function() { window.focus(); window.print(); }, 150); }
            window.onafterprint = function() { window.close(); };
            var imgs = Array.prototype.slice.call(document.images || []);
            if (!imgs.length) return go();
            var n = 0;
            imgs.forEach(function(img) {
              if (img.complete) { n++; if (n >= imgs.length) go(); }
              else { img.onload = img.onerror = function() { n++; if (n >= imgs.length) go(); }; }
            });
          })();
        </script>
      </body>
    </html>
  `);
  printWindow.document.close();
}
