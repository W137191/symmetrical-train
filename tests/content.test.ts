import { describe, expect, it } from 'vitest';
import { DOCUMENTS } from '../src/content/documents';
import { EPITAPHS } from '../src/content/epitaphs';
import { LEVELS } from '../src/config';

// 硬约束：不得出现真实国名、地名、年份、人名、历史事件、政治符号、感叹号。
// 测试用白名单式检查：禁止 19xx/20xx 年份、禁用标志词、感叹号。
const BANNED = [
  '中国', '美国', '日本', '德国', '法国', '英国', '苏联', '俄国',
  '北京', '上海', '广州', '深圳', '东京', '莫斯科', '华盛顿',
];

describe('文案约束', () => {
  it('三份文书与三条殉职文案均无感叹号', () => {
    for (const text of [...DOCUMENTS, ...EPITAPHS]) {
      expect(text).not.toMatch(/[!！]/);
    }
  });

  it('无真实国名、地名、年份与人名标记', () => {
    for (const text of [...DOCUMENTS, ...EPITAPHS]) {
      for (const word of BANNED) expect(text).not.toContain(word);
      expect(text).not.toMatch(/\b(19|20)\d{2}\b/);
    }
  });

  it('第 3 班文书字数 ≤ 15', () => {
    expect([...DOCUMENTS[2]].length).toBeLessThanOrEqual(15);
  });

  it('文书长度递减，与关卡 docLen 一致', () => {
    expect(DOCUMENTS[0].length).toBeGreaterThan(DOCUMENTS[1].length);
    expect(DOCUMENTS[1].length).toBeGreaterThan(DOCUMENTS[2].length);
    expect(LEVELS.map((l) => l.docLen)).toEqual([80, 40, 15]);
  });

  it('殉职文案为三条', () => {
    expect(EPITAPHS).toHaveLength(3);
  });
});
