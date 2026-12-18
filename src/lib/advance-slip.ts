/**
 * advance-slip.ts — Printable Official Advance Collection Receipt Slip (Loan + Savings + DPS)
 * preserving principal vs interest separation and independent paid-up dates per account.
 */
import { generateQrCodeDataUrl } from '@/lib/qrcode';

export interface AdvanceSlipItemData {
  category: 'Loan' | 'Savings' | 'DPS';
  accountNo: string;
  accountTitle: string;
  installmentFrequency: string;
  installmentAmount: number;
  paymentAmount: number;
  principalPortion?: number;
  interestPortion?: number;
  installmentsCovered: number;
  durationLabel: string;
  advanceStartDate: string | Date;
  previousPaidUpDate?: string | Date;
  newPaidUpDate: string | Date;
  nextDueDate: string | Date;
  previousBalanceOrDue: number;
  newBalanceOrDue: number;
}

export interface AdvanceReceiptData {
  receiptNo: string;
  memberName: string;
  memberAccountNo: string;
  memberMobile?: string;
  branch: string;
  collectionDate: string | Date;
  collectorName: string;
  paymentMethod: string;
  paymentReference?: string;
  accountsCount: number;
  totalAmount: number;
  loanTotalAmount: number;
  savingsTotalAmount: number;
  dpsTotalAmount: number;
  items: AdvanceSlipItemData[];
  notes?: string;
}

export function printAdvanceCollectionSlip(receipt: AdvanceReceiptData): void {
  const printWindow = window.open('', '_blank', 'width=880,height=740');
  if (!printWindow) {
    alert('Please allow popups to print the Advance Collection Receipt.');
    return;
  }

  const dt = new Date(receipt.collectionDate);
  const qrUrl = generateQrCodeDataUrl(
    `SOMITY|ADV:${receipt.receiptNo}|MEM:${receipt.memberAccountNo}|AMT:${receipt.totalAmount}|DT:${dt.toISOString()}`,
    { sizePx: 90, quietZone: 2 }
  );

  const rowsHtml = receipt.items
    .map(
      (item) => `
      <tr>
        <td>
          <strong>${item.category}</strong> — ${item.accountTitle}<br/>
          <span style="font-family:monospace;color:#475569;font-size:10px;">${item.accountNo} (${item.installmentFrequency})</span>
        </td>
        <td>
          ${new Date(item.advanceStartDate).toLocaleDateString()} → <strong>${new Date(item.newPaidUpDate).toLocaleDateString()}</strong><br/>
          <span style="font-size:10px;color:#047857;">Covered: ${item.durationLabel} • Next Due: ${new Date(item.nextDueDate).toLocaleDateString()}</span>
        </td>
        <td class="right">
          ${
            item.category === 'Loan'
              ? `P: ৳${(item.principalPortion || 0).toLocaleString()}<br/><span style="color:#b45309;font-size:10px;">I: ৳${(item.interestPortion || 0).toLocaleString()}</span>`
              : `<span style="color:#64748b;font-size:10px;">Bal: ৳${item.newBalanceOrDue.toLocaleString()}</span>`
          }
        </td>
        <td class="right"><strong>৳ ${item.paymentAmount.toLocaleString()}</strong></td>
      </tr>
    `
    )
    .join('');

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>Advance Collection Receipt - ${receipt.receiptNo}</title>
        <style>
          @page { size: A4 portrait; margin: 13mm; }
          body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; font-size: 11px; margin: 0; }
          .slip { border: 1.5px solid #1d4ed8; border-radius: 10px; padding: 18px; max-width: 720px; margin: 0 auto; }
          .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1d4ed8; padding-bottom: 10px; margin-bottom: 14px; }
          h1 { margin: 0; font-size: 18px; color: #1e3a8a; }
          .receipt-box { background: #eff6ff; border: 1px solid #93c5fd; border-radius: 6px; padding: 6px 12px; text-align: right; }
          .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; }
          .box { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 9px 11px; }
          .row { display: flex; justify-content: space-between; padding: 2px 0; }
          .lbl { color: #64748b; }
          .val { font-weight: 700; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
          th { background: #1e3a8a; color: #fff; padding: 7px 8px; text-align: left; font-size: 10px; }
          td { border: 1px solid #cbd5e1; padding: 6px 8px; vertical-align: top; }
          .right { text-align: right; }
          .total-bar { background: #eff6ff; border: 1px solid #93c5fd; border-radius: 8px; padding: 10px 14px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
          .footer { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 22px; }
          .sig-line { border-top: 1px solid #475569; width: 150px; text-align: center; padding-top: 4px; font-size: 10px; color: #475569; }
        </style>
      </head>
      <body>
        <div class="slip">
          <div class="top">
            <div>
              <h1>SOMITY ONLINE COOPERATIVE SOCIETY</h1>
              <div style="color:#475569;font-size:10px;">${receipt.branch} • Multi-Account Advance Collection Receipt</div>
            </div>
            <div class="receipt-box">
              <div style="font-size:9px;color:#1e40af;font-weight:700;">ADVANCE RECEIPT NO</div>
              <div style="font-family:monospace;font-size:13px;font-weight:900;color:#1e3a8a;">${receipt.receiptNo}</div>
            </div>
          </div>

          <div class="grid">
            <div class="box">
              <div class="row"><span class="lbl">Member Name:</span><span class="val">${receipt.memberName}</span></div>
              <div class="row"><span class="lbl">Member ID:</span><span class="val" style="font-family:monospace;">${receipt.memberAccountNo}</span></div>
              <div class="row"><span class="lbl">Mobile:</span><span class="val">${receipt.memberMobile || 'N/A'}</span></div>
            </div>
            <div class="box">
              <div class="row"><span class="lbl">Collection Date &amp; Time:</span><span class="val">${dt.toLocaleDateString()} ${dt.toLocaleTimeString()}</span></div>
              <div class="row"><span class="lbl">Collector Name:</span><span class="val">${receipt.collectorName}</span></div>
              <div class="row"><span class="lbl">Payment Method:</span><span class="val">${receipt.paymentMethod}${receipt.paymentReference ? ` (${receipt.paymentReference})` : ''}</span></div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th>Account Details</th>
                <th>Advance Coverage Period &amp; Next Due</th>
                <th class="right">Split / Updated Bal</th>
                <th class="right">Payment (৳)</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>

          <div class="total-bar">
            <div style="font-size:10px;color:#1e3a8a;">
              <strong>CATEGORY SUMMARY (${receipt.accountsCount} ACCOUNT${receipt.accountsCount === 1 ? '' : 'S'}):</strong>
              Loan: ৳${receipt.loanTotalAmount.toLocaleString()} • Savings: ৳${receipt.savingsTotalAmount.toLocaleString()} • DPS: ৳${receipt.dpsTotalAmount.toLocaleString()}
            </div>
            <div style="font-size:19px;font-weight:900;color:#1e3a8a;font-family:monospace;">
              TOTAL: ৳ ${receipt.totalAmount.toLocaleString()}
            </div>
          </div>

          ${receipt.notes ? `<p style="font-size:10px;color:#475569;margin:0 0 8px;"><strong>Notes:</strong> ${receipt.notes}</p>` : ''}

          <div class="footer">
            <div class="sig-line">Member Signature</div>
            <div class="sig-line">Collector (${receipt.collectorName})</div>
            <div style="text-align:center;">
              <img src="${qrUrl}" alt="Verification QR" style="width:72px;height:72px;border:1px solid #cbd5e1;padding:2px;border-radius:4px;" />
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
