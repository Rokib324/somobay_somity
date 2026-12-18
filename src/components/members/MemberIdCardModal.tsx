'use client';

import React, { useMemo } from 'react';
import { Modal } from '@/components/ui/Modal';
import { generateQrCodeDataUrl } from '@/lib/qrcode';

interface MemberForCard {
  _id?: string;
  accountNo: string;
  name: string;
  mobile: string;
  nid: string;
  birthId?: string;
  category: string;
  branch: string;
  joinDate?: string | Date;
  address?: string;
  presentAddress?: string;
  photo?: string;
  signature?: string;
  fatherName?: string;
  motherName?: string;
  bloodGroup?: string;
}

interface MemberIdCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  member: MemberForCard | null;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const SHARED_ID_CARD_CSS = `
  .somity-id-sheet {
    display: flex;
    flex-wrap: nowrap;
    justify-content: center;
    align-items: flex-start;
    gap: 10mm;
    width: 100%;
    box-sizing: border-box;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  }
  .somity-id-card {
    width: 68mm;
    height: 106mm;
    background: #ffffff;
    border: 0.4mm solid #cbd5e1;
    border-radius: 3.5mm;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    box-sizing: border-box;
    page-break-inside: avoid;
    break-inside: avoid;
    flex-shrink: 0;
    position: relative;
    color: #0f172a;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .somity-card-header {
    background: linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%);
    color: #ffffff;
    padding: 3.8mm 3mm 3.2mm;
    text-align: center;
    border-bottom: 0.8mm solid #f59e0b;
  }
  .somity-org-title {
    font-size: 9.5pt;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    margin: 0;
    line-height: 1.15;
  }
  .somity-org-sub {
    font-size: 6.5pt;
    color: #dbeafe;
    margin: 1mm 0 0;
    font-weight: 500;
  }
  .somity-front-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 3.5mm 4mm 2mm;
    min-height: 0;
  }
  .somity-photo-ring {
    width: 23mm;
    height: 23mm;
    border-radius: 50%;
    border: 0.8mm solid #2563eb;
    background: #f1f5f9;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 16pt;
    font-weight: 800;
    color: #1d4ed8;
    flex-shrink: 0;
  }
  .somity-photo-ring img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .somity-member-name {
    font-size: 11pt;
    font-weight: 800;
    color: #0f172a;
    text-align: center;
    margin: 2.2mm 0 0.5mm;
    line-height: 1.2;
    max-width: 100%;
    word-break: break-word;
  }
  .somity-member-id {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 8.5pt;
    font-weight: 700;
    color: #1d4ed8;
    letter-spacing: 0.03em;
  }
  .somity-category-pill {
    display: inline-block;
    margin-top: 1.2mm;
    padding: 0.6mm 2.5mm;
    background: #eff6ff;
    border: 0.3mm solid #bfdbfe;
    color: #1d4ed8;
    border-radius: 999px;
    font-size: 6.8pt;
    font-weight: 700;
  }
  .somity-info-list {
    width: 100%;
    margin-top: 2.8mm;
    padding-top: 2.2mm;
    border-top: 0.3mm solid #e2e8f0;
    font-size: 7.5pt;
    line-height: 1.35;
  }
  .somity-info-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 2mm;
    padding: 0.7mm 0;
    border-bottom: 0.25mm dashed #f1f5f9;
  }
  .somity-info-label {
    color: #64748b;
    font-weight: 600;
    flex-shrink: 0;
  }
  .somity-info-val {
    color: #0f172a;
    font-weight: 700;
    text-align: right;
    word-break: break-word;
  }
  .somity-front-footer {
    background: #f8fafc;
    border-top: 0.3mm solid #e2e8f0;
    padding: 2.5mm 4mm 2.8mm;
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 3mm;
  }
  .somity-sig-block {
    text-align: center;
    width: 26mm;
  }
  .somity-sig-box {
    height: 6.5mm;
    border-bottom: 0.3mm solid #94a3b8;
    margin-bottom: 0.8mm;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  .somity-sig-box img {
    max-height: 6mm;
    max-width: 100%;
    object-fit: contain;
    display: block;
  }
  .somity-sig-label {
    font-size: 6pt;
    color: #64748b;
    font-weight: 600;
  }
  .somity-back-body {
    flex: 1;
    padding: 3.8mm 4.2mm;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: 0;
  }
  .somity-back-header {
    border-bottom: 0.3mm solid #e2e8f0;
    padding-bottom: 2mm;
    text-align: center;
  }
  .somity-back-title {
    font-size: 8.5pt;
    font-weight: 800;
    color: #1e293b;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin: 0;
  }
  .somity-back-sub {
    font-size: 6.5pt;
    color: #64748b;
    margin: 0.6mm 0 0;
  }
  .somity-back-meta {
    margin-top: 2.5mm;
    display: flex;
    flex-direction: column;
    gap: 1.8mm;
    font-size: 7.4pt;
  }
  .somity-meta-label {
    font-size: 6pt;
    font-weight: 700;
    text-transform: uppercase;
    color: #64748b;
    display: block;
  }
  .somity-meta-val {
    font-weight: 700;
    color: #0f172a;
    line-height: 1.28;
    display: block;
  }
  .somity-notice-box {
    margin-top: 2.5mm;
    padding: 2mm 2.5mm;
    background: #fffbeb;
    border: 0.3mm solid #fde68a;
    border-radius: 2mm;
    font-size: 6.4pt;
    color: #78350f;
    line-height: 1.35;
  }
  .somity-qr-section {
    border-top: 0.3mm solid #e2e8f0;
    padding-top: 2.5mm;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 3mm;
  }
  .somity-qr-frame {
    width: 19mm;
    height: 19mm;
    border: 0.3mm solid #cbd5e1;
    border-radius: 1.5mm;
    padding: 1mm;
    background: #ffffff;
    box-sizing: border-box;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .somity-qr-frame img {
    width: 100%;
    height: 100%;
    display: block;
  }
  .somity-qr-meta {
    flex: 1;
    text-align: right;
    font-size: 6.5pt;
    color: #475569;
    line-height: 1.35;
  }
`;

export function MemberIdCardModal({ isOpen, onClose, member }: MemberIdCardModalProps) {
  const qrPayload = useMemo(() => {
    if (!member) return '';
    return `SOMITY|ID:${member.accountNo}|NAME:${member.name}|NID:${member.nid || member.birthId || ''}|MOB:${member.mobile}|BR:${member.branch}`;
  }, [member]);

  const qrDataUrl = useMemo(() => {
    if (!qrPayload) return '';
    return generateQrCodeDataUrl(qrPayload, { sizePx: 120, quietZone: 2 });
  }, [qrPayload]);

  if (!member) return null;

  const displayAddress = member.presentAddress || member.address || '';
  const displayJoinDate = member.joinDate
    ? new Date(member.joinDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    : 'Verified Member';
  const idNumber = member.nid || member.birthId || 'N/A';

  const handlePrint = () => {
    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) {
      alert('Please allow popups to print ID card');
      return;
    }

    const frontPhotoHtml = member.photo
      ? `<img src="${escapeHtml(member.photo)}" alt="${escapeHtml(member.name)}" />`
      : escapeHtml(member.name.slice(0, 2).toUpperCase());

    const signatureHtml = member.signature
      ? `<img src="${escapeHtml(member.signature)}" alt="Member Signature" />`
      : `<span style="font-family:Georgia,serif;font-style:italic;font-size:7.5pt;color:#1e3a8a;">${escapeHtml(member.name.split(' ')[0])}</span>`;

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Member ID Card - ${escapeHtml(member.accountNo)}</title>
          <style>
            @page {
              size: A4 portrait;
              margin: 12mm;
            }
            html, body {
              margin: 0;
              padding: 0;
              background: #ffffff;
            }
            body {
              padding: 6mm;
              display: flex;
              flex-direction: column;
              align-items: center;
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            }
            .somity-print-caption {
              font-size: 8pt;
              color: #64748b;
              margin-bottom: 5mm;
              text-align: center;
            }
            ${SHARED_ID_CARD_CSS}
            @media print {
              body { padding: 0; }
              .somity-print-caption { display: none; }
            }
          </style>
        </head>
        <body>
          <div class="somity-print-caption">
            Official Member Identity Card (${escapeHtml(member.name)} — ${escapeHtml(member.accountNo)}) • Cut along outer borders
          </div>
          <div class="somity-id-sheet">
            <div class="somity-id-card">
              <div class="somity-card-header">
                <h4 class="somity-org-title">SOMITY ONLINE COOPERATIVE</h4>
                <p class="somity-org-sub">Govt. Reg # SOM-DH-2024/0912</p>
              </div>
              <div class="somity-front-body">
                <div class="somity-photo-ring">${frontPhotoHtml}</div>
                <h3 class="somity-member-name">${escapeHtml(member.name)}</h3>
                <div class="somity-member-id">${escapeHtml(member.accountNo)}</div>
                <span class="somity-category-pill">${escapeHtml(member.category)}</span>
                <div class="somity-info-list">
                  <div class="somity-info-row"><span class="somity-info-label">Branch</span><span class="somity-info-val">${escapeHtml(member.branch)}</span></div>
                  <div class="somity-info-row"><span class="somity-info-label">Mobile</span><span class="somity-info-val">${escapeHtml(member.mobile)}</span></div>
                  <div class="somity-info-row"><span class="somity-info-label">NID / ID</span><span class="somity-info-val" style="font-family:monospace;">${escapeHtml(idNumber)}</span></div>
                  <div class="somity-info-row" style="border-bottom:none;"><span class="somity-info-label">Joined</span><span class="somity-info-val">${escapeHtml(displayJoinDate)}</span></div>
                </div>
              </div>
              <div class="somity-front-footer">
                <div class="somity-sig-block">
                  <div class="somity-sig-box">${signatureHtml}</div>
                  <div class="somity-sig-label">Member Signature</div>
                </div>
                <div class="somity-sig-block">
                  <div class="somity-sig-box" style="font-family:monospace;font-size:6.5pt;font-weight:800;color:#047857;">VERIFIED</div>
                  <div class="somity-sig-label">Authorized Officer</div>
                </div>
              </div>
            </div>

            <div class="somity-id-card">
              <div class="somity-card-header" style="padding:2.8mm 3mm;">
                <h4 class="somity-org-title" style="font-size:8.5pt;">MEMBER VERIFICATION</h4>
                <p class="somity-org-sub">Somity Online Cooperative Society Ltd.</p>
              </div>
              <div class="somity-back-body">
                <div>
                  <div class="somity-back-header">
                    <h4 class="somity-back-title">Identity &amp; Emergency Terms</h4>
                    <p class="somity-back-sub">Official Society Membership Record</p>
                  </div>
                  <div class="somity-back-meta">
                    ${member.fatherName ? `<div><span class="somity-meta-label">Father's Name</span><span class="somity-meta-val">${escapeHtml(member.fatherName)}</span></div>` : ''}
                    ${member.motherName ? `<div><span class="somity-meta-label">Mother's Name</span><span class="somity-meta-val">${escapeHtml(member.motherName)}</span></div>` : ''}
                    ${displayAddress ? `<div><span class="somity-meta-label">Address</span><span class="somity-meta-val" style="font-size:6.8pt;font-weight:600;">${escapeHtml(displayAddress)}</span></div>` : ''}
                  </div>
                  <div class="somity-notice-box">
                    <strong>Notice:</strong> This identity card remains the property of Somity Online Cooperative Society. If found, return to any branch office or call <strong>+880 1700-000000</strong>.
                  </div>
                </div>

                <div class="somity-qr-section">
                  <div class="somity-qr-frame">
                    <img src="${qrDataUrl}" alt="Member QR Code" />
                  </div>
                  <div class="somity-qr-meta">
                    <div style="font-weight:800;color:#0f172a;font-family:monospace;font-size:7.5pt;">${escapeHtml(member.accountNo)}</div>
                    <div>Scan QR to verify authentic cooperative membership</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <script>
            (function() {
              function triggerPrint() {
                setTimeout(function() {
                  window.focus();
                  window.print();
                }, 150);
              }
              window.onafterprint = function() { window.close(); };
              var imgs = Array.prototype.slice.call(document.images || []);
              if (imgs.length === 0) { triggerPrint(); return; }
              var loaded = 0;
              function done() { loaded++; if (loaded >= imgs.length) triggerPrint(); }
              imgs.forEach(function(img) {
                if (img.complete) { done(); }
                else { img.onload = done; img.onerror = done; }
              });
            })();
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Member Official Identification Card"
      footer={
        <div className="flex justify-between items-center w-full">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 text-slate-700 font-medium rounded-lg text-xs hover:bg-slate-200"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-sm"
          >
            <i className="fa-solid fa-print"></i>
            Print ID Card (Front &amp; Back)
          </button>
        </div>
      }
    >
      <style dangerouslySetInnerHTML={{ __html: SHARED_ID_CARD_CSS }} />
      <div className="flex flex-col items-center">
        <p className="text-xs text-slate-500 mb-3 text-center">
          Exact-scale preview ({member.accountNo}) — Front and Back print side-by-side cleanly on A4 without clipping.
        </p>

        <div className="overflow-x-auto w-full flex justify-center py-2">
          <div className="somity-id-sheet" style={{ width: 'auto', flexWrap: 'wrap' }}>
            {/* Card Front */}
            <div className="somity-id-card shadow-md">
              <div className="somity-card-header">
                <h4 className="somity-org-title">SOMITY ONLINE COOPERATIVE</h4>
                <p className="somity-org-sub">Govt. Reg # SOM-DH-2024/0912</p>
              </div>
              <div className="somity-front-body">
                <div className="somity-photo-ring">
                  {member.photo ? (
                    <img src={member.photo} alt={member.name} />
                  ) : (
                    member.name.slice(0, 2).toUpperCase()
                  )}
                </div>
                <h3 className="somity-member-name">{member.name}</h3>
                <div className="somity-member-id">{member.accountNo}</div>
                <span className="somity-category-pill">{member.category}</span>

                <div className="somity-info-list">
                  <div className="somity-info-row">
                    <span className="somity-info-label">Branch</span>
                    <span className="somity-info-val">{member.branch}</span>
                  </div>
                  <div className="somity-info-row">
                    <span className="somity-info-label">Mobile</span>
                    <span className="somity-info-val">{member.mobile}</span>
                  </div>
                  <div className="somity-info-row">
                    <span className="somity-info-label">NID / ID</span>
                    <span className="somity-info-val font-mono">{idNumber}</span>
                  </div>
                  <div className="somity-info-row" style={{ borderBottom: 'none' }}>
                    <span className="somity-info-label">Joined</span>
                    <span className="somity-info-val">{displayJoinDate}</span>
                  </div>
                </div>
              </div>

              <div className="somity-front-footer">
                <div className="somity-sig-block">
                  <div className="somity-sig-box">
                    {member.signature ? (
                      <img src={member.signature} alt="Member Signature" />
                    ) : (
                      <span className="font-serif italic text-[10px] text-blue-900">
                        {member.name.split(' ')[0]}
                      </span>
                    )}
                  </div>
                  <span className="somity-sig-label">Member Signature</span>
                </div>
                <div className="somity-sig-block">
                  <div className="somity-sig-box font-mono text-[9px] font-extrabold text-emerald-700">
                    VERIFIED
                  </div>
                  <span className="somity-sig-label">Authorized Officer</span>
                </div>
              </div>
            </div>

            {/* Card Back */}
            <div className="somity-id-card shadow-md">
              <div className="somity-card-header" style={{ padding: '2.8mm 3mm' }}>
                <h4 className="somity-org-title" style={{ fontSize: '8.5pt' }}>MEMBER VERIFICATION</h4>
                <p className="somity-org-sub">Somity Online Cooperative Society Ltd.</p>
              </div>
              <div className="somity-back-body">
                <div>
                  <div className="somity-back-header">
                    <h4 className="somity-back-title">Identity &amp; Emergency Terms</h4>
                    <p className="somity-back-sub">Official Society Membership Record</p>
                  </div>

                  <div className="somity-back-meta">
                    {member.fatherName && (
                      <div>
                        <span className="somity-meta-label">Father&apos;s Name</span>
                        <span className="somity-meta-val">{member.fatherName}</span>
                      </div>
                    )}
                    {member.motherName && (
                      <div>
                        <span className="somity-meta-label">Mother&apos;s Name</span>
                        <span className="somity-meta-val">{member.motherName}</span>
                      </div>
                    )}
                    {displayAddress && (
                      <div>
                        <span className="somity-meta-label">Address</span>
                        <span className="somity-meta-val" style={{ fontSize: '6.8pt', fontWeight: 600 }}>
                          {displayAddress}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="somity-notice-box">
                    <strong>Notice:</strong> This identity card remains the property of Somity Online Cooperative Society. If found, return to any branch office or call <strong>+880 1700-000000</strong>.
                  </div>
                </div>

                <div className="somity-qr-section">
                  <div className="somity-qr-frame">
                    <img src={qrDataUrl} alt={`QR verification for ${member.accountNo}`} />
                  </div>
                  <div className="somity-qr-meta">
                    <div className="font-extrabold text-slate-900 font-mono text-[10px]">{member.accountNo}</div>
                    <div>Scan QR to verify authentic cooperative membership</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
