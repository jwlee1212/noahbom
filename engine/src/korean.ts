/** 조사 붙이기. 마지막 글자의 받침으로 고른다. */

// 영 일 이 삼 사 오 육 칠 팔 구
const DIGIT_BATCHIM = [true, true, false, true, false, false, true, true, true, false];
const DIGIT_RIEUL = [false, true, false, false, false, false, false, true, true, false];

/** 단위는 읽는 소리로 본다: cm(센티미터)·mm(밀리미터)·m(미터)는 받침 없음. */
const UNIT_VOWEL = /\d\s*(cm|mm|km|m)$/i;

function lastSound(word: string): { batchim: boolean; rieul: boolean } {
  if (UNIT_VOWEL.test(word)) return { batchim: false, rieul: false };
  for (let i = word.length - 1; i >= 0; i--) {
    const code = word.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const jong = (code - 0xac00) % 28;
      return { batchim: jong !== 0, rieul: jong === 8 };
    }
    if (code >= 48 && code <= 57) {
      const d = code - 48;
      return { batchim: DIGIT_BATCHIM[d]!, rieul: DIGIT_RIEUL[d]! };
    }
    const ch = word[i]!.toLowerCase();
    if (ch >= 'a' && ch <= 'z') {
      return { batchim: 'lmnr'.includes(ch), rieul: ch === 'l' };
    }
  }
  return { batchim: false, rieul: false };
}

export type JosaPair = '과/와' | '이/가' | '을/를' | '은/는' | '으로/로' | '이에요/예요';

export function withJosa(word: string, pair: JosaPair): string {
  const { batchim, rieul } = lastSound(word);
  const [withB, withoutB] = pair.split('/') as [string, string];
  if (pair === '으로/로') return word + (batchim && !rieul ? withB : withoutB);
  return word + (batchim ? withB : withoutB);
}
