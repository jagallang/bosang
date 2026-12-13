import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { investmentReturn, maxBidFor } from '../site/lib/auctionCalc.mjs';
import { checkWarnings } from '../site/lib/auctionWarnings.mjs';

const ontology = JSON.parse(readFileSync(new URL('../content/info/ontology.json', import.meta.url)));

test('수익 계산: 취득세·기타비용·양도세 반영, 연환산', () => {
  const r = investmentReturn({ bid: 100_000_000, expectedComp: 130_000_000, months: 12, otherCosts: 1_000_000, acqTaxRate: 0.046, gainTaxRate: 0.2 });
  assert.equal(r.acqTax, 4_600_000);
  assert.equal(r.totalCost, 105_600_000);
  assert.equal(r.gain, 24_400_000);
  assert.equal(r.gainTax, 4_880_000);
  assert.equal(r.net, 19_520_000);
  assert.ok(Math.abs(r.annual - r.roi) < 1e-12, '12개월이면 연환산 = 수익률');
  const loss = investmentReturn({ bid: 100_000_000, expectedComp: 90_000_000, months: 6, gainTaxRate: 0.2 });
  assert.equal(loss.gainTax, 0, '손실이면 양도세 없음');
  assert.ok(loss.annual < 0);
  assert.throws(() => investmentReturn({ bid: 0, expectedComp: 1, months: 1 }));
});

test('목표 수익률 최대 낙찰가: 그 값에서 목표를 넘고, 만원 단위', () => {
  const input = { expectedComp: 200_000_000, months: 24, acqTaxRate: 0.046, gainTaxRate: 0.2 };
  const mb = maxBidFor(0.15, input);
  assert.equal(mb % 10000, 0);
  assert.ok(investmentReturn({ ...input, bid: mb }).annual >= 0.15);
  assert.ok(investmentReturn({ ...input, bid: mb + 1_000_000 }).annual < 0.15);
});

test('경고: 택지 1년·감면 2년 기준, 협의 전 시기, 공직자', () => {
  const project = { notices: [{ date: '2026-03-10', stage: 'designation', title: '지정' }, { date: '2026-11-16', stage: 'plan', title: '보상계획' }] };
  const keys = (w) => w.map((x) => x.key);
  const late = checkWarnings({ project, ontology, acquireDate: '2026-12-10', user: { publicOfficial: true } });
  assert.deepEqual(keys(late).sort(), ['conflict', 'housing-lot', 'non-business-land', 'tax-relief', 'timing'].sort());
  assert.equal(late[0].level, 'high');
  const early = checkWarnings({ project, ontology, acquireDate: '2023-01-01' });
  assert.ok(!keys(early).includes('housing-lot') && !keys(early).includes('tax-relief') && !keys(early).includes('conflict'));
  const mid = checkWarnings({ project, ontology, acquireDate: '2024-12-01' });
  assert.ok(!keys(mid).includes('housing-lot') && keys(mid).includes('tax-relief'), '1년~2년 사이는 감면만 경고');
});

test('화면: 매칭 순서, 지분·매칭 없음 경고, 계산 기본값', async () => {
  const { matchItems, itemWarnings, calcDefaults } = await import('../site/lib/auctionView.mjs');
  const projects = [JSON.parse(readFileSync(new URL('../tools/auction/data/projects.sample.json', import.meta.url)))];
  const items = [
    { id: 'b', address: '경기도 다른시 어딘동 5', saleDate: '2026-12-01' },
    { id: 'a', address: '예시시 예시동 1', pnu: '4199910100100010000', saleDate: '2026-12-20', share: true },
  ];
  const rows = matchItems(items, projects);
  assert.equal(rows[0].key, 'a', '필지 일치가 먼저');
  assert.equal(rows[0].hits[0].by, 'pnu');
  const w = itemWarnings({ item: rows[0].it, hit: rows[0].hits[0], ontology, acquireDate: '2026-12-20' });
  assert.equal(w[0].key, 'share');
  const none = itemWarnings({ item: rows[1].it, hit: null, ontology, acquireDate: '2026-12-01', user: { publicOfficial: true } });
  assert.deepEqual(none.map((x) => x.key), ['no-match', 'conflict']);
  assert.deepEqual(calcDefaults({ minPrice: 100, appraisal: 200, saleDate: '2026-12-01' }, { months: 6 }, '2026-12-13'),
    { bid: 100, expectedComp: 200, months: 6, otherCosts: 0, acqTaxRate: 0.046, gainTaxRate: 0.2, acquireDate: '2026-12-01', target: 0.15 });
});

test('보상공매: 통계 CSV·머리 숫자·지역 막대·기관 집계·금고 자료', async () => {
  const { parseSimpleCsv, headline, regionBars, participantsByYear, countByOrg, minRatio, seriesBy } = await import('../site/lib/gongmaeStats.mjs');
  const { gongmaeData } = await import('../scripts/lib/gongmaeVault.mjs');
  const rd = (f) => parseSimpleCsv(readFileSync(new URL(`../content/onbid/${f}.csv`, import.meta.url), 'utf8'));
  const stats = { use: rd('use'), region: rd('region'), monthly: rd('monthly') };
  assert.equal(stats.use.length, 234); assert.equal(stats.region.length, 299); assert.equal(stats.monthly.length, 156);
  const h = headline(stats);
  assert.equal(h.year, '2025');
  assert.equal(h.land, 58.72); assert.equal(h.landChange, -7.05); assert.equal(h.gg, 56.54);
  assert.equal(h.participants, 172473); assert.equal(h.participantsChange, 7.3);
  const r = regionBars(stats.region, '2025', '낙찰가율_감정가대비');
  assert.ok(!r.bars.some((b) => b.name.includes('/') || b.name === '전체'));
  assert.equal(r.nation, 59.61);
  assert.equal(participantsByYear(stats.monthly).find((x) => x.연도 === '2013').합계, 117798);
  assert.equal(seriesBy(stats.use, '용도', ['토지'], '경쟁률')[0].points.at(-1).y, 2.09);
  assert.deepEqual(countByOrg([{ org: 'A' }, { org: 'B' }, { org: 'A' }, {}]), [{ org: 'A', count: 2 }, { org: 'B', count: 1 }, { org: '기관 정보 없음', count: 1 }]);
  assert.equal(minRatio({ appraisal: 410000000, minPrice: 287000000 }), 70);
  const d = gongmaeData(new URL('..', import.meta.url).pathname);
  assert.ok(d.items.length > 0 && d.stats.use.length === 234);
});
