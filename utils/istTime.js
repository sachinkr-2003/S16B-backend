/**
 * Asia/Kolkata (IST = UTC+05:30) helpers matching Carbon::now('Asia/Kolkata').
 */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export const getIstNow = (date = new Date()) => new Date(date.getTime() + IST_OFFSET_MS);

export const getIstParts = (date = new Date()) => {
  const ist = getIstNow(date);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  const hours = ist.getUTCHours();
  const minutes = ist.getUTCMinutes();
  const seconds = ist.getUTCSeconds();
  const ymd = `${year}${month}${day}`;
  const dateStr = `${year}-${month}-${day}`;
  const secondsSinceMidnight = hours * 3600 + minutes * 60 + seconds;
  return { ist, year, month, day, hours, minutes, seconds, ymd, dateStr, secondsSinceMidnight };
};

export const istDateTimeToUtc = (dateStr, slotTimeStr) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const match = String(slotTimeStr).trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return new Date();
  let hr = Number(match[1]);
  const min = Number(match[2]);
  const ampm = match[3].toUpperCase();
  if (ampm === 'PM' && hr < 12) hr += 12;
  if (ampm === 'AM' && hr === 12) hr = 0;
  const utcMs = Date.UTC(y, m - 1, d, hr, min, 0) - IST_OFFSET_MS;
  return new Date(utcMs);
};

export const istMidnightUtc = (dateStr) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - IST_OFFSET_MS);
};

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export const crc32 = (str) => {
  let crc = 0 ^ -1;
  for (let i = 0; i < str.length; i += 1) {
    let c = (crc ^ str.charCodeAt(i)) & 0xff;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ -1) >>> 0;
};
