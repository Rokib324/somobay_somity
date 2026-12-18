/**
 * qrcode.ts — Zero-dependency standard ISO/IEC 18004 QR Code SVG generator (Byte mode, ECC Level M).
 * Produces crisp, scannable offline SVG QR codes for Member ID Cards and Payment Receipts.
 */

// GF(256) exp/log tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: number[], eccLen: number): number[] {
  const gen = rsGeneratorPoly(eccLen);
  const res = new Array(data.length + eccLen).fill(0);
  for (let i = 0; i < data.length; i++) res[i] = data[i];
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

// QR Version table for ECC Level M (1-10)
// [version, size, totalCodewords, eccPerBlock, numBlocksGroup1, dataPerBlockGroup1, numBlocksGroup2, dataPerBlockGroup2, alignCenters[]]
const VERSION_TABLE: Array<[number, number, number, number, number, number, number, number, number[]]> = [
  [1,  21,  26, 10, 1, 16, 0,  0, []],
  [2,  25,  44, 16, 1, 28, 0,  0, [6, 18]],
  [3,  29,  70, 26, 1, 44, 0,  0, [6, 22]],
  [4,  33, 100, 18, 2, 32, 0,  0, [6, 26]],
  [5,  37, 134, 24, 2, 43, 0,  0, [6, 30]],
  [6,  41, 172, 16, 4, 27, 0,  0, [6, 34]],
  [7,  45, 196, 18, 4, 31, 0,  0, [6, 22, 38]],
  [8,  49, 242, 22, 2, 38, 2, 39, [6, 24, 42]],
  [9,  53, 292, 22, 3, 36, 2, 37, [6, 26, 46]],
  [10, 57, 346, 26, 4, 43, 1, 44, [6, 28, 50]],
];

function getVersionSpec(byteLen: number) {
  for (const spec of VERSION_TABLE) {
    const capacityBytes = spec[4] * spec[5] + spec[6] * spec[7];
    // Byte mode overhead: 4-bit mode + (8 or 16 bit count) -> 2 bytes for v1-9, 3 bytes for v10
    const headerBytes = spec[0] >= 10 ? 3 : 2;
    if (byteLen + headerBytes <= capacityBytes) {
      return spec;
    }
  }
  return VERSION_TABLE[VERSION_TABLE.length - 1];
}

function encodeDataBits(bytes: Uint8Array, version: number, dataCapacityBytes: number): number[] {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  // Mode: Byte (0100)
  pushBits(0b0100, 4);
  const countBits = version >= 10 ? 16 : 8;
  const maxBytes = dataCapacityBytes - (version >= 10 ? 3 : 2);
  const payload = bytes.slice(0, Math.max(0, maxBytes));
  pushBits(payload.length, countBits);
  for (const b of payload) pushBits(b, 8);

  const totalBits = dataCapacityBytes * 8;
  const terminator = Math.min(4, totalBits - bits.length);
  for (let i = 0; i < terminator; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (bits.length < totalBits) {
    pushBits(padBytes[padIdx % 2], 8);
    padIdx++;
  }

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i + b];
    codewords.push(byte);
  }
  return codewords;
}

function buildMatrix(text: string): { size: number; matrix: number[][] } {
  const utf8 = new TextEncoder().encode(text);
  const [version, size, , eccPerBlock, b1, d1, b2, d2, alignCenters] = getVersionSpec(utf8.length);
  const dataCap = b1 * d1 + b2 * d2;
  const dataCodewords = encodeDataBits(utf8, version, dataCap);

  // Split into blocks and compute ECC
  const dataBlocks: number[][] = [];
  const eccBlocks: number[][] = [];
  let offset = 0;
  for (let i = 0; i < b1; i++) {
    const blk = dataCodewords.slice(offset, offset + d1);
    offset += d1;
    dataBlocks.push(blk);
    eccBlocks.push(rsComputeEcc(blk, eccPerBlock));
  }
  for (let i = 0; i < b2; i++) {
    const blk = dataCodewords.slice(offset, offset + d2);
    offset += d2;
    dataBlocks.push(blk);
    eccBlocks.push(rsComputeEcc(blk, eccPerBlock));
  }

  // Interleave
  const finalCodewords: number[] = [];
  const maxD = Math.max(d1, d2);
  for (let c = 0; c < maxD; c++) {
    for (const blk of dataBlocks) {
      if (c < blk.length) finalCodewords.push(blk[c]);
    }
  }
  for (let c = 0; c < eccPerBlock; c++) {
    for (const blk of eccBlocks) {
      if (c < blk.length) finalCodewords.push(blk[c]);
    }
  }

  // Matrix: -1 = empty, 0 = light, 1 = dark
  const mat: number[][] = Array.from({ length: size }, () => new Array(size).fill(-1));
  const isFunction: boolean[][] = Array.from({ length: size }, () => new Array(size).fill(false));

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      mat[r][c] = dark ? 1 : 0;
      isFunction[r][c] = true;
    }
  };

  // Finder patterns + separators
  const drawFinder = (row: number, col: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = row + dr;
        const c = col + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        const inSep = dr === -1 || dr === 7 || dc === -1 || dc === 7;
        setFunc(r, c, !inSep && (inBorder || inCenter));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  if (alignCenters.length > 0) {
    for (const r of alignCenters) {
      for (const c of alignCenters) {
        if (isFunction[r][c]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
            setFunc(r + dr, c + dc, dark);
          }
        }
      }
    }
  }

  // Dark module & reserve format info strips
  setFunc(size - 8, 8, true);
  for (let i = 0; i < 9; i++) {
    if (!isFunction[8][i]) setFunc(8, i, false);
    if (!isFunction[i][8]) setFunc(i, 8, false);
  }
  for (let i = 0; i < 8; i++) {
    if (!isFunction[8][size - 1 - i]) setFunc(8, size - 1 - i, false);
    if (!isFunction[size - 1 - i][8]) setFunc(size - 1 - i, 8, false);
  }

  // Version info (versions >= 7)
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
    const vBits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, dark);
      setFunc(b, a, dark);
    }
  }

  // Place data bits in zig-zag
  const bitStream: number[] = [];
  for (const cw of finalCodewords) {
    for (let b = 7; b >= 0; b--) bitStream.push((cw >> b) & 1);
  }

  let bitIdx = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const col = right - j;
        const upward = ((right + 1) & 2) === 0;
        const row = upward ? size - 1 - vert : vert;
        if (!isFunction[row][col]) {
          const bit = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
          // Apply Mask 0: (row + col) % 2 === 0
          const masked = bit ^ ((row + col) % 2 === 0 ? 1 : 0);
          mat[row][col] = masked;
        }
      }
    }
  }

  // Format information for ECC Level M (00) + Mask 0 (000) -> data = 00000
  // Format string (ECC M = 0, Mask 0 = 0): 101010000010010
  const formatData = (0 << 3) | 0; // ECC M = 00, Mask 0 = 000
  let rem = formatData;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
  const formatBits = ((formatData << 10) | rem) ^ 0x5412;

  for (let i = 0; i < 15; i++) {
    const dark = ((formatBits >> i) & 1) === 1;
    // Around top-left
    if (i < 6) mat[8][i] = dark ? 1 : 0;
    else if (i < 8) mat[8][i + 1] = dark ? 1 : 0;
    else mat[14 - i][8] = dark ? 1 : 0;

    // Split top-right & bottom-left
    if (i < 8) mat[size - 1 - i][8] = dark ? 1 : 0;
    else mat[8][size - 15 + i] = dark ? 1 : 0;
  }

  return { size, matrix: mat };
}

/** Generate a standalone crisp SVG string for the QR code. */
export function generateQrCodeSvg(
  text: string,
  options: { sizePx?: number; darkColor?: string; lightColor?: string; quietZone?: number } = {}
): string {
  const { sizePx = 88, darkColor = '#0f172a', lightColor = '#ffffff', quietZone = 2 } = options;
  const { size, matrix } = buildMatrix(text);
  const viewSize = size + quietZone * 2;
  const rects: string[] = [];

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r][c] === 1) {
        rects.push(`<rect x="${c + quietZone}" y="${r + quietZone}" width="1" height="1" fill="${darkColor}"/>`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="${viewSize}" height="${viewSize}" fill="${lightColor}"/>${rects.join('')}</svg>`;
}

/** Generate a data URI for `<img src="...">` compatibility in both React UI and print popups. */
export function generateQrCodeDataUrl(
  text: string,
  options?: { sizePx?: number; darkColor?: string; lightColor?: string; quietZone?: number }
): string {
  const svg = generateQrCodeSvg(text, options);
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
