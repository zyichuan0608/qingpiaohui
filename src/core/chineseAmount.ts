const CN_NUMS = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'];
const CN_INT_RADICE = ['', '拾', '佰', '仟'];
const CN_INT_UNITS = ['', '万', '亿', '兆'];
const CN_DEC_UNITS = ['角', '分'];

/**
 * Convert numeric RMB amount to formal Chinese financial uppercase wording.
 */
export function toChineseUppercaseAmount(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) {
    return '零元整';
  }
  const totalCents = Math.round(amount * 100);
  if (totalCents === 0) {
    return '零元整';
  }

  const intPart = Math.floor(totalCents / 100);
  const decPart = totalCents % 100;
  let chineseStr = '';

  if (intPart > 0) {
    const intStr = String(intPart);
    let zeroCount = 0;
    const len = intStr.length;
    for (let i = 0; i < len; i += 1) {
      const n = Number(intStr[i]);
      const p = len - i - 1;
      const q = Math.floor(p / 4);
      const m = p % 4;
      if (n === 0) {
        zeroCount += 1;
      } else {
        if (zeroCount > 0) {
          chineseStr += CN_NUMS[0];
        }
        zeroCount = 0;
        chineseStr += CN_NUMS[n] + CN_INT_RADICE[m];
      }
      if (m === 0 && zeroCount < 4) {
        chineseStr += CN_INT_UNITS[q];
      }
    }
    chineseStr += '元';
  }

  if (decPart === 0) {
    return `${chineseStr}整`;
  }

  const jiao = Math.floor(decPart / 10);
  const fen = decPart % 10;

  if (jiao > 0) {
    chineseStr += `${CN_NUMS[jiao]}${CN_DEC_UNITS[0]}`;
  } else if (intPart > 0 && fen > 0) {
    chineseStr += '零';
  }

  if (fen > 0) {
    chineseStr += `${CN_NUMS[fen]}${CN_DEC_UNITS[1]}`;
  } else if (intPart > 0) {
    chineseStr += '整';
  }

  return chineseStr;
}

const DIGIT_MAP: Record<string, number> = {
  零: 0,
  〇: 0,
  壹: 1,
  贰: 2,
  貳: 2,
  叁: 3,
  參: 3,
  肆: 4,
  伍: 5,
  陆: 6,
  陸: 6,
  柒: 7,
  捌: 8,
  玖: 9,
};

const SMALL_UNIT_MAP: Record<string, number> = {
  拾: 10,
  佰: 100,
  仟: 1000,
};

function parseChineseSection(sec: string): number {
  let total = 0;
  let num = 0;
  for (const ch of sec) {
    if (ch in DIGIT_MAP) {
      num = DIGIT_MAP[ch];
    } else if (ch in SMALL_UNIT_MAP) {
      const unit = SMALL_UNIT_MAP[ch];
      total += (num === 0 && unit === 10 ? 1 : num) * unit;
      num = 0;
    }
  }
  return total + num;
}

/**
 * Parse Chinese uppercase financial RMB text (e.g. 柒仟陆佰零肆元伍角) into numeric RMB.
 */
export function parseChineseUppercaseAmount(raw: string): number | null {
  const cleaned = raw.replace(/\s+/g, '').replace(/圆/g, '元').replace(/正/g, '整');
  if (!cleaned || !/[零壹贰貳叁參肆伍陆陸柒捌玖拾佰仟万亿]/.test(cleaned)) {
    return null;
  }

  const yuanIdx = cleaned.indexOf('元');
  const intStr = yuanIdx >= 0 ? cleaned.slice(0, yuanIdx) : cleaned.replace(/[角分整].*$/, '');
  const decStr = yuanIdx >= 0 ? cleaned.slice(yuanIdx + 1) : '';

  let intVal = 0;
  if (intStr) {
    let rest = intStr;
    const yiIdx = rest.indexOf('亿');
    if (yiIdx >= 0) {
      intVal += parseChineseSection(rest.slice(0, yiIdx)) * 100_000_000;
      rest = rest.slice(yiIdx + 1);
    }
    const wanIdx = rest.indexOf('万');
    if (wanIdx >= 0) {
      intVal += parseChineseSection(rest.slice(0, wanIdx)) * 10_000;
      rest = rest.slice(wanIdx + 1);
    }
    if (rest) {
      intVal += parseChineseSection(rest);
    }
  }

  let decVal = 0;
  if (decStr) {
    const jiaoM = decStr.match(/([零壹贰貳叁參肆伍陆陸柒捌玖])角/);
    const fenM = decStr.match(/([零壹贰貳叁參肆伍陆陸柒捌玖])分/);
    if (jiaoM && jiaoM[1] in DIGIT_MAP) {
      decVal += DIGIT_MAP[jiaoM[1]] * 0.1;
    }
    if (fenM && fenM[1] in DIGIT_MAP) {
      decVal += DIGIT_MAP[fenM[1]] * 0.01;
    }
  }

  const result = Math.round((intVal + decVal) * 100) / 100;
  return Number.isFinite(result) && result >= 0 ? result : null;
}
